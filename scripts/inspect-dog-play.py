"""External audit on Dog play pant, https://doi.org/10.5281/zenodo.18972388
CC BY 4.0. No recording, participant names or audio features are published.
This frozen-model test does not train on or tune thresholds with these dogs.
"""
import os, csv, hashlib, io, json, zipfile, collections, subprocess, re, tempfile
from pathlib import Path
from urllib.request import urlopen
from urllib.error import URLError
from urllib.parse import quote

def download(name,checksum,limit=2000000):
    url='https://zenodo.org/records/18972388/files/'+quote(name)+'?download=1'
    target=tempfile.SpooledTemporaryFile(max_size=2000000)
    md5=hashlib.md5(usedforsecurity=False)
    with urlopen(url,timeout=100) as stream:
        while chunk:=stream.read(1024*1024):
            if target.tell()+len(chunk)>limit:raise ValueError(name)
            md5.update(chunk)
            target.write(chunk)
    if md5.hexdigest()!=checksum:raise ValueError(name)
    target.seek(0)
    return target

def files(z,suffix):
    return [f for f in z.infolist() if f.filename.lower().endswith(suffix)
            and '__MACOSX' not in f.filename and not Path(f.filename).name.startswith('.')]

def key(name):
    return re.sub('[^a-z0-9]','',Path(name).stem.lower().replace('.wav',''))

def match(name,names):
    if name in names:return name
    possible=[k for k in names if len(k)>=3 and (k in name or name in k)]
    if len(possible)!=1:raise ValueError('No unique session key')
    return possible[0]

def table(data,sep):
    return csv.DictReader(io.StringIO(data.decode('utf-8-sig')),delimiter=sep)

def labels(z):
    out={}
    for f in files(z,'.table'):
        intervals=[]
        for r in table(z.read(f),'\t'):
            t,u=float(r['tmin']),float(r['tmax'])
            if not 0<=t<u:raise ValueError('invalid timing')
            intervals.append((t,u,r['tier'].strip().lower(),r['text'].strip().lower()))
        out[key(f.filename)]=intervals
    if len(out)!=30:raise ValueError('missing reviewed sessions')
    return out

js="""
import {canineEvidence} from './lib/dog-voice-esc.ts';
import {prepareDogAudioWindow} from './lib/dog-voice-lab.ts';
import fs from 'node:fs';
const buf=fs.readFileSync(0);
const pcm=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
const hits=[];
for(let i=0;i<pcm.length;i+=7800){
  const view=prepareDogAudioWindow(pcm.subarray(i,i+15600));
  if((canineEvidence(view.clean)??0)>=.95)hits.push(i/16000);
}
console.log(JSON.stringify({hits,duration:pcm.length/16000}));
"""
def audit():
    annotations=labels(zipfile.ZipFile(download('04 Annotations.zip','d6905fd9a6db21afa96b91a3d58a311d')))
    meta=download('05 Metadata.csv','21081dc58e2d158512462b768ec0b2e7')
    dogs={key(row['Audio_file']):row['ID_dog'] for row in table(meta.read(),';') if row['Audio_file']}
    print('Reviewed intervals',collections.Counter((t,l) for v in annotations.values() for _,_,t,l in v))
    print('Example session structure',list(annotations)[:1],list(dogs)[:1])
    audio=zipfile.ZipFile(download('03 Play session recordings.zip','655f4ea80ebdc1c2cd5ac0c7eee4b5d3',400000000))
    sessions=files(audio,'.wav')
    print('Audio files',len(sessions),[key(x.filename) for x in sessions[:1]])
    seen=set()
    totals=collections.Counter()
    fixture=os.environ.get("PLAY_TEST_DIRECTORY")
    by_dog=collections.defaultdict(collections.Counter)
    for f in sessions:
        name=match(key(f.filename),annotations)
        if name in seen or f.file_size>100000000:raise ValueError('unexpected audio')
        seen.add(name)
        dog=dogs[match(key(f.filename),dogs)]
        intervals=annotations[name]
        pcm=subprocess.run(['ffmpeg','-v','error','-f','wav','-i','pipe:0','-ac','1','-ar','16000','-f','f32le','pipe:1'],
            input=audio.read(f),capture_output=True,check=True).stdout
        result=json.loads(subprocess.run(['node','--input-type=module','-e',js],input=pcm,capture_output=True,check=True).stdout)
        if max(t[1] for t in intervals)>result['duration']+.1:raise ValueError('annotation outside session')
        cases=[]
        for i in range(0,len(pcm)//4-15599,7800):
            t=i/16000
            window={(tier,label) for a,b,tier,label in intervals if a<t+.975 and b>t}
            calls={label for tier,label in window if tier=='calls'}
            noise=any(tier=='noise' for tier,label in window)
            if noise and calls:label='mixed'
            elif noise:label='noise only'
            elif len(calls)==1:label='dog '+next(iter(calls))
            elif calls:label='multiple calls'
            else:label='unlabelled'
            if fixture and i>=3900 and i+19500<=len(pcm)//4:
                if label in ('dog growl','dog whine','dog bark/yelp') or (label in ('noise only','dog pant') and i//7800%8==0):
                    # Align the assessed hop's primary window to the reviewed interval.
                    cases.append([label,i+3900])
            hit=t in result['hits']
            totals[label,hit]+=1
            by_dog[dog][label,hit]+=1
        if fixture and cases:
            base=Path(fixture)/str(len(seen))
            base.with_suffix('.pcm').write_bytes(pcm)
            base.with_suffix('.json').write_text(json.dumps(cases))
    if seen!=set(annotations) or len(by_dog)!=17:raise ValueError('incomplete coverage')
    print('Evaluated sessions',len(seen),'dogs',len(by_dog))
    for label in sorted({k for k,_ in totals}):
        ratios=[]
        for counts in by_dog.values():
            n=counts[label,True]+counts[label,False]
            if n:ratios.append(counts[label,True]/n)
        print(label,'detected',totals[label,True],'of',totals[label,True]+totals[label,False],
              'mean hit rate over',len(ratios),'dogs',round(sum(ratios)/len(ratios),4))
if __name__=='__main__':
    try:audit()
    except URLError as error:
        print('Zenodo unavailable, evaluation skipped',error)
        raise SystemExit(2)
