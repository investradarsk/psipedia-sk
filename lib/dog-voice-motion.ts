// Port of train-dog-motion.py and train-dog-paired.py. PRS Group 28 skeletons
// and annotations (CC BY 4.0), https://huggingface.co/datasets/melodyyyyy123/PRS-Group28-data
import type { BodyFrame } from "./dog-voice-body-client";
type XY = [number, number];
export type Wrists = [XY, XY];
const missing: XY = [NaN, NaN];
const minus = (a: XY, b: XY): XY => [a[0]-b[0], a[1]-b[1]];
const norm = ([x,y]: XY) => Math.hypot(x,y);
const delta = (a: XY[], k=1) => a.slice(k).map((v,i)=>norm(minus(v,a[i])));

// The half-second grid is interleaved with extra face frames. Check every
// frame for ambiguity and cuts, but only pool regularly spaced measurements.
function collectSegments(frames: readonly BodyFrame[], offset: number, split:boolean) {
  const segments: BodyFrame[][] = [];
  let run: BodyFrame[] = [];
  function flush() {
    // Share one endpoint so short calls on a window boundary stay covered.
    let start = 0;
    while (split && run.length-start >= 9) {
      segments.push(run.slice(start,start+5));
      start += 4;
    }
    if (run.length-start >= 5) segments.push(run.slice(start,start+12));
    run = [];
  }
  for (const f of frames) {
    const d = f.dogs[0];
    if (f.cut || f.dogs.length !== 1 || !d?.trackId || (run.length && run[0].dogs[0].trackId !== d.trackId))
      flush();
    if (Math.abs((f.at-offset)*2-Math.round((f.at-offset)*2)) > .001) continue;
    const ids = new Set(d?.anatomy?.points.filter(p=>p.score>=.35 && Number.isFinite(p.x+p.y)).map(p=>p.id));
    if (f.dogs.length !== 1 || !d?.trackId || !(d.score >= .55) || !(d.box.w>0 && d.box.h>0) ||
        !(Number(f.imageAspect)>0) || ids.size < 6 || ![2,3,4].every(id=>ids.has(id))) {
      flush();
      continue;
    }
    const last = run.at(-1);
    if (last && (Math.abs(f.at-last.at-.5)>.001 || last.imageAspect!==f.imageAspect)) flush();
    run.push(f);
  }
  flush();
  return segments;
}

export function motionSegments(frames: readonly BodyFrame[], offset: number) {
  return collectSegments(frames,offset,true);
}

export function motionSegment(frames: readonly BodyFrame[], offset: number) {
  return collectSegments(frames,offset,false).sort((a,b)=>b.length-a.length)[0] ?? [];
}

export type MotionWindow = {
  start:number; end:number; track:number;
  activity:string|null; contact:string|null;
};
export type MotionReport = { windows:MotionWindow[]; failed:boolean };
export const motionNames:Record<string,string>={
  eating_drinking:"Jedenie alebo pitie",lying_sleeping:"Ležanie alebo spánok",
  playing_alone:"Samostatná hra",sitting:"Sed",standing:"Stoj",walking_run:"Chôdza alebo beh",
  hand_feeding:"Kŕmenie z ruky",no_interaction:"Bez sústavného kontaktu",
  petting:"Hladkanie",playing_together:"Spoločná hra",
};

export function motionVector(frames: BodyFrame[], wrists?: Wrists[]) {
  if (frames.length<5 || (wrists && wrists.length!==frames.length)) throw Error("Invalid motion segment");
  const rows=frames.map((f,i)=>{
    const dog=f.dogs[0], b=dog.box, aspect=f.imageAspect!;
    const scale=Math.max(b.w*aspect,b.h);
    const center: XY=[(b.x+b.w/2)*aspect,b.y+b.h/2];
    const relative=([x,y]:XY):XY=>[(x*aspect-center[0])/scale,(y-center[1])/scale];
    const p:XY[]=Array(17).fill(missing);
    for(const point of dog.anatomy!.points) if(point.score>=.35) p[point.id]=relative([point.x,point.y]);
    return {p,center,scale,ratio:b.w*aspect/b.h,h:wrists?.[i].map(relative)};
  });
  const out:number[]=[];
  function pool(values:number[], extended=false){
    const v=values.filter(Number.isFinite).sort((a,b)=>a-b);
    const mean=v.reduce((s,n)=>s+n,0)/v.length;
    for(const q of extended?[.1,.5,.9]:[.2,.5,.8]){
      const t=q*(v.length-1), a=Math.floor(t);
      out.push(v.length<3?0:v[a]+(v[Math.ceil(t)]-v[a])*(t-a));
    }
    if(extended) out.push(v.length<3?0:Math.sqrt(v.reduce((s,n)=>s+(n-mean)**2,0)/v.length));
  }
  function trajectory(v:XY[]){
    pool(v.map(p=>p[1]),true);
    pool(v.map(norm),true);
    // At 2 Hz the 0.2 and 0.6 second lags both use one sample.
    for(const k of [1,1]) pool(delta(v,k),true);
  }
  const speed=(k:number)=>delta(rows.map(r=>r.center),k).map((x,i)=>x/rows[i+k].scale);
  const pair=(a:number,b:number)=>rows.map(r=>minus(r.p[a],r.p[b]));
  pool(rows.map(r=>r.ratio));
  pool(speed(1));
  for(let j=0;j<17;j++){
    const v=rows.map(r=>r.p[j]);
    pool(v.map(p=>p[1]));
    pool(delta(v));
  }
  for(const [a,b] of [[2,3],[3,4],[7,13],[10,16],[3,7],[4,13],[2,7],[2,13]]){
    const v=pair(a,b);
    pool(v.map(p=>p[1]));
    pool(v.map(norm));
  }
  const distance=(i:number,j:number,w:number)=>norm(minus(rows[i].h![w],rows[i].p[j]));
  if(wrists) for(const j of [2,3,4]){
    const v=rows.map((_,i)=>Math.min(...[0,1].map(w=>distance(i,j,w)).filter(Number.isFinite)));
    pool(v);
    pool(v.slice(1).map((x,i)=>Math.abs(x-v[i])));
  }
  for(const k of [1,1,2]) pool(speed(k),true);
  for(const [a,b] of [[2,4],[2,3],[3,4],[7,13],[10,16],[7,10],[13,16]]) trajectory(pair(a,b));
  if(wrists){
    const cost=[0,1].map(w=>rows.reduce((s,_,i)=>s+Math.min(1,...[2,3,4].map(j=>distance(i,j,w)).filter(Number.isFinite)),0));
    const w=cost[0]<=cost[1]?0:1;
    for(const j of [2,3,4]){
      const v=rows.map(r=>minus(r.h![w],r.p[j]));
      trajectory(v);
      const d=v.map(norm).filter(Number.isFinite);
      for(const radius of [.12,.25,.45]) out.push(d.filter(x=>x<radius).length/(d.length||1));
    }
    for(const [a,b] of [[2,3],[2,4],[3,4]]) pool(rows.map((_,i)=>distance(i,a,w)-distance(i,b,w)),true);
  }
  return Float32Array.from(out);
}

type Forest = {labels:string[]; features:number; trees:{
  children_left:number[]; children_right:number[]; feature:number[]; threshold:number[]; value:number[][][];
}[]};
function isForest(data:unknown):data is Forest {
  if (!data || typeof data!=="object" || !("labels" in data) || !("features" in data) || !("trees" in data))
    return false;
  return Array.isArray(data.labels) && data.labels.every(label=>typeof label==="string") &&
    typeof data.features==="number" && Array.isArray(data.trees) && data.trees.length===250 &&
    data.trees.every(tree=>tree && Array.isArray(tree.children_left) && Array.isArray(tree.children_right) &&
      Array.isArray(tree.feature) && Array.isArray(tree.threshold) && Array.isArray(tree.value));
}
export function motionScores(model:unknown, x:Float32Array){
  if (!isForest(model)) throw Error("Invalid motion model");
  if(x.length!==model.features || !x.every(Number.isFinite)) throw Error("Invalid model input");
  const scores=model.labels.map(()=>0);
  for(const tree of model.trees){
    let i=0, remaining=tree.feature.length;
    while(tree.children_left[i]>=0){
      if(--remaining<=0) throw Error("Invalid tree");
      i=x[tree.feature[i]]<=tree.threshold[i]?tree.children_left[i]:tree.children_right[i];
    }
    tree.value[i][0].forEach((v,j)=>scores[j]+=v/model.trees.length);
  }
  if(!scores.every(Number.isFinite)||Math.abs(scores.reduce((a,b)=>a+b,0)-1)>1e-6) throw Error("Invalid votes");
  return model.labels.map((label,i)=>({label,score:scores[i]})).sort((a,b)=>b.score-a.score);
}
