#!/usr/bin/env python3
"""Offline research reference from DOI 10.5281/zenodo.7229918.
License listed Other (Open); no redistribution or production training absent clarification.
Imports only dog trajectories and manual area intervals; no surveys, video, names/real dates.
"""
import argparse, collections, csv, hashlib, io, json, math, re, sqlite3, zipfile
from pathlib import Path
MD5='491b69ada99a502c4a980e3b3ad88fe8'
POINTS=('atlas','head_centre','hips','left_ear','right_ear','snout','tail_base','tail_tip')
CONTEXT={'bp':'both-persons','np':'no-person','op':'owner-only','sp':'stranger-only'}
PATTERN=re.compile(r'^3D_tracking_(\d+)_data_from_dog-tracking-projekt-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_dst_(.+)_(bp|np|op|sp)_generated_\d+_\d+\.csv$')
def hashes(path):
    m,s=hashlib.md5(),hashlib.sha256()
    with Path(path).open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):m.update(b);s.update(b)
    return m.hexdigest(),s.hexdigest()
def num(v):
    if v in ('','NA','NaN'):return None
    x=float(v)
    return x if math.isfinite(x) else None
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('archive');p.add_argument('output_prefix');a=p.parse_args()
    md5,sha=hashes(a.archive)
    if md5!=MD5:raise ValueError('Unexpected source archive')
    z=zipfile.ZipFile(a.archive)
    track=[]
    for f in z.namelist():
        if '/data/detector2/' not in f or not f.endswith('.csv'):continue
        m=PATTERN.fullmatch(Path(f).name)
        if not m:raise ValueError('Unexpected trajectory name')
        track.append((int(m[1]),m[2].lower(),m[3],f))
    dogs={s:f'dog-{i:03d}' for i,s in enumerate(sorted({x[1] for x in track}),1)}
    if len(dogs)!=37 or len(track)!=148 or len({(x[1],x[2]) for x in track})!=148:raise ValueError('Unexpected source coverage')
    out=Path(a.output_prefix+'.sqlite')
    if out.exists():raise FileExistsError(out)
    db=sqlite3.connect(out);db.executescript('''
    CREATE TABLE sessions(session INT PRIMARY KEY,dog TEXT NOT NULL,condition TEXT NOT NULL,sha256 TEXT,frames INT,points INT,UNIQUE(dog,condition));
    CREATE TABLE track(session INT REFERENCES sessions(session),frame INT,point TEXT,x REAL,y REAL,z REAL,reprojection_error REAL,camera_count INT,PRIMARY KEY(session,frame,point)) WITHOUT ROWID;
    CREATE TABLE manual_intervals(session INT REFERENCES sessions(session),start_s REAL,end_s REAL,label TEXT,category TEXT,start_frame INT,end_frame INT);
    CREATE TABLE summary(session INT REFERENCES sessions(session),point TEXT,metrics_json TEXT,PRIMARY KEY(session,point));
    ''')
    pts=collections.Counter();status=collections.Counter();context=collections.Counter();session_map={}; scoring_map={}; total_frames=0
    for sid,source_dog,condition,path in sorted(track):
        content=z.read(path);dog=dogs[source_dog];session_map[(source_dog,condition)]=sid
        scoring_name=Path(path).name.split('_data_from_',1)[1].rsplit('_generated_',1)[0]
        if scoring_name in scoring_map:raise ValueError('Duplicate recording key')
        scoring_map[scoring_name]=(sid,source_dog,condition)
        db.execute('insert into sessions values(?,?,?,?,?,?)',(sid,dog,condition,hashlib.sha256(content).hexdigest(),0,0))
        data=[];frames=set()
        for row in csv.DictReader(io.StringIO(content.decode('utf-8-sig'))):
            point=row['name']; frame_value=num(row['frame_count'])
            if frame_value is None or not frame_value.is_integer():raise ValueError('Nonintegral frame')
            frame=int(frame_value)
            if point not in POINTS or frame<0:raise ValueError('Invalid source point/frame')
            xyz=[num(row[k]) for k in ('x','y','z')]
            nc_value=num(row['ncameras']);nc=int(nc_value) if nc_value is not None and nc_value.is_integer() else 0;err=num(row['err'])
            if nc<2 or any(v is None for v in xyz):status['unusable']+=1
            elif err is None:status['missing_error']+=1
            else:status['coordinate_and_error_present']+=1
            data.append((sid,frame,point,*xyz,err,nc));pts[point]+=1;frames.add(frame)
        db.executemany('insert into track values(?,?,?,?,?,?,?,?)',data)
        db.execute('update sessions set frames=?,points=? where session=?',(len(frames),len(data),sid))
        context[condition]+=1;total_frames+=len(frames)
    def rows(name):
        p=[p for p in z.namelist() if p.endswith('/data/'+name)]
        if len(p)!=1:raise ValueError('Missing source file')
        return csv.DictReader(io.StringIO(z.read(p[0]).decode('utf-8-sig')))
    manual=collections.Counter(); manual_subject_alias_conflicts=0
    for r in rows('dog_exploration_3Dtracking_scoringdata.csv'):
        dog=r['Subject'].lower();condition=r['Scoring'].rsplit('_',1)[-1]
        match=scoring_map.get(r['Scoring'])
        if match is None or match[2]!=condition:raise ValueError('Unmatched manual recording')
        sid,source_dog,_=match
        if dog!=source_dog:manual_subject_alias_conflicts+=1
        start,end=num(r['Start']),num(r['Stop']);assert start is not None and end is not None and 0<=start<=end
        label=r['Value'];category=r['Behaviour']
        if label not in ('trial','caregiver','objects','stranger','door_left','door_right') or category not in ('interest_area','trial'):raise ValueError('Unexpected manual category')
        db.execute('insert into manual_intervals values(?,?,?,?,?,?,?)',(sid,start,end,label,category,int(float(r['Start_Frame'])),int(float(r['Stop_Frame']))))
        manual[category+'/'+label]+=1
    # Keep only numeric machine-derived aggregates, never subject/demographic fields.
    summary_rows=0
    for r in rows('distance_travelled_summary_data.csv'):
        sid=session_map[(r['subject'].lower(),r['condition'])]
        point=r['name']; assert point in POINTS
        data={k:num(v) for k,v in r.items() if k not in ('','subject','name','condition','owner_chair','stranger_chair')}
        db.execute('insert into summary values(?,?,?)',(sid,point,json.dumps(data,sort_keys=True)))
        summary_rows+=1
    db.commit();assert db.execute('pragma integrity_check').fetchone()[0]=='ok';assert db.execute('pragma foreign_key_check').fetchall()==[]
    assert db.execute('select count(*) from track').fetchone()[0]==sum(pts.values())
    s={'source_doi':'10.5281/zenodo.7229918','license_label':'Other (Open); scope not confirmed','source_sha256':sha,'source_md5':md5,'dogs':len(dogs),'sessions':len(track),'distinct_session_frames':total_frames,'source_3d_keypoint_rows':sum(pts.values()),'coordinate_status':dict(status),'point_counts':dict(pts),'condition_counts':dict(context),'manual_intervals':sum(manual.values()),'manual_subject_alias_conflict_rows_joined_by_exact_recording_key':manual_subject_alias_conflicts,'manual_category_counts':dict(manual),'machine_aggregate_rows':summary_rows,'scope':'Offline quarantine only. Loopy multi-camera triangulated predictions, not hand-verified joints. Eight keypoints including both ears and tail tip; these are not whole-body poses. Independent manual duration/area annotations are not emotion labels. No raw media, original dog names, survey, dates, source coordinates or model weights committed. No implied commercial permission.'}
    db.close()
    with Path(a.output_prefix+'.json').open('x') as f:json.dump(s,f,indent=2,sort_keys=True);f.write('\n')
    print(json.dumps(s,indent=2))
if __name__=='__main__':main()
