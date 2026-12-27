#!/usr/bin/env python3
"""Import PRS Group28 CC-BY-4.0 annotations/skeletons, excluding APT and raw media."""
import argparse,csv,hashlib,json,math,sqlite3
from pathlib import Path
from collections import Counter
import numpy as np
REV='658daa4f09902fddaf5db3a66b48898f680acd34'
POINTS='L_Eye R_Eye Nose Neck Root_of_tail L_Shoulder L_Elbow L_F_Paw R_Shoulder R_Elbow R_F_Paw L_Hip L_Knee L_B_Paw R_Hip R_Knee R_B_Paw'.split()
MANIFESTS={'dog':'data/dog_behavior/dog_behavior_clips.csv','interaction':'data/interaction/clips.csv'}
def main():
 ap=argparse.ArgumentParser(description=__doc__)
 ap.add_argument('source',type=Path);ap.add_argument('tree',type=Path);ap.add_argument('db',type=Path);ap.add_argument('summary',type=Path);ap.add_argument('--allow-partial',action='store_true')
 a=ap.parse_args(); assert not a.db.exists(), 'Refusing to overwrite database'
 entries={x['path']:x for x in json.loads(a.tree.read_text()) if x['type']=='file' and x['path'].endswith(('.npz','.json','.csv')) and 'APT' not in x['path']}
 hashes={}
 for rel,e in sorted(entries.items()):
  f=a.source/rel
  if not f.exists():
   if a.allow_partial and rel.endswith('.npz'):continue
   raise ValueError(f'Missing {rel}')
  b=f.read_bytes();assert len(b)==e['size'],rel
  h=hashlib.sha256(b).hexdigest()
  assert (h==e['lfs']['oid'] if 'lfs' in e else hashlib.sha1(f'blob {len(b)}\0'.encode()+b).hexdigest()==e['oid']),rel
  hashes[rel]=h
 c=sqlite3.connect(a.db);c.execute('PRAGMA foreign_keys=ON')
 c.executescript('''CREATE TABLE clip(kind TEXT,id TEXT,dog_id TEXT NOT NULL,video_id TEXT NOT NULL,person_id TEXT,label TEXT NOT NULL,source_valid INTEGER CHECK(source_valid IN (0,1)),start_sec REAL,end_sec REAL,source_duration REAL,width INTEGER,height INTEGER,fps INTEGER,frames INTEGER,source_file TEXT,PRIMARY KEY(kind,id));
 CREATE TABLE frame(kind TEXT,id TEXT,frame_index INTEGER,dog_points_f32le BLOB NOT NULL,dog_box_f32le BLOB NOT NULL,person_points_f32le BLOB,person_box_f32le BLOB,dog_visible_points INTEGER,PRIMARY KEY(kind,id,frame_index),FOREIGN KEY(kind,id) REFERENCES clip(kind,id));
 CREATE TABLE evaluation_frame(id TEXT PRIMARY KEY,kind TEXT,clip_id TEXT,dog_id TEXT,width INTEGER,height INTEGER,box_json TEXT,source_file TEXT,FOREIGN KEY(kind,clip_id) REFERENCES clip(kind,id));
 CREATE TABLE evaluation_point(frame_id TEXT REFERENCES evaluation_frame(id),label TEXT,x REAL,y REAL,PRIMARY KEY(frame_id,label)); CREATE TABLE provenance(path TEXT PRIMARY KEY,sha256 TEXT NOT NULL);''')
 c.executemany('INSERT INTO provenance VALUES (?,?)',hashes.items())
 report={'dataset':'PRS Group28','revision':REV,'license':'CC BY 4.0 for annotations and generated skeletons; APT and third-party media excluded','source':'https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data','source_files_verified':len(hashes),'source_tree_sha256':hashlib.sha256(a.tree.read_bytes()).hexdigest(),'point_order':POINTS,'datasets':{}}
 for kind,rel in MANIFESTS.items():
  stats=Counter(); labels=Counter();validlabels=Counter();dogs=set();videos=set();people=set()
  for r in csv.DictReader((a.source/rel).open(encoding='utf-8-sig',newline='')):
   id=r['clip_id'];d=r['dog_id'];v=r['source_video_id'];p=r.get('person_id');valid=int(r['valid']);label=r.get('behavior_label') or r['interaction']
   start,end,dur=map(float,(r['start_sec'],r['end_sec'],r['duration_sec']));assert end>=start and dur>=0 and all(map(math.isfinite,(start,end,dur)))
   dogs.add(d);videos.add(v)
   if p:people.add(p)
   labels[label]+=1;stats['clips']+=1
   if valid: validlabels[label]+=1;stats['source_valid']+=1
   file=f'data/skeletons_generated/{kind}_{id}.npz'; width=height=fps=frames=None; seq=box=None
   if file in hashes:
    with np.load(a.source/file,allow_pickle=False) as z:
     seq=z['skeletons'];box=z['boxes'];fps=int(z['fps']);width,height=map(int,z['image_size']);frames=seq.shape[1]
    assert seq.shape==(2,frames,17,3) and box.shape==(2,frames,5) and fps==15 and width>0 and height>0 and frames>0,file
    assert np.isfinite(seq).all() and np.isfinite(box).all() and ((seq[...,2]>=0)&(seq[...,2]<=1)).all(),file
    if kind=='dog':assert not np.any(seq[0]) and not np.any(box[0]),file
    stats['skeleton_files']+=1;stats['frames']+=frames
   else:
    stats['missing_skeletons']+=1
    if valid and not a.allow_partial:raise ValueError(f'Valid clip missing skeleton: {id}')
   c.execute('INSERT INTO clip VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(kind,id,d,v,p,label,valid,start,end,dur,width,height,fps,frames,file if seq is not None else None))
   if seq is not None:
    for t in range(frames):
     confident=int(np.count_nonzero(seq[1,t,:,2]>=.5));stats['dog_point_slots']+=17;stats['dog_points_confidence_ge_0_5']+=confident
     stats['dog_frames_with_points']+=int(np.any(seq[1,t,:,2]>0))
     stats['person_frames_with_points']+=int(np.any(seq[0,t,:,2]>0))
     blob=lambda x:np.asarray(x,dtype='<f4').tobytes()
     c.execute('INSERT INTO frame VALUES (?,?,?,?,?,?,?,?)',(kind,id,t,blob(seq[1,t]),blob(box[1,t]),blob(seq[0,t]) if kind=='interaction' else None,blob(box[0,t]) if kind=='interaction' else None,confident))
  report['datasets'][kind]={**stats,'dogs':len(dogs),'source_videos':len(videos),'people':len(people),'labels':dict(labels),'valid_labels':dict(validlabels)}
 for rel in hashes:
  if not rel.endswith('.json'):continue
  j=json.loads((a.source/rel).read_bytes());id=Path(rel).stem;clip=id.rsplit('_f',1)[0]
  dog=c.execute('SELECT dog_id FROM clip WHERE kind=? AND id=?',('dog',clip)).fetchone(); dog_id=dog[0] if dog else clip.split('_',1)[0]
  box=[s['points'] for s in j['shapes'] if s['label']=='dog' and s['shape_type']=='rectangle'];assert len(box)==1
  c.execute('INSERT INTO evaluation_frame VALUES (?,?,?,?,?,?,?,?)',(id,'dog' if dog else None,clip if dog else None,dog_id,j['imageWidth'],j['imageHeight'],json.dumps(box[0]),rel))
  for s in j['shapes']:
   if s['shape_type']=='point':
    assert s['label'] in POINTS and len(s['points'])==1,rel
    x,y=s['points'][0];assert math.isfinite(x) and math.isfinite(y)
    c.execute('INSERT INTO evaluation_point VALUES (?,?,?,?)',(id,s['label'],x,y))
 c.commit()
 report['evaluation']={'frames':c.execute('SELECT COUNT(*) FROM evaluation_frame').fetchone()[0],'dogs':c.execute('SELECT COUNT(DISTINCT dog_id) FROM evaluation_frame').fetchone()[0],'matched_manifest_frames':c.execute('SELECT COUNT(*) FROM evaluation_frame WHERE clip_id IS NOT NULL').fetchone()[0],'human_corrected_points':c.execute('SELECT COUNT(*) FROM evaluation_point').fetchone()[0]}
 report['integrity']=c.execute('PRAGMA integrity_check').fetchone()[0];assert report['integrity']=='ok' and not c.execute('PRAGMA foreign_key_check').fetchall()
 c.close();a.summary.write_text(json.dumps(report,indent=2,sort_keys=True)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
