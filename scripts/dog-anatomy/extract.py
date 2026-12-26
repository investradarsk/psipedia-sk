import os,json,random,time
from pathlib import Path
import numpy as np
from PIL import Image
import onnxruntime as ort
ROOT=Path('/tmp/psipedia-dog-anatomy')
N=224
mean=np.array([.485,.456,.406],np.float32)
std=np.array([.229,.224,.225],np.float32)
flipidx=np.array([1,0,2,3,4,8,9,10,5,6,7,14,15,16,11,12,13])
def crop_sample(path,row):
 with Image.open(path) as src:
  src=src.convert('RGB');w,h=src.size
  cx,cy,bw,bh=map(float,row[1:5]);cx*=w;cy*=h;bw*=w;bh*=h
  side=1.22*max(bw,bh)
  if side<30:return None
  x,y=cx-side/2,cy-side/2
  image=src.transform((N,N),Image.Transform.AFFINE,(side/N,0,x,0,side/N,y),Image.Resampling.BILINEAR,fillcolor=(114,114,114))
  pts=np.array(row[5:],np.float32).reshape(17,3);v=pts[:,2]==2
  c=np.stack(((pts[:,0]*w-x)/side,(pts[:,1]*h-y)/side),axis=-1)
  v&=np.all((c>=0)&(c<=1),axis=1)
  return np.asarray(image),c.astype(np.float32),v.astype(np.float32)
def tensor(image): return ((image.astype(np.float32)/255-mean)/std).transpose(2,0,1)
if __name__=='__main__':
 opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
 s=ort.InferenceSession(str(ROOT/'dino.onnx'),opts,providers=['CPUExecutionProvider'])
 rows=json.loads((ROOT/'dog-labels.json').read_text())
 trainids=[r['image'] for r in rows if '/train/' in r['image']];random.Random(42).shuffle(trainids); dev=set(trainids[560:])
 features=[];cls=[];points=[];visible=[];splits=[];paths=[];ri=[];mirrors=[]
 batch=[];meta=[];start=time.time()
 def flush():
  if not batch:return
  out=s.run(None,{'pixel_values':np.stack(batch)})[0]
  for output,(c,v,split,path,j,flipped) in zip(out,meta):
   features.append(output[1:].reshape(16,16,384).transpose(2,0,1).astype(np.float16))
   cls.append(output[0].astype(np.float16));points.append(c);visible.append(v);splits.append(split);paths.append(path);ri.append(j);mirrors.append(flipped)
  batch.clear();meta.clear()
 for i,r in enumerate(rows):
  path=ROOT/'dogs'/Path(r['image']).name
  for j,row in enumerate(r['rows']):
   a=crop_sample(path,row)
   if a is None:continue
   img,c,v=a;split=2 if '/val/' in r['image'] else int(r['image'] in dev)
   batch.append(tensor(img));meta.append((c,v,split,r['image'],j,False))
   if split==0:
    cf=c[flipidx].copy();cf[:,0]=1-cf[:,0]
    batch.append(tensor(np.fliplr(img)));meta.append((cf,v[flipidx],split,r['image'],j,True))
   if len(batch)>=8:flush()
  if i%50==0:print(i,len(features),round(time.time()-start),flush=True)
 flush()
 np.savez(ROOT/'features.npz',features=np.array(features),cls=np.array(cls),points=np.array(points),visible=np.array(visible),splits=np.array(splits),paths=np.array(paths),row_indices=np.array(ri),mirrors=np.array(mirrors))
 print('done',len(features),round(time.time()-start),flush=True)
