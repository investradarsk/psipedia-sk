import csv,json,random,subprocess,concurrent.futures,urllib.parse,hashlib
from pathlib import Path
from collections import defaultdict,Counter
R=Path('/tmp/dog-bark-context');(R/'audio').mkdir(exist_ok=True)
tree={Path(x['path']).name:x for x in json.load(open(R/'tree.json')) if x['type']=='file'}
groups=defaultdict(list)
for row in csv.DictReader(open(R/'metadata.csv')):
 f=tree.get(row['file_name'])
 if f and f['size']<=5_000_000:groups[row['name'],row['context']].append((row,f))
chosen=[]
for key,files in groups.items():
 random.Random(44).shuffle(files);chosen.extend(files[:4])
print('samples',len(chosen),'bytes',sum(f['size'] for _,f in chosen),flush=True)
def get(item):
 row,f=item;p=R/'audio'/row['file_name']
 if p.exists() and p.stat().st_size==f['size'] and hashlib.sha256(p.read_bytes()).hexdigest()==f['lfs']['oid']:return row
 url='https://huggingface.co/datasets/cgeorgiaw/animal-sounds/resolve/main/'+urllib.parse.quote(f['path'],safe='/')
 proc=subprocess.run(['curl','-fsSL','--retry','1','--max-time','35',url,'-o',str(p)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 if proc.returncode or not p.exists() or p.stat().st_size!=f['size'] or hashlib.sha256(p.read_bytes()).hexdigest()!=f['lfs']['oid']:
  p.unlink(missing_ok=True);return None
 return row
out=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 for row in pool.map(get,chosen):
  if row:
   out.append(row);(R/'subset.json').write_text(json.dumps(out))
  if len(out)%10==0:print('ok',len(out),flush=True)
(R/'subset.json').write_text(json.dumps(out))
print('done',len(out),Counter(x['context'] for x in out),flush=True)
