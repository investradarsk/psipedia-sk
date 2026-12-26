import tarfile,csv,io,random,subprocess,json
from pathlib import Path
from collections import defaultdict,Counter
R=Path('/tmp/dog-pose-large')
classes=defaultdict(list)
with tarfile.open('/tmp/dog-pose-v2/labels.tar.gz') as t:
 for f in t:
  if not f.name.endswith('.csv') or '/._' in f.name:continue
  breed=Path(f.name).stem
  for x in csv.DictReader(io.StringIO(t.extractfile(f).read().decode('utf-8-sig'))):
   classes[x['label']].append((breed,x['id']))
# split by breed so closely related views/individual dogs don't cross breed blocks.
breeds=sorted(set(b for entries in classes.values() for b,_ in entries));random.Random(924).shuffle(breeds)
dev=set(breeds[:18]);test=set(breeds[18:36]);chosen={}
for cl,entries in classes.items():
 for split,n in [('train',420),('dev',90),('test',90)]:
  relevant=[(b,name) for b,name in entries if ('dev' if b in dev else 'test' if b in test else 'train')==split]
  random.Random(4242).shuffle(relevant)
  for b,name in relevant[:n]:chosen[(b,name)]=(cl,split)
print('target',len(chosen),Counter(v for v in chosen.values()),flush=True)
url='https://huggingface.co/datasets/stockeh/dog-pose-cv/resolve/5c57f03beba003aa658e7d17891470e0ee5b8c8d/data/images.tar.gz'
p=subprocess.Popen(['curl','-fsSL','--retry','1','--max-time','240',url],stdout=subprocess.PIPE)
out=[]
try:
 with tarfile.open(fileobj=p.stdout,mode='r|gz') as t:
  for f in t:
   path=Path(f.name);key=(path.parent.name,path.name)
   if key not in chosen or not f.isfile():continue
   cl,split=chosen[key];target=R/'images'/path.name;target.write_bytes(t.extractfile(f).read());out.append(dict(path=path.name,breed=key[0],label=cl,split=split))
   if len(out)%100==0:print('downloaded',len(out),flush=True)
finally:
 p.stdout.close();code=p.wait();(R/'labels.json').write_text(json.dumps(out))
 print('done',len(out),'curl',code,flush=True)
