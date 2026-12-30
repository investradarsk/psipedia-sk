"""Cuaya, Pérez-Fraga et al. (2026), Dog play pant, CC BY 4.0
https://doi.org/10.5281/zenodo.18972388 · derived spectral classifier.
Run from repo root. Outputs metrics and weights only. No raw media retained.
"""
import json, runpy, subprocess, zipfile
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.preprocessing import StandardScaler

source = runpy.run_path(str(Path(__file__).with_name('inspect-dog-play.py')))
download, files, key, match, table, labels = (source[k] for k in ('download','files','key','match','table','labels'))
names = ['growl','whine','pant','other']
frontend = """
import fs from 'node:fs';
import {canineSpectrum} from './lib/dog-voice-spectrum.ts';
import {prepareDogAudioWindow} from './lib/dog-voice-lab.ts';
const buf=fs.readFileSync(0);
const pcm=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
const result=[];
for(let i=0;i+15600<=pcm.length;i+=7800)
  result.push(canineSpectrum(prepareDogAudioWindow(pcm.subarray(i,i+15600)).clean));
console.log(JSON.stringify(result));
"""

def category(intervals,t):
    overlapping={(tier,label) for a,b,tier,label in intervals if a<t+.975 and b>t}
    if not overlapping:return None
    target={label for tier,label in overlapping if tier=='calls' and label in names[:3]}
    if not target:return 3
    if len(overlapping)!=1:return None
    return names.index(next(iter(target)))

def records():
    annotations=labels(zipfile.ZipFile(download('04 Annotations.zip','d6905fd9a6db21afa96b91a3d58a311d')))
    meta=download('05 Metadata.csv','21081dc58e2d158512462b768ec0b2e7')
    dogs={key(row['Audio_file']):row['ID_dog'].strip() for row in table(meta.read(),';') if row['Audio_file']}
    audio=zipfile.ZipFile(download('03 Play session recordings.zip','655f4ea80ebdc1c2cd5ac0c7eee4b5d3',400000000))
    seen=set()
    for f in files(audio,'.wav'):
        name=match(key(f.filename),annotations)
        dog=dogs[match(key(f.filename),dogs)]
        if not dog or name in seen or f.file_size>100000000:raise ValueError('invalid session')
        seen.add(name)
        pcm=subprocess.run(['ffmpeg','-v','error','-f','wav','-i','pipe:0','-ac','1','-ar','16000','-f','f32le','pipe:1'],
            input=audio.read(f),capture_output=True,check=True).stdout
        vectors=json.loads(subprocess.run(['node','--input-type=module','-e',frontend],input=pcm,capture_output=True,check=True).stdout)
        for i,v in enumerate(vectors):
            c=category(annotations[name],i*.4875)
            if c is not None and v is not None:yield dog,c,v
    if seen!=set(annotations):raise ValueError('incomplete data')

def fit(x,y):
    if set(y)!=set(range(4)):raise ValueError('missing class')
    z=StandardScaler().fit(x)
    model=LogisticRegression(C=.05,class_weight='balanced',max_iter=800).fit(z.transform(x),y)
    w=model.coef_/z.scale_
    return w.round(8),(model.intercept_-w@z.mean_).round(8)

def margin(x,y,groups,cache):
    # Each excluded dog stays out of scaling, fitting AND threshold selection.
    values=np.full(len(y),np.nan)
    for a,b in LeaveOneGroupOut().split(x,y,groups):
        ids=frozenset(groups[a])
        if ids not in cache:cache[ids]=fit(x[a],y[a])
        w,bias=cache[ids]
        scores=x[b]@w.T+bias
        values[b]=scores[:,0]-scores[:,1:].max(axis=1)
    if not np.isfinite(values).all():raise ValueError('incomplete validation')
    return values

def choose(values,y):
    # Maximize precision while retaining >=70% of annotated growl windows.
    target=y==0
    options=[]
    for threshold in np.arange(.5,8.01,.25):
        selected=values>=threshold
        hits=(selected & target).sum()
        if hits>=.7*target.sum():
            options.append((hits/selected.sum(),hits,-threshold))
    return float(-max(options)[2]) if options else .5

def measure(tag,pred,y,groups):
    tp=int(((y==0)&pred).sum())
    fp=int(((y!=0)&pred).sum())
    recall=[pred[(groups==g)&(y==0)].mean() for g in set(groups[y==0])]
    print('AV9 metric',tag,'correct',tp,'false',fp,'missed',int((y==0).sum()-tp),
          'dog mean recall',round(float(np.mean(recall)),4))

def train(rows):
    groups,y,x=map(np.asarray,zip(*rows))
    if len(set(groups))!=17 or x.shape[1]!=48 or not np.isfinite(x).all():raise ValueError('bad input')
    cache={}
    scores=margin(x,y,groups,cache)
    selected=np.zeros(len(y),dtype=bool)
    for a,b in LeaveOneGroupOut().split(x,y,groups):
        inner=margin(x[a],y[a],groups[a],cache)
        selected[b]=scores[b]>=choose(inner,y[a])
    measure('original cutoff',scores>=.5,y,groups)
    measure('nested cutoff',selected,y,groups)
    print('AV9 metric final cutoff',choose(scores,y))
    predictions=np.full(len(y),-1)
    for a,b in LeaveOneGroupOut().split(x,y,groups):
        assert not set(groups[a]).intersection(groups[b])
        weights,bias=fit(x[a],y[a])
        predictions[b]=(x[b]@weights.T+bias).argmax(axis=1)
    assert (predictions>=0).all()
    print('AV9 validation',names,confusion_matrix(y,predictions).tolist())
    for i,name in enumerate(names):
        ids=set(groups[y==i])
        recalls=[np.mean(predictions[(groups==g)&(y==i)]==i) for g in ids]
        print('AV9 metric',name,'dogs',len(ids),'mean recall',round(float(np.mean(recalls)),4))
    weights,bias=fit(x,y)
    data={'names':names,'weights':weights.tolist(),'bias':bias.tolist()}
    Path('av9.json').write_text(json.dumps(data,allow_nan=False))
    print('AV9 export',json.dumps(data,separators=(',',':'),allow_nan=False))

if __name__=='__main__':train(list(records()))
