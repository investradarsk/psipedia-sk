"""Check the small public Dog play pant files, Zenodo 18972388 (CC BY 4.0).
Only print structure, not participant metadata. Raw video is never required.
"""
import hashlib, io, zipfile, collections
from urllib.request import urlopen
from urllib.error import URLError
from urllib.parse import quote

def download(name,checksum):
    url='https://zenodo.org/records/18972388/files/'+quote(name)+'?download=1'
    with urlopen(url,timeout=40) as f:
        data=f.read(2000000)
    if hashlib.md5(data,usedforsecurity=False).hexdigest()!=checksum:raise ValueError(name)
    return data

if __name__=='__main__':
    try:
        labels=download('04 Annotations.zip','d6905fd9a6db21afa96b91a3d58a311d')
        with zipfile.ZipFile(io.BytesIO(labels)) as z:
            files=[f for f in z.infolist() if not f.is_dir() and '__MACOSX' not in f.filename and not f.filename.split('/')[-1].startswith('.')]
            print('annotation files',collections.Counter(f.filename.split('.')[-1] for f in files))
            shown=set()
            for f in files:
                folder=f.filename.rsplit('/',1)[0]
                if folder in shown or len(shown)>=4 or f.file_size>1000000:continue
                shown.add(folder)
                lines=z.read(f).decode('utf-8-sig',errors='replace').splitlines()
                print('example format',repr([x[:120] for x in lines[:3]]))
        meta=download('05 Metadata.csv','21081dc58e2d158512462b768ec0b2e7')
        print('columns',repr(meta.splitlines()[0][:400]))
        doc=download('06 Readme.txt','95bc78d42092df06bcfb05c584ba74c2').decode('utf-8-sig')
        for line in doc.splitlines():
            if any(k in line.lower() for k in ['annotat','second','label','layer','filename','session id']): print(repr(line[:350]))
    except URLError as error:
        print('Zenodo unavailable, evaluation skipped',error)
        raise SystemExit(2)
