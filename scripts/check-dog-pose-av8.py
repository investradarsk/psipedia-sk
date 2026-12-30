"""Audit Dog-Pose visibility and measurement eligibility without inferring hidden tips.
python scripts/check-dog-pose-av8.py dog-pose.zip
https://docs.ultralytics.com/datasets/pose/dog-pose/
"""
import collections, sys, zipfile

def visible(points,*indices):
    return all(points[i][2]==2 and all(0<=v<=1 for v in points[i][:2]) for i in indices)

def audit(archive):
    for part in ('train','val'):
        counts=collections.Counter()
        for filename in archive.namelist():
            if not filename.startswith('labels/'+part+'/') or not filename.endswith('.txt'):continue
            row=list(map(float,archive.read(filename).split()))
            if len(row)!=77 or row[0]!=0:raise ValueError(filename)
            p=[row[i:i+3] for i in range(5,77,3)]
            counts['total']+=1
            counts['tail_root']+=visible(p,12)
            counts['tail_both']+=visible(p,12,13)
            counts['ear_bases']+=visible(p,14,15)
            counts['both_ears_complete']+=visible(p,14,15,18,19)
            counts['both_eyes_nose']+=visible(p,16,20,21)
            counts['nose_root_front_rear']+=(visible(p,12,16) and
                (visible(p,0) or visible(p,6)) and (visible(p,3) or visible(p,9)))
        print(part,dict(counts))
if __name__=='__main__':
    with zipfile.ZipFile(sys.argv[1]) as archive:audit(archive)
