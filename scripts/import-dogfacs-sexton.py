#!/usr/bin/env python3
"""Import Sexton v2 dog-only trial counts into offline SQLite; no owner survey or video.
Source CC BY 4.0, DOI 10.17632/br92x9768y.2, associated paper 10.3390/ani13142385.
"""
import argparse, collections, hashlib, io, json, re, sqlite3, zipfile
from pathlib import Path
import openpyxl
INNER_SHA='41159127681d02cd5fa55fe712b1959a84ccab5b9e5c140f39a524e830984323'
CONTEXT={1:'rest-no-human-eye-contact',2:'silent-human-eye-contact',3:'eye-contact-unfamiliar-words',4:'eye-contact-familiar-words'}
ROOT='Datasharing Files/'
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('archive');p.add_argument('output_prefix');a=p.parse_args()
    with zipfile.ZipFile(a.archive) as z:
        if len(z.namelist()) != 1: raise ValueError('Unexpected outer archive')
        b=z.read(z.namelist()[0])
    if hashlib.sha256(b).hexdigest()!=INNER_SHA: raise ValueError('Unexpected published inner archive')
    z=zipfile.ZipFile(io.BytesIO(b));out=Path(a.output_prefix+'.sqlite')
    if out.exists():raise FileExistsError(out)
    db=sqlite3.connect(out);db.executescript("""
      CREATE TABLE dogs(dog INTEGER PRIMARY KEY, source_file TEXT NOT NULL, sha256 TEXT NOT NULL, coder_id INT, behavior_sheet_subject INT, identity_status TEXT);
      CREATE TABLE trials(dog INT REFERENCES dogs(dog), trial INT, context TEXT, PRIMARY KEY(dog,trial));
      CREATE TABLE actions(dog INT, trial INT, code TEXT, source_column INT, count INT, note TEXT, PRIMARY KEY(dog,trial,code,source_column),FOREIGN KEY(dog,trial) REFERENCES trials(dog,trial));
      CREATE TABLE aggregate(dog INT, key TEXT, value INT, PRIMARY KEY(dog,key));
    """)
    docs=collections.Counter(); coverage=collections.Counter(); occurrences=collections.Counter(); types=collections.Counter(); dogs=set(); identity_conflicts=[]
    for path in sorted(z.namelist()):
        m=re.fullmatch(r'Datasharing Files/Coding Sheets/Sub(\d{3})_Coding.xlsx',path)
        if not m: continue
        dog=int(m[1]);blob=z.read(path);w=openpyxl.load_workbook(io.BytesIO(blob),read_only=True,data_only=True)
        s=w['Behavioral Coding Template'];rows=list(s.values)
        declared=rows[0][1] if isinstance(rows[0][1],int) else None
        status='missing-sheet-id' if declared is None else ('matched' if declared==dog else 'conflict-do-not-join')
        if status=='conflict-do-not-join':identity_conflicts.append({'file_subject':dog,'declared_subject':declared})
        coder=rows[1][1] if isinstance(rows[1][1],int) else None
        db.execute('insert into dogs values(?,?,?,?,?,?)',(dog,path,hashlib.sha256(blob).hexdigest(),coder,declared,status));dogs.add(dog)
        for t,context in CONTEXT.items():
            db.execute('insert into trials values(?,?,?)',(dog,t,context))
        for h in (4,14):
            for j,label in enumerate(rows[h]):
                if not isinstance(label,str):continue
                match=re.match(r'^(A[UD]\d+(?:\+\d+)?)\b',label)
                if not match: continue
                code=match[1]
                for t in CONTEXT:
                    idx=h+1+t
                    assert rows[idx][0]==f'Trial {t}'
                    v=rows[idx][j]
                    if isinstance(v,int) and v>=0: count,note=v,None;types['numeric']+=1;coverage[code]+=1;occurrences[code]+=v
                    elif v is None: count,note=None,None;types['blank']+=1
                    elif v=='persistent': count,note=None,v;types['qualitative']+=1
                    else: raise ValueError((dog,t,code,'unexpected cell'))
                    db.execute('insert into actions values(?,?,?,?,?,?)',(dog,t,code,j+1,count,note))
                docs[code]+=1
        w.close()
    # Restrict to published dog morphology and objective behavior aggregate keys, not surveys.
    w=openpyxl.load_workbook(io.BytesIO(z.read(ROOT+'Datasheet Clean_9.28_FINAL.xlsx')),read_only=True,data_only=True)
    data=list(w.worksheets[0].iter_rows(max_col=37,values_only=True))
    aggregate_dogs=set(); aggregate_count=0
    for row in data[1:]:
        dog=row[0]
        if type(dog) is not int or dog in aggregate_dogs:raise ValueError('aggregate dog mismatch')
        aggregate_dogs.add(dog)
        for k,v in zip(data[0][1:],row[1:]):
            if k not in ('PHYSICAL_SCORE','BEHAVIOR_OVERALL') and not re.fullmatch(r'BTRIAL[1-4]|(?:UPPERFACE|MIDFACE|MOUTH|EARS|HEADEYES)_(?:TOTAL|T[1-4])',k):continue
            if type(v) is not int or v<0: raise ValueError((dog,k,'unexpected count'))
            db.execute('insert into aggregate values(?,?,?)',(dog,k,v));aggregate_count+=1
    w.close()
    if len(aggregate_dogs)!=103 or len(dogs)!=103: raise ValueError('Coverage mismatch')
    db.commit();assert db.execute('pragma integrity_check').fetchone()[0]=='ok'
    assert db.execute('pragma foreign_key_check').fetchall()==[]
    summary={'doi':'10.17632/br92x9768y.2','license':'CC-BY-4.0','paper_doi':'10.3390/ani13142385','inner_sha256':INNER_SHA,'dogs':len(dogs),'trials':db.execute('select count(*) from trials').fetchone()[0],'action_cells':sum(types.values()),'cells_by_type':dict(types),'action_code_count':len(docs),'aggregate_numeric_rows':aggregate_count,'identity_conflicts':identity_conflicts,'identity_status_counts':dict(db.execute("select identity_status,count(*) from dogs group by identity_status")),'safe_joined_dog_ids':db.execute("select count(distinct dogs.dog) from dogs join aggregate on dogs.dog=aggregate.dog where identity_status='matched'").fetchone()[0],'aggregate_dogs':len(aggregate_dogs),'matched_file_subject_ids':len(aggregate_dogs&dogs),'file_only_ids':sorted(dogs-aggregate_dogs),'aggregate_only_ids':sorted(aggregate_dogs-dogs),'trial_context':CONTEXT,'action_coverage':{k:{'sheets':v,'explicit_numeric_cells':coverage[k],'recorded_count_sum':occurrences[k]} for k,v in sorted(docs.items())},'scope':'Trial-level human-coded action frequencies, not frame-level positions or individual emotion ground truth. Blank cells preserved as NULL, persistent kept qualitative. One released coding sheet per file subject; independent coder data not doubled. Conflicting or missing behavioral sheet IDs must be excluded from joined analysis until reconciled; one unmatched subject in each source is retained separately. Excluded owner survey and free-text notes.'}
    db.close()
    with Path(a.output_prefix+'.json').open('x') as f:json.dump(summary,f,indent=2,sort_keys=True);f.write('\n')
    print(json.dumps({k:v for k,v in summary.items() if k!='action_coverage'},indent=2))
if __name__=='__main__':main()
