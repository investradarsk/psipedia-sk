from pathlib import Path
import numpy as np,json,zipfile,subprocess
from ai_edge_litert.interpreter import Interpreter
from scipy import signal
from scipy.stats import skew
R=Path('/tmp/dog-bark-context');out=R/'features';out.mkdir(exist_ok=True)
model='/workspace/scratch/24208850eefe/work/public/models/dog-lab/yamnet.tflite'
labels=zipfile.ZipFile(model).read('yamnet_label_list.txt').decode().splitlines();print([(i,x) for i,x in enumerate(labels) if any(w in x.lower() for w in ['dog','bark','growl','whimper','howl','bow-wow'])],flush=True)
dogs=[i for i,x in enumerate(labels) if x.lower() in ('dog','bark','bow-wow','growling','whimper (dog)','howl','yip')]
i=Interpreter(model_path=model,num_threads=2);i.allocate_tensors();inp=i.get_input_details()[0]['index'];output=i.get_output_details()[0]['index']
def analyze(row):
 p=R/'audio'/row['file_name']
 target=out/(p.name+'.npz')
 if target.exists():return
 proc=subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-threads','1','-i',str(p),'-t','38','-ar','16000','-ac','1','-f','f32le','pipe:1'],capture_output=True,timeout=25)
 if proc.returncode:return
 y=np.frombuffer(proc.stdout,np.float32);y=y[np.isfinite(y)]
 if len(y)<3000:return
 n=15600;hop=7800;f=[];sc=[];rms=[];times=[]
 for off in range(0,len(y),hop):
  x=y[off:off+n]
  if len(x)<4000:break
  x=np.pad(x,(0,n-len(x)));i.set_tensor(inp,x.astype(np.float32));i.invoke();z=i.get_tensor(output)[0];dog=float(np.max(z[dogs]));sc.append(dog)
  freq,power=signal.welch(x,fs=16000,nperseg=512);power=np.maximum(power,1e-12);total=np.sum(power);bands=[(0,200),(200,400),(400,800),(800,1200),(1200,2000),(2000,3200),(3200,5000),(5000,8001)];powerbands=[np.log10(max(1e-10,power[(freq>=a)&(freq<b)].sum()/total)) for a,b in bands]
  rms.append(float(np.sqrt(np.mean(x*x))));times.append(off/16000)
  v=np.array([freq[power.argmax()]/1000,np.sum(freq*power)/total/1000,np.sqrt(np.sum((freq-np.sum(freq*power)/total)**2*power)/total)/1000,np.exp(np.log(power).mean())/power.mean(),np.mean(np.abs(np.diff(np.signbit(x).astype(float))))]+powerbands)
  f.append(np.concatenate([v,z[dogs]]))
 if not f:return
 sc=np.asarray(sc);rms=np.asarray(rms);f=np.asarray(f)
 good=sc>=max(.18,sc.max()*.35)
 if not np.any(good) or sc.max()<.18:return
 selected=f[good];features=np.concatenate([np.mean(selected,0),np.std(selected,0),np.median(selected,0),[np.mean(good),np.quantile(sc,.75),np.max(sc),np.std(rms)/max(np.mean(rms),1e-5)]])
 np.savez(target,features=features,context=row['context'],dog=row['name'],windows=int(good.sum()),score=float(sc.max()))
rows=json.loads((R/'subset.json').read_text())
for j,row in enumerate(rows):
 try:analyze(row)
 except Exception as e: print('error',row['file_name'],str(e),flush=True)
 if j%10==0:print(j,len(list(out.glob('*.npz'))),flush=True)
print('done',len(list(out.glob('*.npz'))),flush=True)
