"""Private, offline experimental face-point candidate audit.
Requires your own appropriately licensed models and evaluation frames.
Does not train, publish, or import user media. No per-point confidence
is supplied by the experimental model; all results are uncalibrated.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from ai_edge_litert.interpreter import Interpreter
import mediapipe as mp

def load_model(path):
    model = Interpreter(model_path=str(path), num_threads=2)
    model.allocate_tensors()
    return model

def predict(model, image):
    entry = model.get_input_details()[0]
    value = np.asarray(image, dtype=np.float32)[None] / 255
    model.set_tensor(entry["index"], value)
    model.invoke()
    return model.get_tensor(model.get_output_details()[0]["index"]).ravel()

def localize(model, image):
    w, h = image.size
    side = max(w, h)
    dx, dy = (side-w)//2, (side-h)//2
    padded = Image.new("RGB", (side, side))
    padded.paste(image, (dx, dy))
    raw = predict(model, padded.resize((224, 224)))
    if raw.shape != (4,) or not np.isfinite(raw).all():
        return None
    x1, y1, x2, y2 = raw.clip(0, 1)*side - np.array([dx,dy,dx,dy])
    x1, x2 = sorted((x1, x2))
    y1, y2 = sorted((y1, y2))
    ex, ey = .1*(x2-x1), .1*(y2-y1)
    box = (max(0,int(x1-ex)), max(0,int(y1-ey)), min(w,int(x2+ex)), min(h,int(y2+ey)))
    return box if min(box[2]-box[0], box[3]-box[1]) >= 64 else None

def overlap(a, b):
    x1,y1,x2,y2 = a
    x3,y3,x4,y4 = b
    intersection = max(0,min(x2,x4)-max(x1,x3))*max(0,min(y2,y4)-max(y1,y3))
    return intersection/max(1,(x2-x1)*(y2-y1)+(x4-x3)*(y4-y3)-intersection)

def dog_candidates(detector, image):
    w, h = image.size
    crops = [(0,0,w,h),(0,int(h*.3),w,int(h*.85)),(0,int(h*.4),int(w*.75),h)]
    found = []
    for index,(x,y,x2,y2) in enumerate(crops):
        pixels = np.asarray(image.crop((x,y,x2,y2)))
        result = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=pixels))
        for d in result.detections:
            b = d.bounding_box
            box = (max(0,x+b.origin_x),max(0,y+b.origin_y),
                   min(w,x+b.origin_x+b.width),min(h,y+b.origin_y+b.height))
            if box[2]>box[0] and box[3]>box[1]:
                found.append((d.categories[0].score,box,index))
    return [(s,b) for s,b,i in found
            if (i==0 and s>=.60) or (s>=.45 and any(i!=j and overlap(b,bb)>.5 for ss,bb,j in found))]

def run(args):
    locator, landmark = load_model(args.face_localizer), load_model(args.landmarks)
    base = mp.tasks.BaseOptions(model_asset_path=str(args.dog_detector))
    settings = mp.tasks.vision.ObjectDetectorOptions(base_options=base,
        score_threshold=.35,max_results=25,category_allowlist=["dog"])
    args.output.mkdir(parents=True,exist_ok=True)
    rows=[]
    with mp.tasks.vision.ObjectDetector.create_from_options(settings) as detector:
        for index,path in enumerate(sorted(args.frames.iterdir())):
            if path.suffix.lower() not in (".jpg",".jpeg",".png",".webp"):
                continue
            image=Image.open(path).convert("RGB")
            selected=dog_candidates(detector,image)
            # Do not silently select one vision track from several overlapping dogs.
            if not selected or any(overlap(a,b)<.25 for _,a in selected for _,b in selected):
                rows.append({"frame":index,"candidate":False})
                continue
            score,body=max(selected)
            box=localize(locator,image.crop(body))
            if box is None:
                rows.append({"frame":index,"candidate":False})
                continue
            w,h=box[2]-box[0],box[3]-box[1]
            box=tuple(n+(body[0] if i%2==0 else body[1]) for i,n in enumerate(box))
            raw=predict(landmark,image.crop(box).resize((384,384)))
            if raw.shape!=(92,) or not np.isfinite(raw).all():
                rows.append({"frame":index,"candidate":False})
                continue
            points=raw.reshape(46,2)
            inside=((points>=0)&(points<=1)).all(axis=1)
            points=points*np.array([w,h])+np.array(box[:2])
            row={"frame":index,"candidate":True,"dog_detector_score":float(score),
                 "points_in_crop":int(inside.sum()),"per_point_confidence":None}
            rows.append(row)
            if args.overlays:
                draw=ImageDraw.Draw(image)
                draw.rectangle(body,outline="green",width=3)
                draw.rectangle(box,outline="yellow",width=3)
                for x,y in points[inside]:
                    draw.ellipse((x-3,y-3,x+3,y+3),fill="red")
                image.save(args.output/f"candidate-{index:04d}.jpg")
    (args.output/"summary.json").write_text(json.dumps(rows,indent=2))
    print(sum(r["candidate"] for r in rows),"/",len(rows),"uncalibrated candidates")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ("frames","dog_detector","face_localizer","landmarks","output"):
        parser.add_argument("--"+name.replace("_","-"),type=Path,required=True)
    parser.add_argument("--overlays",action="store_true",help="Save debug images locally only")
    run(parser.parse_args())
