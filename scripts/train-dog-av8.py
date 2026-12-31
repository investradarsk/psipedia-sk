"""Run from repository root with the Barkopedia_Dog_Act_Env train folder as argv[1].
Uses the same mel filter bank as the browser. No recordings exported.
"""
import csv, hashlib, io, json, math, re, sys, zipfile
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import balanced_accuracy_score, confusion_matrix

root=Path(sys.argv[1])
rows=list(csv.DictReader((root/'train_label.csv').open(encoding='utf-8-sig')))
labels={r['audio_id']:(r['activity'].strip().lower(),r['environement'].strip().lower()) for r in rows}
assert len(rows)==len(labels)==12480
hann=np.hanning(512)
pos=(np.log1p(np.arange(256)*16000/512/700)-np.log1p(60/700))/(np.log1p(7600/700)-np.log1p(60/700))*25
filters=np.maximum(0,1-np.abs(pos[:,None]-np.arange(1,25)))
def spectrum(x):
    clean=np.pad(x-x.mean(dtype=np.float64),(0,15600-len(x))).astype('f4')
    frames=np.lib.stride_tricks.sliding_window_view(clean,512)[::256]*hann
    energy=np.sum(frames**2,axis=1)
    if energy.max()<512*.00006**2:return
    keep=energy>=energy.max()*.02
    if keep.sum()<4:return
    powers=np.abs(np.fft.rfft(frames[keep])[:,:256])**2@filters
    features=np.log(1e-6+powers/(512*energy[keep,None]))
    return np.stack((features.mean(axis=0),features.std(axis=0)),axis=1).ravel().tolist()

def extract():
    seen=set()
    for part in (1,2):
        with zipfile.ZipFile(root/f'split{part}.zip') as z:
            for info in z.infolist():
                if not re.fullmatch(r'split[12]/audio_\d{5}\.wav',info.filename):continue
                key=Path(info.filename).stem
                assert key in labels and key not in seen and info.file_size < 20000000
                seen.add(key)
                x,sr=sf.read(io.BytesIO(z.read(info)),dtype='float32',always_2d=True)
                x=x.mean(axis=1)
                if sr!=16000:
                    g=math.gcd(sr,16000)
                    x=resample_poly(x,16000//g,sr//g)
                if len(x)<1600:continue
                power=np.add.reduceat(x*x,np.arange(0,len(x),800))
                start=max(0,int(np.argmax(power))*800+400-7800)
                x=x[start:start+15600].astype('<f4')
                digest=hashlib.sha256(x.tobytes()).hexdigest()
                vector=spectrum(x)
                if vector:yield [key,digest,vector]
    assert seen==set(labels)

def train(data):
    unique={}
    for key,digest,v in data:
        if digest in unique and unique[digest][0]!=labels[key]:unique[digest]=(None,None)
        else:unique[digest]=(labels[key],v)
    keep=[(h,y,x) for h,(y,x) in unique.items() if y]
    print('eligible',len(data),'unique unambiguous',len(keep))
    split=np.array([int(h[:8],16)%5 for h,_,_ in keep])
    train=split<3
    test=split==4
    x=np.array([v for _,_,v in keep])
    scaler=StandardScaler().fit(x[train])
    x=scaler.transform(x)
    out={}
    for index,name in enumerate(['activity','environment']):
        y=np.array([labels[index] for _,labels,_ in keep])
        if index:y=np.array([s if s in ['indoor (general)','near other animals','near door','near window','bathroom','vehicle interior','on grass'] else 'other' for s in y])
        clf=LogisticRegression(C=.25,max_iter=500,class_weight='balanced').fit(x[train],y[train])
        print(name,clf.classes_)
        for mask in [split==3,test]:
            pred=clf.predict(x[mask])
            prob=clf.predict_proba(x[mask]).max(axis=1)
            print('n',mask.sum(),'accuracy',np.mean(pred==y[mask]),'balanced',balanced_accuracy_score(y[mask],pred))
            print(confusion_matrix(y[mask],pred,labels=clf.classes_))
            for t in [.5,.7,.85]:
                print(t,int((prob>=t).sum()),int(((pred==y[mask]) & (prob>=t)).sum()))
        weights=clf.coef_/scaler.scale_
        out[name]=dict(labels=clf.classes_.tolist(),weights=weights.round(7).tolist(),bias=(clf.intercept_-weights@scaler.mean_).round(7).tolist())
    Path('lib/dog-voice-av8-weights.ts').write_text('// Barkopedia_Dog_Act_Env · diagnostic comparison only. See scripts/train-dog-av8.py\nexport const av8='+json.dumps(out,separators=(',',':'))+';\n')

if __name__=='__main__':
    data=list(extract())
    train(data)
