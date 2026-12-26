from fetch_ap10k import RemoteZip, URL
from pathlib import Path
import zipfile,json,random,subprocess,struct,zlib,concurrent.futures,io
from PIL import Image
out=Path('/tmp/psipedia-dog-anatomy'); dogs=out/'dogs'; dogs.mkdir(parents=True,exist_ok=True)
rows=[]; negatives=[]
with zipfile.ZipFile(RemoteZip()) as z:
 labels=[k for k in z.namelist() if '/labels/' in k and k.endswith('.txt')]
 for i,k in enumerate(labels):
  ls=[x.split() for x in z.read(k).decode().splitlines() if x.strip()]
  dogsrows=[r for r in ls if r[0]=='7']
  image=k.replace('/labels/','/images/').replace('.txt','.jpg')
  if dogsrows or ('/val/' in k and ls and all(r[0]!='7' for r in ls) and any(r[0] in ('4','5','9','20','23') for r in ls)):
   info=z.getinfo(image)
   data={'image':image,'label':k,'rows':dogsrows,'allrows':ls,'offset':info.header_offset,'compressed_size':info.compress_size,'crc':info.CRC}
   (rows if dogsrows else negatives).append(data)
  if i%1000==0:print('labels',i,'dogs',len(rows),'negatives',len(negatives),flush=True)
random.Random(41).shuffle(negatives)
negatives=negatives[:35]
allrows=rows+negatives
(out/'dog-labels.json').write_text(json.dumps(rows))
(out/'negative-labels.json').write_text(json.dumps(negatives))
groups={}
for r in allrows:groups.setdefault(r['offset']//(10<<20),[]).append(r)
def get(item):
 _,rs=item; start=min(r['offset'] for r in rs); end=max(r['offset']+r['compressed_size']+1024 for r in rs)
 proc=subprocess.run(['curl','-fsSL','--retry','2','--max-time','90','--max-filesize',str(end-start+1),'--range',f'{start}-{end}',URL],capture_output=True,check=True)
 data=proc.stdout
 if len(data)!=end-start+1:raise RuntimeError(('length',len(data),end-start+1))
 for r in rs:
  p=r['offset']-start;magic,ver,flag,method,mtime,mdate,crc,packed,raw,nlen,xlen=struct.unpack_from('<IHHHHHIIIHH',data,p)
  if magic!=0x04034b50:raise RuntimeError('header mismatch')
  p+=30+nlen+xlen; raw=data[p:p+r['compressed_size']];jpg=zlib.decompress(raw,-15) if method==8 else raw
  if zlib.crc32(jpg)&0xffffffff!=r['crc']:raise RuntimeError('CRC mismatch')
  Image.open(io.BytesIO(jpg)).verify();(dogs/Path(r['image']).name).write_bytes(jpg)
 return len(rs)
print('fetch groups',len(groups),'dog images',len(rows),'negatives',len(negatives),flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 for i,n in enumerate(pool.map(get,sorted(groups.items()))):
  if i%10==0:print(i+1,'/',len(groups),'images',n,flush=True)
print('done',len(list(dogs.iterdir())),flush=True)
