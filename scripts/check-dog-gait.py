"""Project Han et al. (2024) Labrador motion capture into two orthogonal views.
python scripts/check-dog-gait.py /path/to/data/raw_mocap_data/dog_*.bvh | node scripts/check-dog-gait.mjs
Source: https://github.com/Tencent-RoboticsX/lifelike-agility-and-play
Requires numpy and scipy. Positions are the six-channel BVH translations
(including the bind offset); adding OFFSET again would double bone lengths.
"""
import json
import sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation

JOINTS = {2:'Bip01_HeadNub',3:'b__Neck',4:'b_Tail001',7:'b__LeftFinger',
          10:'b_RightFinger',13:'b_LeftToe',16:'b_RightToe',11:'b_LeftLegUpper',14:'b_RightLegUpper'}

def read(path):
    header, data = path.read_text().split('MOTION')
    stack, names, parents = [], [], []
    for line in header.splitlines():
        bits = line.split()
        if not bits:
            continue
        if bits[0] in ('ROOT', 'JOINT'):
            parents.append(stack[-1] if stack else None)
            names.append(bits[1])
        elif bits[0] == '{':
            stack.append(len(names)-1)
        elif bits[0] == '}':
            stack.pop()
        elif bits[0] == 'CHANNELS' and bits[1:] != '6 Xposition Yposition Zposition Zrotation Xrotation Yrotation'.split():
            raise ValueError('Unexpected channel order')
    count, interval, values = data.strip().split('\n',2)
    if abs(float(interval.split()[-1])-1/120)>1e-6:
        raise ValueError('Expected 120 Hz')
    samples = np.fromstring(values,sep=' ').reshape(int(count.split()[-1]),len(names),6)[::12]
    pos = samples[:,:,:3].copy()
    rot = Rotation.from_euler('ZXY',samples[:,:,3:].reshape(-1,3),degrees=True).as_matrix().reshape(*pos.shape,3)
    for i,p in enumerate(parents):
        if p is not None:
            pos[:,i] = pos[:,p]+np.einsum('ijk,ik->ij',rot[:,p],pos[:,i])
            rot[:,i] = rot[:,p] @ rot[:,i]
    return {k:pos[:,names.index(v)] for k,v in JOINTS.items()}

if __name__=='__main__':
    for arg in sys.argv[1:]:
        path = Path(arg)
        points = read(path)
        center = (points[3]+points[4])/2
        scale = np.median(np.linalg.norm(points[3]-points[4],axis=1))*5
        for axis in [0,2]:
            view = {k:((v-center)[:,[axis,1]]/[scale,-scale]+.5).round(6).tolist() for k,v in points.items()}
            # Independent reference: travel in the original horizontal plane
            # over fixed, non-overlapping 0.6s windows, before camera centering.
            ref = []
            for i in range(0,len(center)-6,7):
                rel = (center[i:i+7]-center[i])[:,[0,2]]/(scale/5)
                paws = max(np.linalg.norm(v[i:i+7]-v[i],axis=1).max()/(scale/5)
                           for k,v in points.items() if k in [7,10,13,16])
                if np.linalg.norm(rel,axis=1).max()<.12 and paws<.15:
                    ref.append([i,'still'])
                elif abs(rel[-1,axis//2])> .9 and abs(rel[-1,1-axis//2])<.5:
                    ref.append([i,'travel'])
            print(json.dumps([path.stem,axis,view,ref]))
