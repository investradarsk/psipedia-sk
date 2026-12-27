#!/usr/bin/env python3
"""Exploratory comparison of paired fireworks/control recordings, not emotion inference."""
import argparse,sqlite3,json
from pathlib import Path
import numpy as np
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.metrics import accuracy_score,balanced_accuracy_score,f1_score,confusion_matrix

def load_features(path):
 db=sqlite3.connect(path); assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
 sessions=db.execute("SELECT id,dog,condition FROM session ORDER BY dog,condition").fetchall()
 pairs=np.triu_indices(46,1);records={};coverage={}
 for sess,dog,condition in sessions:
  n=db.execute("SELECT COUNT(DISTINCT frame_index) FROM frame WHERE session=?",(sess,)).fetchone()[0]
  q=db.execute("""SELECT frame_index,coordinates_f64le FROM frame WHERE session=? AND status='machine_46' AND confidence>=.5 ORDER BY frame_index,confidence DESC,row_number""",(sess,))
  seq=[];last=None
  for frame,blob in q:
   if frame==last:continue
   last=frame
   p=np.frombuffer(blob,dtype='<f8').reshape(46,2)
   if not np.isfinite(p).all():continue
   dist=np.linalg.norm(p[pairs[0]]-p[pairs[1]],axis=1)
   scale=np.median(dist)
   if scale<=1e-8:continue
   seq.append(dist/scale)
  coverage[(dog,condition)]=(len(seq),n)
  if len(seq)>=20:
   d=np.array(seq); records[(dog,condition)]=np.r_[np.median(d,axis=0),np.percentile(d,75,axis=0)-np.percentile(d,25,axis=0)]
 dogs=sorted({d for _,d,_ in sessions if (d,'control') in records and (d,'fireworks') in records})
 X=[]; y=[];groups=[];coverage_x=[]
 for d in dogs:
  for cond in ('control','fireworks'):
   X.append(records[(d,cond)]);y.append(int(cond=='fireworks'));groups.append(d)
   n,total=coverage[(d,cond)];coverage_x.append([n/max(total,1)])
 X=np.array(X);y=np.array(y);g=np.array(groups)
 db.close()
 return X,y,g,coverage_x,dogs,coverage,sessions

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('db',type=Path);ap.add_argument('out',type=Path);a=ap.parse_args()
 X,y,g,coverage_x,dogs,coverage,sessions=load_features(a.db)
 cv=LeaveOneGroupOut()
 pred=np.zeros(len(y),dtype=int);base=np.zeros(len(y),dtype=int);coverage_x=np.array(coverage_x)
 forced_pair=0
 for tr,te in cv.split(X,y,g):
  assert len(te)==2 and not set(g[tr])&set(g[te])
  clf=make_pipeline(StandardScaler(),LogisticRegression(C=.05,class_weight='balanced',max_iter=1000))
  clf.fit(X[tr],y[tr]);pred[te]=clf.predict(X[te])
  forced_pair+=int(y[te[np.argmax(clf.decision_function(X[te]))]]==1)
  b=make_pipeline(StandardScaler(),LogisticRegression(C=1,max_iter=1000));b.fit(coverage_x[tr],y[tr]);base[te]=b.predict(coverage_x[te])
 def metrics(p):
  return {'accuracy':accuracy_score(y,p),'balanced_accuracy':balanced_accuracy_score(y,p),'macro_f1':f1_score(y,p,average='macro'),'confusion_matrix':confusion_matrix(y,p,labels=[0,1]).tolist()}
 report={'source':'Appels et al. V5, DOI 10.17632/swk97wxzzg.5; CC BY 4.0','scope':'Exploratory session-level classification of fireworks versus control, not emotional state, not single-frame diagnosis or translation. Machine-generated landmarks, possible viewpoint/detection differences. Held-out dog for each test. Threshold and hyperparameters fixed before evaluation; no deployed weights.','total_paired_dogs':len(set(d for _,d,_ in sessions)),'eligible_dogs':len(dogs),'eligible_sessions':len(y),'excluded_dogs':len(set(d for _,d,_ in sessions))-len(dogs),'minimum_valid_frames_per_session':20,'min_source_confidence':.5,'session_features':X.shape[1],'coverage_by_condition':{c:{'all_sessions':sum(k[1]==c for k in coverage),'median_valid_frame_fraction':float(np.median([v[0]/v[1] for k,v in coverage.items() if k[1]==c]))} for c in ('control','fireworks')},'results':{'majority':metrics(np.zeros(len(y),dtype=int)),'coverage_only':metrics(base),'geometry':metrics(pred),'paired_forced_choice_accuracy':forced_pair/len(dogs),'paired_forced_choice_note':'Requires both matched recordings and assumes exactly one per condition; not a single-video classifier.'}}
 a.out.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
