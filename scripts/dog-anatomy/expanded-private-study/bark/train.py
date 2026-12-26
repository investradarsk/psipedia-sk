from pathlib import Path
import numpy as np,json
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.model_selection import LeaveOneGroupOut, GroupKFold
from sklearn.pipeline import make_pipeline
R=Path('/tmp/dog-bark-context')
rows=[np.load(p) for p in (R/'features').glob('*.npz')]
x=np.stack([r['features'] for r in rows]);y=np.array([str(r['context']) for r in rows]);g=np.array([str(r['dog']) for r in rows])
print('samples',len(y),'dogs',len(set(g)),'labels',dict(zip(*np.unique(y,return_counts=True))),flush=True)
# nested group validation, all segments of same individual stay in one fold
pred=np.empty(len(y),dtype='<U20'); probabilities=np.zeros((len(y),3));labels=np.unique(y)
for tr,te in LeaveOneGroupOut().split(x,y,g):
 scores=[]
 for C in [.001,.01,.1,1]:
  vals=[]
  for a,b in GroupKFold(n_splits=4).split(x[tr],y[tr],g[tr]):
   model=make_pipeline(StandardScaler(),LogisticRegression(C=C,max_iter=500,class_weight='balanced'));model.fit(x[tr][a],y[tr][a]);vals.append(np.mean(model.predict(x[tr][b])==y[tr][b]))
  scores.append((np.mean(vals),C))
 C=max(scores)[1];model=make_pipeline(StandardScaler(),LogisticRegression(C=C,max_iter=500,class_weight='balanced'));model.fit(x[tr],y[tr]);pred[te]=model.predict(x[te]);probabilities[te]=model.predict_proba(x[te]);print(g[te][0],len(te),round(np.mean(pred[te]==y[te]),2),flush=True)
acc=balanced_accuracy_score(y,pred);cm=confusion_matrix(y,pred,labels=labels)
print('balanced_accuracy',acc,'classes',labels,'matrix',cm,flush=True)
for t in [.5,.6,.7,.8,.9]:
 yes=probabilities.max(1)>=t;print('threshold',t,'shown',int(yes.sum()),'accuracy',float((pred[yes]==y[yes]).mean()) if yes.any() else None)
(R/'report.json').write_text(json.dumps({'samples':len(y),'dogs':len(set(g)),'balanced_accuracy':acc,'labels':labels.tolist(),'confusion':cm.tolist()},indent=2))
