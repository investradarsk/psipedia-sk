#!/usr/bin/env python3
"""Offline session-level puppy whine measurements, DOI 10.5281/zenodo.19050512, CC BY 4.0.
No source audio, individual call labels, treatment recommendations, or owner identifiers.
"""
import argparse, collections, hashlib, io, json, math, sqlite3
from pathlib import Path
import openpyxl
MD5='ed6ddecd8f5dd34a368ce127aea30293'
CONDITIONS={'CONTROL','HARNESS','PHEROMONE','BOTH'}
FEATURES=('total_dur','lat_first_wh','dur_wh','nbr_wh','average_dur_wh',
'pitch_setting_min','pitch_setting_max','median_pitch_vr','mean_pitch_vr','std_deviation_vr',
'min_pitch_vr','max_pitch_vr','degree_voice_break_vr','jitter_local','shimmer_local',
'mean_intensity_dB','mean_harmonics_to_noise','entropy_mean','%_voc_label','nbr_wh_label',
'nbr_wh_none','prop_wh_none','nbr_wh_nlp','prop_wh_nlp','nbr_wh_1NLP','prop_wh_1NLP',
'nbr_wh_mixed_NLP','prop_wh_mixed_NLP','nbr_nlp','nbr_fj','prop_fj','nbr_sh','prop_sh',
'nbr_sb','prop_sb','nbr_bhf','prop_bhf','nbr_ch','prop_ch')
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output_prefix');a=p.parse_args()
    b=Path(a.source).read_bytes()
    if hashlib.md5(b).hexdigest()!=MD5:raise ValueError('Unexpected source workbook')
    w=openpyxl.load_workbook(io.BytesIO(b),read_only=True,data_only=True)
    table=list(w['Feuil1'].values);w.close()
    h=table[0];r=[dict(zip(h,x)) for x in table[1:]]
    if len(r)!=140:raise ValueError('Unexpected source coverage')
    dogs={v:f'pup-{i:03d}' for i,v in enumerate(sorted({x['identity'] for x in r},key=str),1)}
    mothers={v:f'mother-{i:02d}' for i,v in enumerate(sorted({x['mother_name'] for x in r},key=str),1)}
    if len(dogs)!=35 or len(mothers)!=7:raise ValueError('Unexpected participant coverage')
    out=Path(a.output_prefix+'.sqlite')
    if out.exists():raise FileExistsError(out)
    db=sqlite3.connect(out);db.executescript('''
    CREATE TABLE dogs(dog TEXT PRIMARY KEY, mother_group TEXT NOT NULL);
    CREATE TABLE sessions(dog TEXT REFERENCES dogs(dog),condition TEXT,day INT,age_label TEXT,source_row INT NOT NULL,
      PRIMARY KEY(dog,condition));
    CREATE TABLE measurements(dog TEXT,condition TEXT,field TEXT,value REAL,
      PRIMARY KEY(dog,condition,field),FOREIGN KEY(dog,condition) REFERENCES sessions(dog,condition));
    ''')
    groups={}; count=collections.Counter();nulls=collections.Counter();whines=0
    for i,x in enumerate(r,2):
        dog=dogs[x['identity']]; mother=mothers[x['mother_name']]
        if groups.setdefault(dog,mother)!=mother:raise ValueError('Inconsistent dam group')
        db.execute('insert or ignore into dogs values(?,?)',(dog,mother))
        cond=x['condition'];day=x['day'];age=x['age']
        if cond not in CONDITIONS or day not in (1,2,3,4) or not isinstance(age,str) or not age.startswith('J') or not age[1:].isdigit():raise ValueError('Unexpected context')
        db.execute('insert into sessions values(?,?,?,?,?)',(dog,cond,day,age,i));count[cond]+=1
        for k in FEATURES:
            v=x[k]
            if v is None:nulls[k]+=1
            elif type(v) not in (int,float) or not math.isfinite(v):raise ValueError((k,'invalid nonnumeric'))
            db.execute('insert into measurements values(?,?,?,?)',(dog,cond,k,v))
        if type(x['nbr_wh']) is not int or x['nbr_wh']<0:raise ValueError('Unexpected source count')
        whines+=x['nbr_wh']
    for dog in groups:
        if set(x[0] for x in db.execute('select condition from sessions where dog=?',(dog,)))!=CONDITIONS:raise ValueError('Missing paired condition')
    db.commit();assert db.execute('pragma integrity_check').fetchone()[0]=='ok';assert db.execute('pragma foreign_key_check').fetchall()==[]
    summary={'source_doi':'10.5281/zenodo.19050512','license':'CC-BY-4.0','source_md5':MD5,
    'source_sha256':hashlib.sha256(b).hexdigest(),'dogs':len(dogs),'mother_groups':len(mothers),'sessions':len(r),
    'condition_counts':dict(count),'acoustic_fields':len(FEATURES),'measurement_cells':len(r)*len(FEATURES),
    'explicit_numeric_cells':len(r)*len(FEATURES)-sum(nulls.values()),'missing_cells':sum(nulls.values()),
    'missing_by_field':dict(nulls),'source_reported_whine_count_sum':whines,
    'source_sampling_percentage_values':sorted({x['%_voc_label'] for x in r}),
    'source_nbr_wh_label_sum_fractional':round(sum(x['nbr_wh_label'] for x in r),1),
    'scope':'Session-level acoustic measurements and counts; not 69,851 individual audio clips. No raw audio. Experimental treatment conditions are not emotion ground truth. Fractional label-count values retained, not inflated into individual annotations. Use dam-group held-out analysis where feasible.'}
    db.close()
    with Path(a.output_prefix+'.json').open('x') as f:json.dump(summary,f,indent=2,sort_keys=True);f.write('\n')
    print(json.dumps(summary,indent=2))
if __name__=='__main__':main()
