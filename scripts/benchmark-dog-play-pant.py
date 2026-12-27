#!/usr/bin/env python3
"""Offline, dog-disjoint sound-type benchmark on Dog Play Pant v2 (CC BY 4.0).
Oracle segment boundaries; not a continuous detector or emotion translator.
Requires numpy, scipy, scikit-learn and the adjacent import-dog-play-pant.py.
"""
import argparse, collections, hashlib, importlib.util, io, json, math, sqlite3, zipfile
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import wavfile
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import LeaveOneGroupOut, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SOURCE_MD5 = "655f4ea80ebdc1c2cd5ac0c7eee4b5d3"
CLASSES = ["Bark/yelp", "Growl", "Grunt", "Pant", "Whine"]
BANDS = np.array([0,125,250,375,500,750,1000,1500,2000,3000,4000,6000,8001])

def hashes(path):
    md5, sha = hashlib.md5(), hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1024*1024), b""):
            md5.update(chunk); sha.update(chunk)
    return md5.hexdigest(), sha.hexdigest()

def get_features(x, sr):
    assert sr == 16000
    if len(x) < 400:
        x = np.pad(x, ((0,400-len(x)), (0,0)))
    # Average channel power, rather than averaging potentially out-of-phase waveforms.
    freq, _, spec = signal.stft(x.T, fs=sr, nperseg=400, noverlap=240, nfft=512, axis=-1)
    power = np.mean(abs(spec)**2, axis=0)
    total = np.sum(power, axis=0) + 1e-20
    weights = power / total
    centroid = freq @ weights
    bandwidth = np.sqrt(np.sum((freq[:, None]-centroid)**2*weights, axis=0))
    rolls = freq[np.argmax(np.cumsum(weights, axis=0) >= .85, axis=0)]
    flatness = np.exp(np.mean(np.log(power+1e-20), axis=0)) / (np.mean(power, axis=0)+1e-20)
    dominant = freq[np.argmax(power, axis=0)]
    rms = 10*np.log10(total)
    rows = [centroid, bandwidth, rolls, flatness, dominant, rms]
    for lo,hi in zip(BANDS[:-1],BANDS[1:]):
        rows.append(np.log10(np.sum(weights[(freq>=lo)&(freq<hi)],axis=0)+1e-8))
    # No duration feature, but oracle segment boundaries still give an advantage.
    output = np.ravel([[np.mean(r), np.std(r), np.percentile(r,25), np.percentile(r,75)] for r in rows])
    if not np.all(np.isfinite(output)):
        raise ValueError("Nonfinite features")
    return output.tolist()

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("audio"); p.add_argument("annotations"); p.add_argument("output_prefix")
    a=p.parse_args()
    md5,sha=hashes(a.audio)
    if md5 != SOURCE_MD5: raise ValueError("Not the published v2 audio archive")
    spec=importlib.util.spec_from_file_location("annotations",Path(__file__).with_name("import-dog-play-pant.py"))
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    records,annsha=mod.read_annotations(a.annotations)
    byfile=collections.defaultdict(list)
    for r in records: byfile[r["recording"]].append(r)
    prefix=Path(a.output_prefix)
    dbpath=Path(str(prefix)+".sqlite")
    if dbpath.exists(): raise FileExistsError(dbpath)
    con=sqlite3.connect(dbpath)
    con.executescript("""
      CREATE TABLE recordings(file TEXT PRIMARY KEY, dog TEXT, rate INT, channels INT, samples INT, seconds REAL, sha256 TEXT);
      CREATE TABLE intervals(id INTEGER PRIMARY KEY, file TEXT REFERENCES recordings(file), dog TEXT, start REAL, end REAL, tier TEXT,label TEXT, overlap INT, reason TEXT, features TEXT);
      CREATE INDEX interval_dog ON intervals(dog);
    """)
    features, labels, groups = [],[],[]
    exclusions=collections.Counter(); counts=collections.Counter(); eligible_dogs=collections.defaultdict(set)
    total_seconds=0; channels=collections.Counter(); max_over=0
    with zipfile.ZipFile(a.audio) as z:
        members={Path(i.filename).name:i for i in z.infolist() if i.filename.startswith("03 Play session recordings/") and i.filename.endswith(".wav")}
        if set(members)!=set(byfile): raise ValueError("Audio/label session mismatch")
        for filename, rs in sorted(byfile.items()):
            raw=z.read(members[filename]); hz, wav=wavfile.read(io.BytesIO(raw))
            if hz != 48000 or not np.issubdtype(wav.dtype,np.signedinteger): raise ValueError("Unexpected source PCM format")
            data=wav.reshape(len(wav),-1)
            duration=len(data)/hz
            total_seconds+=duration; channels[str(data.shape[1])]+=1
            con.execute("INSERT INTO recordings VALUES(?,?,?,?,?,?,?)",(filename,rs[0]["participant"],hz,data.shape[1],len(data),duration,hashlib.sha256(raw).hexdigest()))
            for i,r in enumerate(rs):
                start,end=r["start_s"],r["end_s"]
                if start<0 or end>duration+1/hz: raise ValueError((filename,start,end,duration))
                overlap=any(i!=j and min(end,s["end_s"])-max(start,s["start_s"])>1/hz and (s["tier"],s["label"])!=(r["tier"],r["label"]) for j,s in enumerate(rs))
                reason=None; f=None
                if r["tier"]!="calls" or r["label"] not in CLASSES: reason="outside_target"
                elif overlap: reason="other_label_overlap"
                elif end-start<.05: reason="under_50ms"
                else:
                    x=data[round(start*hz):min(len(data),round(end*hz))].astype(np.float32)/float(2**(wav.dtype.itemsize*8-1))
                    x=signal.resample_poly(x,1,3,axis=0)
                    f=get_features(x,16000)
                    features.append(f); labels.append(r["label"]); groups.append(r["participant"])
                    counts[r["label"]]+=1; eligible_dogs[r["label"]].add(r["participant"])
                if reason: exclusions[reason]+=1
                con.execute("INSERT INTO intervals(file,dog,start,end,tier,label,overlap,reason,features) VALUES(?,?,?,?,?,?,?,?,?)",(filename,r["participant"],start,end,r["tier"],r["label"],int(overlap),reason,json.dumps(f) if f is not None else None))
    con.commit()
    assert con.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
    assert con.execute("select count(*) from intervals").fetchone()[0]==len(records)
    con.close()
    X=np.array(features); y=np.array(labels); g=np.array(groups)
    logo=LeaveOneGroupOut()
    assert set(y)==set(CLASSES)
    assert all(not set(g[tr])&set(g[te]) and set(y[tr])==set(CLASSES) for tr,te in logo.split(X,y,g))
    results={}
    for name,est in [("majority",DummyClassifier(strategy="most_frequent")),("balanced_logistic",make_pipeline(StandardScaler(),LogisticRegression(class_weight="balanced",max_iter=2000,random_state=0)))]:
        pred=cross_val_predict(est,X,y,groups=g,cv=logo)
        results[name]={"accuracy":accuracy_score(y,pred),"macro_f1":f1_score(y,pred,average="macro"),"balanced_accuracy":balanced_accuracy_score(y,pred),"labels":CLASSES,"confusion_matrix":confusion_matrix(y,pred,labels=CLASSES).tolist(),"per_class":classification_report(y,pred,labels=CLASSES,output_dict=True,zero_division=0)}
    summary={"source_doi":mod.DOI,"license":"CC-BY-4.0","audio_sha256":sha,"annotation_sha256":annsha,"audio_verified":True,"recordings":len(byfile),"dogs":len({r["participant"] for r in records}),"audio_seconds":round(total_seconds,3),"sample_rate":48000,"channels_by_recording":dict(channels),"intervals_in_bounds":len(records),"feature_rows":len(y),"feature_dimensions":X.shape[1],"benchmark_dogs":len(set(g)),"class_counts":dict(sorted(counts.items())),"class_dogs":{k:len(v) for k,v in sorted(eligible_dogs.items())},"excluded":dict(exclusions),"cross_validation":"LeaveOneGroupOut, participant; no tuning on held-out dogs","results":results,"scope":"Expert-selected intervals in social play. No duration feature, mixed bark/yelp label. Not a continuous detector; no meaning/translation, no deploy. Off-label context and real-world recordings not validated."}
    with Path(str(prefix)+".json").open("x") as f: json.dump(summary,f,indent=2,sort_keys=True); f.write("\n")
    print(json.dumps({k:v for k,v in summary.items() if k != "results"},indent=2))
    print({k:{i:round(v[i],4) for i in ("accuracy","macro_f1","balanced_accuracy")} for k,v in results.items()})
if __name__=="__main__": main()
