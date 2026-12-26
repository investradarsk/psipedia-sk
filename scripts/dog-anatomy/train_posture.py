import json,numpy as np
from pathlib import Path
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import balanced_accuracy_score
from collections import Counter
R=Path('/tmp/psipedia-dog-anatomy')
labels=json.loads((Path(__file__).parent/'posture-labels-all.json').read_text())
mapping={(x['image'],x['row']):x['posture'] for x in labels}
z=np.load(R/'features.npz')
y=np.array([mapping.get((p,int(i)),'UNLABELLED') for p,i in zip(z['paths'],z['row_indices'])])
splits=z['splits']; cls=z['cls'].astype(np.float32)
f=z['features'].astype(np.float32);pool=f.reshape(-1,384,4,4,4,4).mean(axis=(3,5)).reshape(-1,6144);del f
tr=(splits==0)&(y!='UNLABELLED');dev=(splits==1)&(y!='UNLABELLED');test=(splits==2)&(y!='UNLABELLED')
print([Counter(y[m]) for m in [tr,dev,test]],flush=True)
best=None
for mode,raw in [('cls',cls),('pool',pool),('both',np.concatenate([cls,pool],axis=1))]:
 sc=StandardScaler().fit(raw[tr]);xx=sc.transform(raw)
 for C in [.001,.01,.1,1]:
  clf=LogisticRegression(C=C,max_iter=400,class_weight='balanced').fit(xx[tr],y[tr])
  pred=clf.predict(xx[dev]);acc=balanced_accuracy_score(y[dev],pred)
  print(mode,C,acc,flush=True)
  if best is None or acc>best[0]:best=(acc,mode,C,sc,clf,xx)
a,mode,C,sc,clf,xx=best
def results(mask,gate=None):
 pr=clf.predict_proba(xx[mask]);pred=clf.classes_[pr.argmax(1)];actual=y[mask];conf=pr.max(1);out={}
 for p in clf.classes_:
  m=(pred==p)&(conf>= (gate.get(p,1.) if gate else 0))
  out[p]={'pred':int(m.sum()),'correct':int((m&(actual==p)).sum()),'total':int((actual==p).sum())}
 return out
print('DEV',results(dev),flush=True)
print('TEST',results(test),flush=True)
gates={'lie':.975,'sit':.90,'stand':.985}
print('GATES',gates,'DEV',results(dev,gates),'TEST',results(test,gates),flush=True)
weights=clf.coef_/sc.scale_;bias=clf.intercept_-weights@sc.mean_
np.concatenate([weights.astype('<f4').flatten(),bias.astype('<f4')]).tofile(R/'posture-head.bin')
(R/'posture-head.json').write_text(json.dumps(dict(mode=mode,classes=clf.classes_.tolist(),weights=weights.tolist(),bias=bias.tolist(),gates=gates)))
(R/'posture-report.json').write_text(json.dumps(dict(mode=mode,C=C,dev=results(dev),heldout=results(test),gates=gates,dev_gated=results(dev,gates),heldout_gated=results(test,gates)),indent=2))
