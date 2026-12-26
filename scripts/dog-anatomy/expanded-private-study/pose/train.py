import json,time,numpy as np
from pathlib import Path
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import balanced_accuracy_score,confusion_matrix
R=Path('/tmp/dog-pose-large')
while not (R/'features.npz').exists():time.sleep(3)
# wait for archive writer to finish
time.sleep(4)
z=np.load(R/'features.npz'); classes=np.array([{'standing':'stand','sitting':'sit','lying':'lie','undefined':'unknown'}[x] for x in z['labels']]); splits=z['splits']; tr=splits=='train';dev=splits=='dev';hold=splits=='test'
models=[]
for mode in ['pool','cls']:
 f=z[mode].astype(np.float32)
 sc=StandardScaler().fit(f[tr]);xx=sc.transform(f)
 for C in [.0001,.001,.01,.1]:
  clf=LogisticRegression(C=C,max_iter=400,class_weight='balanced').fit(xx[tr],classes[tr]); pred=clf.predict(xx[dev]);acc=balanced_accuracy_score(classes[dev],pred)
  print(mode,C,round(acc,4),flush=True);models.append((acc,mode,C,sc,clf,xx))
acc,mode,C,sc,clf,xx=max(models,key=lambda a:a[0]);h=clf.classes_
def stats(mask,gates=None):
 probs=clf.predict_proba(xx[mask]);p=h[probs.argmax(axis=1)];conf=probs.max(axis=1);actual=classes[mask]
 result={}
 for c in h:
  sel=(p==c)&(conf>= (gates.get(c,1.1) if gates else 0))
  result[c]={'correct':int((sel&(actual==c)).sum()),'shown':int(sel.sum()),'total':int((actual==c).sum())}
 return result
gates={}
for c in h:
 if c=='unknown':continue
 for t in np.arange(.4,1,.01):
  r=stats(dev,{c:t})[c]
  if r['shown']>=15 and r['correct']/r['shown']>=.90:gates[c]=float(t);break
report=dict(model=mode,C=C,dev_accuracy=acc,test_accuracy=balanced_accuracy_score(classes[hold],clf.predict(xx[hold])),dev=stats(dev),heldout=stats(hold),gates=gates,dev_gated=stats(dev,gates),heldout_gated=stats(hold,gates))
print(json.dumps(report,indent=2),flush=True)
(R/'report.json').write_text(json.dumps(report,indent=2))
weights=clf.coef_/sc.scale_;bias=clf.intercept_-weights@sc.mean_
np.concatenate([weights.astype('<f4').flatten(),bias.astype('<f4')]).tofile(R/'posture-head.bin')
(R/'posture-head.json').write_text(json.dumps(dict(mode=mode,classes=h.tolist(),weights=weights.tolist(),bias=bias.tolist(),gates=gates)))
