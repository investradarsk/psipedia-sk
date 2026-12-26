from pathlib import Path
import tarfile,xml.etree.ElementTree as ET,json,time
import numpy as np
from PIL import Image
import onnxruntime as ort
R=Path('/tmp/dog-pose-large')
rows=json.loads((R/'labels.json').read_text())
import random
random.Random(42).shuffle(rows)
shards=R/'shards';shards.mkdir(exist_ok=True)
completed=set()
for file in shards.glob('*.npz'):
 with np.load(file) as data:completed.update(data['paths'].tolist())
bbox={}
with tarfile.open(R/'annotation.tar') as t:
 for f in t:
  if not f.isfile():continue
  name=Path(f.name).name+'.jpg'
  try:
   obj=ET.fromstring(t.extractfile(f).read()); bb=[]
   for b in obj.findall('.//bndbox'):
    coords=tuple(float(b.findtext(k)) for k in ('xmin','ymin','xmax','ymax'))
    bb.append(coords)
   if bb:bbox[name]=max(bb,key=lambda a:(a[2]-a[0])*(a[3]-a[1]))
  except:pass
opts=ort.SessionOptions();opts.intra_op_num_threads=3;opts.inter_op_num_threads=1
s=ort.InferenceSession('/tmp/dog-pose-v2/dino.onnx',opts,providers=['CPUExecutionProvider'])
mean=np.array([.485,.456,.406],np.float32);std=np.array([.229,.224,.225],np.float32);N=224
features=[];cls=[];labels=[];paths=[];splits=[];batch=[];meta=[];start=time.time()
def flush():
 if not batch:return
 out=s.run(None,{'pixel_values':np.stack(batch)})[0]
 for x,row in zip(out,meta):
  feature=x[1:].reshape(16,16,384).transpose(2,0,1).reshape(384,4,4,4,4).mean(axis=(2,4)).flatten()
  features.append(feature.astype(np.float16));cls.append(x[0].astype(np.float16));labels.append(row['label']);splits.append(row['split']);paths.append(row['path'])
 batch.clear();meta.clear()
 if len(features)>=64:
  save_shard()
def save_shard():
 if not features:return
 path=shards/(str(len(list(shards.glob('*.npz')))).zfill(4)+'.npz')
 np.savez(path,pool=np.array(features),cls=np.array(cls),labels=np.array(labels),splits=np.array(splits),paths=np.array(paths))
 features.clear();cls.clear();labels.clear();splits.clear();paths.clear()
for i,row in enumerate(rows):
 if row['path'] in completed:continue
 try:
  with Image.open(R/'images'/row['path']) as src:
   im=src.convert('RGB');w,h=im.size
   x,y,r,b=bbox.get(row['path'],(0,0,w,h));side=1.22*max(r-x,b-y);left=(x+r-side)/2;top=(y+b-side)/2
   cropped=im.transform((N,N),Image.Transform.AFFINE,(side/N,0,left,0,side/N,top),Image.Resampling.BILINEAR,fillcolor=(114,114,114))
   input=((np.asarray(cropped).astype(np.float32)/255-mean)/std).transpose(2,0,1)
  batch.append(input);meta.append(row)
  if len(batch)>=8:flush()
 except Exception as e: print('skip',row['path'],str(e),flush=True)
 if i%100==0:print(i,len(features),round(time.time()-start),flush=True)
flush();save_shard(); all_shards=[np.load(f) for f in sorted(shards.glob('*.npz'))];np.savez(R/'features.npz',**{k:np.concatenate([z[k] for z in all_shards]) for k in ['pool','cls','labels','splits','paths']});print('done',sum(len(z['paths']) for z in all_shards),flush=True)
