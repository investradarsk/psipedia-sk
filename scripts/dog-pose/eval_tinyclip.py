"""Evaluate TinyCLIP image features for visible posture, offline on annotated AP-10K.
Model from onnx-community/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M-ONNX MIT.
No text or photos are sent to any provider.
"""
import argparse,json,hashlib
from pathlib import Path
import numpy as np
from PIL import Image
import onnxruntime as ort
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.metrics import balanced_accuracy_score,confusion_matrix

CLASSES=["stand","sit","lie","unknown"]
SHA="10921310ddef06557ec1598d1260470a0a4db53f70ffe0deb60b946dcad6d27a"

def crop(path,row):
    im=Image.open(path).convert("RGB")
    w,h=im.size
    cx,cy,bw,bh=map(float,row[1:5]);size=max(w*bw,h*bh)*1.12
    im=im.transform((224,224),Image.Transform.AFFINE,
        (size/224,0,cx*w-size/2,0,size/224,cy*h-size/2),
        Image.Resampling.BICUBIC,fillcolor=(114,114,114))
    return np.asarray(im)

def image_features(session,rows,source,data):
    results=[]
    for i in range(0,len(rows),12):
        batch=[]
        for r in rows[i:i+12]:
            item=source[r["image"]]
            im=crop(data/"dogs"/Path(r["image"]).name,item["rows"][r["row"]])
            batch.append(im)
        images=np.array(batch,dtype=np.float32)/255
        images=(images-np.array([.48145466,.4578275,.40821073],np.float32))/np.array([.26862954,.26130258,.27577711],np.float32)
        values=session.run(["image_embeds"],{"input_ids":np.array([[49406,49407]],np.int64),
          "attention_mask":np.ones((1,2),np.int64),"pixel_values":images.transpose(0,3,1,2)})[0]
        results.append(values)
    return np.concatenate(results)

def main():
    parser=argparse.ArgumentParser()
    for name in ['data','model','labels','out']:parser.add_argument("--"+name,type=Path,required=True)
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    actual=hashlib.sha256(args.model.read_bytes()).hexdigest()
    if actual!=SHA:raise RuntimeError("model digest mismatch")
    opts=ort.SessionOptions();opts.intra_op_num_threads=4
    session=ort.InferenceSession(str(args.model),sess_options=opts,providers=["CPUExecutionProvider"])
    source={r["image"]:r for r in json.loads((args.data/"dog-labels.json").read_text())}
    rows=json.loads(args.labels.read_text());train=[r for r in rows if "/train/" in r["image"]];held=[r for r in rows if "/val/" in r["image"]]
    dev,val=train_test_split(train,test_size=.2,random_state=2026,stratify=[r["posture"] for r in train])
    X=image_features(session,dev,source,args.data);y=np.array([CLASSES.index(r["posture"]) for r in dev])
    V=image_features(session,val,source,args.data);vy=np.array([CLASSES.index(r["posture"]) for r in val])
    T=image_features(session,held,source,args.data);ty=np.array([CLASSES.index(r["posture"]) for r in held])
    best=None
    for C in [.1,1,10,50,100]:
        model=LogisticRegression(C=C,class_weight="balanced",max_iter=1000,random_state=2026).fit(X,y)
        acc=balanced_accuracy_score(vy,model.predict(V))
        if best is None or acc>best[0]:best=(acc,model,C)
    acc,model,C=best
    def metrics(p,y,t):
        label=p.argmax(-1);mask=(p.max(-1)>=t)&(label!=3)
        return {"predicted":int(mask.sum()),"precision":float((label[mask]==y[mask]).mean()) if mask.any() else None,
                "coverage":float(mask.mean()),"by_class":{CLASSES[i]:{"shown":int((mask&(label==i)).sum()),"correct":int((mask&(label==i)&(y==i)).sum())} for i in range(3)}}
    options=[]
    for threshold in np.arange(.45,.96,.05):
        m=metrics(model.predict_proba(V),vy,threshold)
        if m["predicted"]>=8 and m["precision"]>=.85:options.append((m["coverage"],float(threshold),m))
    gate=max(options,default=None,key=lambda x:x[0])
    report={"dev_balanced_accuracy":float(acc),"C":C,"held_out_balanced_accuracy":float(balanced_accuracy_score(ty,model.predict(T))),
      "held_out_confusion_matrix":confusion_matrix(ty,model.predict(T),labels=range(4)).tolist(),
      "held_out_samples":len(ty),"development_samples":len(dev),"internal_validation_samples":len(val),
      "classes":CLASSES,"dev_gate":gate,"held_out_at_gate":metrics(model.predict_proba(T),ty,gate[1]) if gate else None}
    print(json.dumps(report,indent=2),flush=True);(args.out/"tinyclip-report.json").write_text(json.dumps(report,indent=2)+"\n")
    np.savez(args.out/"tinyclip-linear.npz",coef=model.coef_,intercept=model.intercept_,threshold=gate[1] if gate else 1.1)

if __name__=="__main__":main()
