import json,urllib.request,urllib.parse,hashlib,concurrent.futures,pathlib
base='https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data/resolve/658daa4f09902fddaf5db3a66b48898f680acd34/'
items=[i for i in json.load(open('hf-tree.json')) if i['type']=='file' and i['path'].endswith(('.npz','.json','.csv')) and 'APT' not in i['path']]
def download(i):
 p=pathlib.Path('prs-source') / i['path']
 p.parent.mkdir(parents=True,exist_ok=True)
 try:
  with urllib.request.urlopen(base+urllib.parse.quote(i['path']),timeout=25) as f: b=f.read()
  if len(b)!=i['size']: raise ValueError('size')
  if 'lfs' in i and hashlib.sha256(b).hexdigest()!=i['lfs']['oid']: raise ValueError('sha256')
  if 'lfs' not in i and hashlib.sha1(f'blob {len(b)}\0'.encode()+b).hexdigest()!=i['oid']: raise ValueError('git sha1')
  p.write_bytes(b)
  return i['path'],None
 except Exception as e: return i['path'],str(e)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex: result=list(ex.map(download,items))
bad=[x for x in result if x[1]]
if bad: print(bad[:12]); raise SystemExit(1)
print(f'{len(result)-len(bad)}/{len(result)} verified; failures: {bad[:12]}')
