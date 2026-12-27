#!/usr/bin/env python3
"""Offline SQLite import of Appels et al. (2026) facial landmark references.
Source: Mendeley Data V5, DOI 10.17632/swk97wxzzg.5, CC BY 4.0.
Machine-derived landmark coordinates are NOT human ground truth. Manual
ethogram labels are aggregates by recording, never applied to each frame.
"""
import argparse, csv, hashlib, io, json, math, re, sqlite3, struct, zipfile
from collections import Counter
from pathlib import Path
import openpyxl

DOI = "10.17632/swk97wxzzg.5"
SOURCE = "https://data.mendeley.com/datasets/swk97wxzzg/5"
FILES = {
 "landmark_data1.zip": "ea8ea508e24b520a9ed074b5c547c5a05856060efc3b3e252d7ad4dc7448f4ee",
 "landmark_data2.zip": "1d73c757ec9ab1c4b9bdfd5e46a4e260acea8fbb193946e16b20d7298689ba18",
 "Manually_coded_data.xlsx": "7f3bb9dbffdbdd36c9b8385bcb96a742a65d4dea0119cbc34aa5a505a0387dbe",
}
NAME = re.compile(r"landmark_data([12])/(Subj\d+)(_Kontrolle)?\.csv$")
NUM = re.compile(r"[-+]?(?:\d*\.\d+|\d+\.?)(?:[Ee][-+]?\d+)?")
SCHEMA = """
PRAGMA foreign_keys=ON;
CREATE TABLE source(doi TEXT PRIMARY KEY, url TEXT, license TEXT, provenance TEXT);
CREATE TABLE session(id TEXT PRIMARY KEY,dog TEXT NOT NULL,condition TEXT NOT NULL,
  source_file TEXT NOT NULL,source_sha256 TEXT NOT NULL,
  UNIQUE(dog,condition));
CREATE TABLE frame(session TEXT NOT NULL REFERENCES session(id),row_number INTEGER NOT NULL,
  frame_index INTEGER NOT NULL,time_sec REAL NOT NULL,confidence REAL NOT NULL,
  source_detection_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('machine_46','missing','unsupported_shape')),
  coordinates_f64le BLOB,PRIMARY KEY(session,row_number),
  CHECK((status='machine_46' AND length(coordinates_f64le)=736) OR
        (status!='machine_46' AND coordinates_f64le IS NULL)));
CREATE TABLE manual_session(dog TEXT NOT NULL,condition TEXT NOT NULL,
  provenance TEXT NOT NULL,ethogram_aggregates TEXT NOT NULL CHECK(json_valid(ethogram_aggregates)),
  PRIMARY KEY(dog,condition));
CREATE INDEX frame_time ON frame(session,time_sec);
"""
def sha(data): return hashlib.sha256(data).hexdigest()
def get_files(archive):
    with zipfile.ZipFile(archive) as outer:
        result={}
        for item in outer.infolist():
            name=item.filename.rsplit("/",1)[-1]
            if name in FILES:
                if name in result or item.file_size>50_000_000: raise ValueError("unexpected file")
                data=outer.read(item)
                if sha(data)!=FILES[name]: raise ValueError("source version mismatch: "+name)
                result[name]=data
        if set(result)!=set(FILES): raise ValueError("missing source file")
        return result
def import_data(archive,db_path):
    files=get_files(archive)
    db_path=Path(db_path)
    if db_path.exists(): raise ValueError("Refusing to overwrite reference database")
    db=sqlite3.connect(db_path)
    stats=Counter()
    try:
        db.executescript(SCHEMA)
        db.execute("INSERT INTO source VALUES(?,?,?,?)",(DOI,SOURCE,"CC-BY-4.0","Appels et al. 2026 V5, machine coordinates plus independent manual session aggregates"))
        for archive_name in ("landmark_data1.zip","landmark_data2.zip"):
            with zipfile.ZipFile(io.BytesIO(files[archive_name])) as z:
                for item in sorted(z.infolist(),key=lambda i:i.filename):
                    m=NAME.fullmatch(item.filename)
                    if not m: continue
                    if item.file_size>20_000_000: raise ValueError("unexpected CSV size")
                    folder,dog,control=m.groups()
                    cond="control" if control else "fireworks"
                    session=f"{dog}/{cond}"
                    data=z.read(item)
                    db.execute("INSERT INTO session VALUES(?,?,?,?,?)",(session,dog,cond,item.filename,sha(data)))
                    reader=csv.DictReader(io.StringIO(data.decode("utf-8-sig"),newline=""))
                    if reader.fieldnames!=["frame_count","time_sec","id","conf","landmarks"]:
                        raise ValueError("unexpected columns")
                    batch=[]
                    for index,row in enumerate(reader):
                        t,conf,frame=float(row["time_sec"]),float(row["conf"]),int(row["frame_count"])
                        if not(math.isfinite(t) and t>=0 and math.isfinite(conf) and 0<=conf<=1 and frame>=0):
                            raise ValueError("invalid index/clock/confidence")
                        text=row["landmarks"].strip()
                        values=[] if text=="0" else [float(x) for x in NUM.findall(text)]
                        status="missing" if text=="0" else "machine_46" if len(values)==92 and all(map(math.isfinite,values)) else "unsupported_shape"
                        points=struct.pack("<92d",*values) if status=="machine_46" else None
                        batch.append((session,index,frame,t,conf,row["id"] or None,status,points))
                        stats[status]+=1
                        if status=="machine_46" and conf>=0.5: stats["machine_46_conf_ge_0_5"]+=1
                        if len(batch)==1000:
                            db.executemany("INSERT INTO frame VALUES(?,?,?,?,?,?,?,?)",batch);batch=[]
                    db.executemany("INSERT INTO frame VALUES(?,?,?,?,?,?,?,?)",batch)
        wb=openpyxl.load_workbook(io.BytesIO(files["Manually_coded_data.xlsx"]),read_only=True,data_only=True)
        rows=wb["Behaviours"].values
        headers=tuple(next(rows))
        if headers[:5]!=("SubjID","Breed","Coat_colour_length","Ear_shape","Condition"):raise ValueError("unexpected ethogram columns")
        for row in rows:
            if row[0] is None:continue
            rec=dict(zip(headers,row))
            dog,cond=rec.pop("SubjID"),rec.pop("Condition")
            if not re.fullmatch(r"Subj\d+",dog) or cond not in {"control","fireworks"}:raise ValueError("invalid session")
            db.execute("INSERT INTO manual_session VALUES(?,?,?,?)",(dog,cond,"published manually coded session aggregates",json.dumps(rec,ensure_ascii=False,allow_nan=False)))
        wb.close()
        sessions=db.execute("SELECT COUNT(*) FROM session").fetchone()[0]
        dogs=db.execute("SELECT COUNT(DISTINCT dog) FROM session").fetchone()[0]
        manual=db.execute("SELECT COUNT(*),COUNT(DISTINCT dog) FROM manual_session").fetchone()
        joined=db.execute("SELECT COUNT(*) FROM manual_session m JOIN session s USING(dog,condition)").fetchone()[0]
        if (sessions,dogs,manual,sum(stats[k] for k in ("missing","machine_46","unsupported_shape")))!=(86,43,(72,36),293273): raise ValueError("source coverage differs from verified release")
        distinct_frames=db.execute("SELECT COUNT(*) FROM (SELECT session,frame_index FROM frame GROUP BY session,frame_index)").fetchone()[0]
        repeated_groups=db.execute("SELECT COUNT(*) FROM (SELECT session,frame_index FROM frame GROUP BY session,frame_index HAVING COUNT(*)>1)").fetchone()[0]
        db.commit()
        assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
        return {"source_doi":DOI,"license":"CC-BY-4.0","source_file_sha256":FILES,
                "sessions":sessions,"dogs":dogs,"frame_rows":293273,"distinct_source_frame_indices":distinct_frames,
                "repeated_frame_index_groups":repeated_groups,"frame_status":dict(stats),
                "manual_session_rows":manual[0],"manual_dogs":manual[1],"manual_matched_sessions":joined,
                "training_performed":False,"coordinates":"model-generated observations; not manually verified point truth; repeated frame indices preserved, not treated as independent samples",
                "manual_annotations":"session-level behavior aggregates; not individual frame labels",
                "grouping":"participant ID, both fireworks and control together"}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive")
    p.add_argument("database")
    p.add_argument("--summary",required=True)
    a=p.parse_args()
    summary=import_data(a.archive,a.database)
    with Path(a.summary).open("x",encoding="utf-8") as f:json.dump(summary,f,indent=2,ensure_ascii=False);f.write("\n")
    print(json.dumps(summary,indent=2,ensure_ascii=False))
