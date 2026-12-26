"""Experimental, manually labelled gross posture classifier; never infers emotion."""
import argparse
import json
import random
from pathlib import Path
from collections import Counter
import numpy as np
import torch
from torch.nn import functional as F
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import confusion_matrix, balanced_accuracy_score
from train_ap10k import PoseNet, PoseSet, crop_sample, GRID

CLASSES=["stand","sit","lie","unknown"]

@torch.no_grad()
def feature(model, stack):
    a=model.stem(stack)
    b=model.mid(a)
    c=model.deep(b)
    d=model.up1(torch.cat([F.interpolate(c,scale_factor=2,mode="nearest"),b],dim=1))
    e=model.up2(torch.cat([F.interpolate(d,scale_factor=2,mode="nearest"),a],dim=1))
    heat=model.head(e).flatten(2).softmax(-1)
    vis=model.visibility(c.mean(dim=(2,3))).sigmoid()
    gx=torch.arange(GRID).repeat(GRID)/float(GRID-1)
    gy=torch.arange(GRID).repeat_interleave(GRID)/float(GRID-1)
    ex=(heat*gx).sum(-1);ey=(heat*gy).sum(-1)
    geom=torch.cat([ex,ey,vis,heat.max(-1).values],dim=-1)
    spatial=F.adaptive_avg_pool2d(c, (3,3)).flatten(1)
    return torch.cat([geom*2,spatial],dim=1).numpy()

def collect(model, examples, aug=0):
    X=[]; y=[]
    for n in range(aug+1):
        ds=PoseSet([r[0] for r in examples],n>0)
        for i in range(0,len(examples),24):
            stack=torch.stack([ds[k][0] for k in range(i,min(i+24,len(examples)))])
            X.append(feature(model,stack))
            y.extend([CLASSES.index(r[1]) for r in examples[i:i+24]])
    return np.concatenate(X),np.array(y)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--data",type=Path,required=True)
    parser.add_argument("--weights",type=Path,required=True)
    parser.add_argument("--labels",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    torch.set_num_threads(5);torch.manual_seed(2026);np.random.seed(2026);random.seed(2026)
    model=PoseNet()
    model.load_state_dict(torch.load(args.weights,weights_only=True,map_location="cpu"));model.eval()
    source={r["image"]:r for r in json.loads((args.data/"dog-labels.json").read_text())}
    groups={"train":[],"val":[]}
    for record in json.loads(args.labels.read_text()):
        r=source[record["image"]]
        sample=crop_sample(args.data/"dogs"/Path(r["image"]).name,r["rows"][record["row"]])
        if sample:groups["train" if "/train/" in r["image"] else "val"].append((sample,record["posture"]))
    develop,validation=train_test_split(groups["train"],test_size=.2,random_state=2026,stratify=[r[1] for r in groups["train"]])
    print("train",Counter(r[1] for r in develop),"internal",Counter(r[1] for r in validation),"held out",Counter(r[1] for r in groups["val"]),flush=True)
    X,y=collect(model,develop,3);v,vy=collect(model,validation);test,ty=collect(model,groups["val"])
    scaler=StandardScaler().fit(X)
    X=scaler.transform(X);v=scaler.transform(v);test=scaler.transform(test)
    best=None
    for C in [.005,.02,.08,.3,1.0]:
        classifier=LogisticRegression(C=C,class_weight="balanced",max_iter=1000,random_state=2026).fit(X,y)
        accuracy=balanced_accuracy_score(vy,classifier.predict(v))
        if best is None or accuracy>best[0]: best=(accuracy,classifier,C)
    acc,clf,C=best
    # Gate: choose confidence threshold using only internal validation, not held-out.
    prob=clf.predict_proba(v)
    def performance(prob,y,threshold):
        label=prob.argmax(-1); maxprob=prob.max(-1)
        keep=(maxprob>=threshold)&(label!=CLASSES.index("unknown"))
        return {"predicted":int(keep.sum()),"precision":float((label[keep]==y[keep]).mean()) if keep.any() else None,
                "coverage":float(keep.mean()),"by_class":{CLASSES[i]:{"shown":int((keep&(label==i)).sum()),"correct":int((keep&(label==i)&(y==i)).sum())} for i in range(3)}}
    options=[]
    for threshold in np.arange(.45,.96,.05):
        m=performance(prob,vy,threshold)
        if m["predicted"]>=8 and m["precision"]>=.85:options.append((m["coverage"],float(threshold),m))
    selected=max(options,default=None,key=lambda x:x[0])
    report={"dev_balanced_accuracy":float(acc),"C":C,"held_out_balanced_accuracy":float(balanced_accuracy_score(ty,clf.predict(test))),
            "held_out_confusion_matrix":confusion_matrix(ty,clf.predict(test),labels=range(4)).tolist(),
            "classes":CLASSES,"held_out_samples":len(ty),"development_samples":len(develop),"internal_validation_samples":len(vy),
            "dev_gate":selected,
            "held_out_at_gate":performance(clf.predict_proba(test),ty,selected[1]) if selected else None}
    print(json.dumps(report,indent=2),flush=True)
    (args.out/"posture-report.json").write_text(json.dumps(report,indent=2)+"\n")
    # Numeric model candidate, not an asserted emotion detector. No raw photos packaged.
    np.savez(args.out/"posture-linear.npz",mean=scaler.mean_,scale=scaler.scale_,coef=clf.coef_,intercept=clf.intercept_,
             threshold=selected[1] if selected else 1.1)

if __name__=="__main__":
    main()
