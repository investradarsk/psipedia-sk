import os,json,time,random
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
ROOT=Path('/tmp/psipedia-dog-anatomy')
torch.set_num_threads(4);torch.set_num_interop_threads(1);torch.manual_seed(42);np.random.seed(42)
N=17;GRID=32
class Head(nn.Module):
 def __init__(self):
  super().__init__()
  self.proj=nn.Sequential(nn.Conv2d(384,64,1),nn.GroupNorm(8,64),nn.GELU())
  self.mix=nn.Sequential(nn.Conv2d(64,64,3,padding=1,groups=64),nn.Conv2d(64,64,1),nn.GroupNorm(8,64),nn.GELU())
  self.up=nn.Sequential(nn.ConvTranspose2d(64,32,4,2,1),nn.GroupNorm(8,32),nn.GELU(),nn.Conv2d(32,17,1))
  self.vis=nn.Sequential(nn.AdaptiveAvgPool2d(1),nn.Flatten(),nn.Linear(64,17))
 def forward(self,x):
  f=self.proj(x);f=f+self.mix(f);return self.up(f),self.vis(f)
def metrics(model,f,c,v):
 model.eval();pred=[];scores=[];vis=[]
 with torch.no_grad():
  for i in range(0,len(f),32):
   h,logit=model(torch.tensor(f[i:i+32],dtype=torch.float32)); probs=F.softmax(h.flatten(2),dim=-1)
   ids=probs.argmax(-1); x=(ids%GRID+.5)/GRID;y=(ids//GRID+.5)/GRID
   pred.append(torch.stack([x,y],dim=-1).numpy())
   # local heatmap probability mass around most likely position, separately from visibility
   px=torch.arange(GRID)[None,None,None,:];py=torch.arange(GRID)[None,None,:,None]
   xx=(ids%GRID)[:,:,None,None];yy=(ids//GRID)[:,:,None,None]
   mass=(probs.reshape(-1,N,GRID,GRID)*((px-xx).abs()<=2)*((py-yy).abs()<=2)).sum((-1,-2))
   vpred=torch.sigmoid(logit);scores.append((vpred*mass).numpy());vis.append(vpred.numpy())
 p=np.concatenate(pred);conf=np.concatenate(scores);vis=np.concatenate(vis);dist=np.linalg.norm(p-c,axis=-1);ok=(v>0)&(dist<=.15)
 return {'pred':p,'scores':conf,'visible_scores':vis,'ok':ok,'distance':dist,'visible':v,
         'pck':float(ok.sum()/max(1,v.sum())), 'pck10':float(((dist<=.1)&(v>0)).sum()/max(1,v.sum()))}
def eval_gate(d,t):
 shown=d['scores']>=t;correct=d['ok']&shown;return {'threshold':float(t),'shown':int(shown.sum()),'precision':float(correct.sum()/max(1,shown.sum())),'visible_coverage':float((shown&(d['visible']>0)).sum()/max(1,d['visible'].sum()))}
def main():
 d=np.load(ROOT/'features.npz');f=d['features'];c=d['points'];v=d['visible'];split=d['splits'];print('shapes',f.shape,'groups',[int((split==s).sum()) for s in [0,1,2]],flush=True)
 tr=np.where(split==0)[0];dev=np.where(split==1)[0];test=np.where(split==2)[0]
 model=Head();opt=torch.optim.AdamW(model.parameters(),lr=.002,weight_decay=.001)
 xg=torch.arange(GRID,dtype=torch.float32)[None,None,None,:]+.5;yg=torch.arange(GRID,dtype=torch.float32)[None,None,:,None]+.5
 best=0;epochs=22;start=time.time()
 for ep in range(epochs):
  model.train();inds=np.random.permutation(tr);losses=[]
  for i in range(0,len(inds),48):
   j=inds[i:i+48];x=torch.tensor(f[j],dtype=torch.float32);co=torch.tensor(c[j]);vi=torch.tensor(v[j]);h,p=model(x)
   tx=co[:,:,0,None,None]*GRID;ty=co[:,:,1,None,None]*GRID
   target=torch.exp(-((xg-tx)**2+(yg-ty)**2)/(2*1.1**2));target=target/target.sum((-1,-2),keepdim=True).clamp(min=1e-8)
   ce=-(target.flatten(2)*F.log_softmax(h.flatten(2),dim=-1)).sum(-1)
   loc=(ce*vi).sum()/vi.sum().clamp(min=1)
   loss=loc+.5*F.binary_cross_entropy_with_logits(p,vi)
   opt.zero_grad();loss.backward();opt.step();losses.append(loss.item())
  result=metrics(model,f[dev],c[dev],v[dev]);print('epoch',ep+1,'loss',round(np.mean(losses),3),'pck',round(result['pck'],4),'pck10',round(result['pck10'],4),'elapsed',round(time.time()-start),flush=True)
  if result['pck']>best:
   best=result['pck'];torch.save(model.state_dict(),ROOT/'pose-head.pt')
  if ep in [11,17]:
   for group in opt.param_groups:group['lr']*=.5
 model.load_state_dict(torch.load(ROOT/'pose-head.pt',weights_only=True))
 devm=metrics(model,f[dev],c[dev],v[dev]);testm=metrics(model,f[test],c[test],v[test])
 gates=[eval_gate(devm,t) for t in np.arange(.05,.96,.025)]
 eligible=[g for g in gates if g['precision']>=.90 and g['shown']>=30]
 gate=max(eligible,key=lambda a:a['visible_coverage']) if eligible else None
 report={'dev_pck15':devm['pck'],'dev_pck10':devm['pck10'],'holdout_pck15':testm['pck'],'holdout_pck10':testm['pck10'],'dev_gate':gate,'holdout_gate':eval_gate(testm,gate['threshold']) if gate else None,
 'test_per_point':[{ 'pck':float(testm['ok'][:,i].sum()/max(1,testm['visible'][:,i].sum())), 'visible':int(testm['visible'][:,i].sum()) } for i in range(N)]}
 (ROOT/'pose-report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report),flush=True)
 torch.onnx.export(model,torch.zeros(1,384,16,16),str(ROOT/'pose-head.onnx'),input_names=['features'],output_names=['heatmaps','visibility'],opset_version=17,dynamic_axes={'features':{0:'batch'},'heatmaps':{0:'batch'},'visibility':{0:'batch'}},dynamo=False)
if __name__=='__main__':main()
