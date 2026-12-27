#!/usr/bin/env python3
"""Offline clip posture benchmark. No raw image, audio, or emotional inference."""
import argparse,json,sqlite3
from pathlib import Path
from collections import Counter
import numpy as np
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.dummy import DummyClassifier
from sklearn.metrics import accuracy_score,balanced_accuracy_score,f1_score,confusion_matrix
def clip_features(seq, gravity=False):
  p=seq[:,:,:2].astype(float);conf=seq[:,:,2];seen=conf>=.5
  scale=np.linalg.norm(p[:,3]-p[:,4],axis=1);ok=seen[:,3]&seen[:,4]&(scale>1)
  if ok.sum()<3:return None
  # Body-axis frame, removing source resolution and absolute image location.
  center=p[:,3];unit=(p[:,4]-center)/np.maximum(scale[:,None],1);perp=np.stack([-unit[:,1],unit[:,0]],axis=1)
  rel=(p-center[:,None,:])/np.maximum(scale[:,None,None],1)
  q=np.stack([np.sum(rel*unit[:,None,:],axis=2),np.sum(rel*perp[:,None,:],axis=2)],axis=2)
  q[~(seen&ok[:,None])]=np.nan
  pair_idx=np.triu_indices(17,1);pair=np.linalg.norm(q[:,pair_idx[0]]-q[:,pair_idx[1]],axis=2)
  vel=np.linalg.norm(np.diff(q,axis=0),axis=2)
  import warnings
  with warnings.catch_warnings():
   warnings.simplefilter('ignore',RuntimeWarning)
   f=np.r_[np.nanmedian(pair,axis=0),np.nanstd(pair,axis=0),np.nanmedian(vel,axis=0),np.nanstd(vel,axis=0)]
   if gravity:
    # Preserve vertical direction in upright recordings, pooling left/right limbs.
    vertical = rel[:, :, 1].copy()
    vertical[~(seen & ok[:, None])] = np.nan
    symmetric = [(0,1),(2,),(4,),(5,8),(6,9),(7,10),(11,14),(12,15),(13,16)]
    heights = np.array([np.nanmean(vertical[:, ids], axis=1) for ids in symmetric]).T
    # Nose relative to paws, hip height, fore/hind limb extension and their change.
    limb = heights[:, [5,8,5,8,8]] - heights[:, [1,6,3,5,1]]
    signals = np.column_stack([heights, limb])
    f = np.r_[f, np.nanmedian(signals, axis=0), np.nanstd(signals, axis=0)]
  return f

def load_features(path, gravity=False):
 c=sqlite3.connect(path); rows=c.execute("SELECT id,dog_id,video_id,label FROM clip WHERE kind='dog' AND source_valid=1 AND frames IS NOT NULL AND label!='playing_alone'").fetchall()
 # Connected components of IDs ensure both source dogs AND source videos remain disjoint.
 parent={}
 def root(x):
  if x not in parent:parent[x]=x
  while parent[x]!=x:x=parent[x]
  return x
 def union(x,y):parent[root(y)]=root(x)
 for id,d,v,l in rows:union('d:'+d,'v:'+v)
 features=[];labels=[];groups=[];excluded=Counter()
 # Use only anatomy, confidence and relative consecutive-frame movement.
 for id,d,v,l in rows:
  seq=np.array([np.frombuffer(b,dtype='<f4').reshape(17,3) for b, in c.execute("SELECT dog_points_f32le FROM frame WHERE kind='dog' AND id=? ORDER BY frame_index",(id,))])
  f=clip_features(seq,gravity)
  if f is None:excluded[l]+=1;continue
  features.append(f);labels.append(l);groups.append(root('d:'+d))
 x=np.array(features);y=np.array(labels);g=np.array(groups)
 c.close()
 return x,y,g,excluded

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('db',type=Path);ap.add_argument('out',type=Path);a=ap.parse_args()
 x,y,g,excluded=load_features(a.db)
 classes=sorted(set(y))
 assert len(classes)==5 and len(set(g))>=5
 pred={k:np.empty(len(y),dtype=object) for k in ('majority','balanced_logistic')};folds=[]
 for i,(tr,te) in enumerate(StratifiedGroupKFold(n_splits=5,shuffle=True,random_state=28).split(x,y,g)):
  assert not set(g[tr])&set(g[te]);assert set(y[tr])==set(classes)
  folds.append({'fold':i,'train_clips':len(tr),'test_clips':len(te),'test_groups':len(set(g[te])),'test_classes':dict(Counter(y[te]))})
  for name,model in [('majority',DummyClassifier(strategy='most_frequent')),('balanced_logistic',make_pipeline(SimpleImputer(strategy='median',keep_empty_features=True),StandardScaler(),LogisticRegression(class_weight='balanced',max_iter=1000,C=.2)))]: 
   model.fit(x[tr],y[tr]);pred[name][te]=model.predict(x[te])
 report={'scope':'Offline, student-manual stable clip labels, machine-generated points. Not an emotion or translation model, not a continuous detector; excludes ambiguous playing_alone, APT and evaluation frames. No deployed weights.','clips':len(y),'groups':len(set(g)),'classes':classes,'class_counts':dict(Counter(y)),'excluded_insufficient_visible_body_axis':dict(excluded),'features':x.shape[1],'folds':folds,'results':{}}
 for name,v in pred.items():
  p=v.astype(str);report['results'][name]={'accuracy':accuracy_score(y,p),'balanced_accuracy':balanced_accuracy_score(y,p),'macro_f1':f1_score(y,p,average='macro'),'confusion_matrix':confusion_matrix(y,p,labels=classes).tolist()}
 a.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
