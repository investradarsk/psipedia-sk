"""Experimental, local-only AP-10K dog landmark training and held-out evaluation.
See docs/dog-anatomy-plan.md. Never deploy a model solely from training accuracy.
"""
import argparse
import json
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance
import torch
from torch import nn
from torch.nn import functional as F
from torch.utils.data import Dataset, DataLoader

SIZE = 128
GRID = 32
N = 17
FLIP = np.array([1, 0, 2, 3, 4, 8, 9, 10, 5, 6, 7, 14, 15, 16, 11, 12, 13])
KEYPOINTS = ("left_eye", "right_eye", "nose", "neck", "root_of_tail", "left_shoulder",
             "left_elbow", "left_front_paw", "right_shoulder", "right_elbow",
             "right_front_paw", "left_hip", "left_knee", "left_back_paw",
             "right_hip", "right_knee", "right_back_paw")


def crop_sample(path, row):
    with Image.open(path) as src:
        src = src.convert("RGB")
        width, height = src.size
        cx, cy, w, h = map(float, row[1:5])
        cx, cy, w, h = cx*width, cy*height, w*width, h*height
        side = 1.22 * max(w, h)
        if side < 30:
            return None
        x, y = cx-side/2, cy-side/2
        image = src.transform((SIZE,SIZE), Image.Transform.AFFINE,
                              (side/SIZE,0,x,0,side/SIZE,y), Image.Resampling.BILINEAR,
                              fillcolor=(114,114,114))
        points = np.array(row[5:],dtype=np.float32).reshape(N,3)
        visible = points[:,2] == 2
        coords = np.stack(((points[:,0]*width-x)/side,(points[:,1]*height-y)/side),axis=-1)
        visible &= np.all((coords >= 0) & (coords <= 1),axis=1)
        return np.array(image), coords.astype(np.float32), visible.astype(np.float32)


class PoseSet(Dataset):
    def __init__(self, examples, aug=False):
        self.examples, self.aug = examples, aug

    def __len__(self):
        return len(self.examples)

    def __getitem__(self, i):
        image, coords, visible = self.examples[i]
        coords, visible = coords.copy(), visible.copy()
        if self.aug:
            if random.random() < 0.5:
                image = image[:,::-1].copy()
                coords = coords[FLIP]
                coords[:,0] = 1-coords[:,0]
                visible = visible[FLIP]
            angle = random.uniform(-12,12) * math.pi/180
            scale = random.uniform(0.90,1.08)
            dx, dy = random.uniform(-0.035,0.035),random.uniform(-0.035,0.035)
            a = scale*np.array([[math.cos(angle),-math.sin(angle)],[math.sin(angle),math.cos(angle)]])
            shift = np.array([0.5+dx,0.5+dy])-a@np.array([0.5,0.5])
            inv = np.linalg.inv(a)
            trans = -inv @ shift * SIZE
            image=Image.fromarray(image).transform((SIZE,SIZE),Image.Transform.AFFINE,
                (inv[0,0],inv[0,1],trans[0],inv[1,0],inv[1,1],trans[1]),
                Image.Resampling.BILINEAR,fillcolor=(114,114,114))
            image=ImageEnhance.Color(image).enhance(random.uniform(.65,1.35))
            image=ImageEnhance.Brightness(image).enhance(random.uniform(.68,1.28))
            image=np.array(image)
            coords=(coords@a.T+shift).astype(np.float32)
            visible *= np.all((coords>=0)&(coords<=1),axis=1)
        image = torch.from_numpy(image.transpose(2,0,1).copy()).float()/255
        coords = torch.from_numpy(coords)
        visible = torch.from_numpy(visible)
        return image,coords,visible


def conv(a,b,stride=1):
    return nn.Sequential(nn.Conv2d(a,b,3,stride,1,bias=False),nn.BatchNorm2d(b),nn.ReLU(inplace=True))


class PoseNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.stem=nn.Sequential(conv(3,24,2),conv(24,32,2),conv(32,32))
        self.mid=nn.Sequential(conv(32,64,2),conv(64,64),conv(64,64))
        self.deep=nn.Sequential(conv(64,96,2),conv(96,96),conv(96,96))
        self.up1=conv(96+64,64)
        self.up2=conv(64+32,48)
        self.head=nn.Conv2d(48,N,1)
        self.visibility=nn.Linear(96,N)

    def forward(self,x):
        a=self.stem(x)
        b=self.mid(a)
        c=self.deep(b)
        d=self.up1(torch.cat([F.interpolate(c,scale_factor=2,mode="nearest"),b],dim=1))
        e=self.up2(torch.cat([F.interpolate(d,scale_factor=2,mode="nearest"),a],dim=1))
        return self.head(e),self.visibility(c.mean(dim=(2,3)))


def loss_for(heatmaps, vis_logits, coords, visible):
    gx=torch.arange(GRID,device=heatmaps.device).view(1,1,1,GRID)
    gy=torch.arange(GRID,device=heatmaps.device).view(1,1,GRID,1)
    target=torch.exp(-((gx-coords[:,:,0,None,None]*(GRID-1))**2+
                       (gy-coords[:,:,1,None,None]*(GRID-1))**2)/(2*1.35**2))
    target=target.flatten(2)/target.flatten(2).sum(-1,keepdim=True).clamp_min(1e-8)
    localization=-(target*heatmaps.flatten(2).log_softmax(-1)).sum(-1)
    loc=(localization*visible).sum()/visible.sum().clamp_min(1)
    return loc+0.35*F.binary_cross_entropy_with_logits(vis_logits,visible)


@torch.no_grad()
def evaluate(model,loader):
    model.eval()
    hits=np.zeros(N); totals=np.zeros(N)
    visible_pred=0;tp=0
    for images,coords,visible in loader:
        heat, vis = model(images)
        loc=heat.flatten(2).argmax(-1)
        pred=torch.stack((loc%GRID,loc//GRID),dim=-1)/(GRID-1)
        dist=(pred-coords).norm(dim=-1)
        hits+=((dist<=.15)*visible).sum(0).numpy()
        totals+=visible.sum(0).numpy()
        shown=(vis.sigmoid()>.75)
        visible_pred+=shown.sum().item()
        tp+=((dist<=.15)*visible*shown).sum().item()
    return {'pck_015':float(hits.sum()/max(1,totals.sum())),
            'visible_precision':float(tp/max(1,visible_pred)),
            'coverage':float(visible_pred/max(1,totals.sum())),
            'keypoint_pck':{name:round(float(h/max(1,t)),3) for name,h,t in zip(KEYPOINTS,hits,totals)}}


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--data",type=Path,required=True,help="Directory with dog-labels.json and dogs/")
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--epochs",type=int,default=30)
    parser.add_argument("--threads",type=int,default=6)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    torch.manual_seed(2026); random.seed(2026); np.random.seed(2026)
    torch.set_num_threads(args.threads)
    rows=json.loads((args.data/"dog-labels.json").read_text())
    train_groups=[]; final_groups=[]
    for item in rows:
        path=args.data/"dogs"/Path(item["image"]).name
        examples=[s for row in item["rows"] if (s:=crop_sample(path,row)) is not None]
        if examples:
            (train_groups if "/train/" in item["image"] else final_groups).append(examples)
    random.shuffle(train_groups)
    internal=train_groups[:max(1,len(train_groups)//5)]
    development=train_groups[max(1,len(train_groups)//5):]
    flat=lambda groups: [example for group in groups for example in group]
    print("image groups",len(development),len(internal),len(final_groups),flush=True)
    train=DataLoader(PoseSet(flat(development),True),batch_size=32,shuffle=True)
    valid=DataLoader(PoseSet(flat(internal)),batch_size=32)
    final=DataLoader(PoseSet(flat(final_groups)),batch_size=32)
    model=PoseNet()
    optimizer=torch.optim.AdamW(model.parameters(),lr=0.002,weight_decay=.0002)
    sched=torch.optim.lr_scheduler.CosineAnnealingLR(optimizer,args.epochs,eta_min=.0002)
    best=-1
    for epoch in range(args.epochs):
        model.train()
        losses=[]
        for images,coords,visible in train:
            optimizer.zero_grad(set_to_none=True)
            heat,vis=model(images)
            loss=loss_for(heat,vis,coords,visible)
            loss.backward()
            optimizer.step()
            losses.append(loss.item())
        sched.step()
        metric=evaluate(model,valid)
        print(f"epoch {epoch+1} loss {np.mean(losses):.3f} dev PCK {metric['pck_015']:.3f} dev precision {metric['visible_precision']:.3f}",flush=True)
        if metric["pck_015"]>best:
            best=metric["pck_015"];torch.save(model.state_dict(),args.out/"best.pt")
    model.load_state_dict(torch.load(args.out/"best.pt",weights_only=True))
    report={'development':evaluate(model,valid),'held_out_images':len(final_groups),'held_out':evaluate(model,final),
            'train_image_groups':len(development),'validation_image_groups':len(internal),
            'source':'AP-10K CC BY 4.0, dog category only; official validation held out; individual identities unknown'}
    print(json.dumps(report,indent=2),flush=True)
    (args.out/"report.json").write_text(json.dumps(report,indent=2)+"\n")
    # Weights are a local candidate only. No deploy on training/validation claim alone.


if __name__=="__main__":
    main()
