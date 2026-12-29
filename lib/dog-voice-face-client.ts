import { sampleMouth } from "./dog-voice-contour.ts";
import { needsSecondScale, combineFaceScales } from "./dog-voice-face-scale.ts";
import type { Box } from "./dog-voice-lab";
import type { Landmark } from "./dog-voice-anatomy-client";

export type FacePoint = { id: number; x: number; y: number; agreement: number };
export type FaceEstimate = { box: Box; points: FacePoint[]; attempted: 46; warmPatch?: boolean };
export const FACE_POINT_COUNT = 46;
const ROOT = "/models/dog-lab/face/";
const FLIP = [1,0,3,2,5,4,7,6,9,8,11,10,13,12,15,14,17,16,19,18,21,20,23,22,24,25,27,26,29,28,31,30,32,34,33,35,37,36,38,40,39,41,42,44,43,45];
// Species-specific group ranges from the original DogFLW topology, not a human face mesh.
export function faceRegion(id: number) {
  return id < 14 ? "ears" : id < 16 || (id >= 24 && id < 32) ? "nose" : id < 24 ? "eyes" : "mouth";
}
export const faceContours = [
  [8,6,4,2,0,12,10,8], [9,7,5,3,1,13,11,9],
  [18,20,16,22,18], [19,21,17,23,19],
];
/** Horizontal test-time augmentation checks stability, not correctness or visibility. */
export function stableFacePoints(raw: readonly number[], mirrored: readonly number[], box: Box): FacePoint[] {
  if(raw.length !== 92 || mirrored.length !== 92 || !raw.every(Number.isFinite) || !mirrored.every(Number.isFinite)) return [];
  return FLIP.flatMap((id, i) => {
    const x = raw[2*i], y = raw[2*i+1], mx = 1-mirrored[2*id], my = mirrored[2*id+1];
    const agreement = Math.hypot(x-mx,y-my);
    if ([x,y,mx,my].some(v=>v<0 || v>1) || agreement > 0.075) return [];
    return [{id:i,x:box.x+(x+mx)/2*box.w,y:box.y+(y+my)/2*box.h,agreement}];
  });
}
function clamp(v: number, min: number, max: number) { return Math.min(max,Math.max(min,v)); }
function contains(box: Box, p: {x:number;y:number}) {return p.x>=box.x && p.x<=box.x+box.w && p.y>=box.y && p.y<=box.y+box.h;}
export function faceAgreesWithBody(face: Box, points: readonly Landmark[], dogScore: number): boolean {
  const anchors = points.filter(p=>p.id<=2 && p.score>=0.55);
  if (dogScore<0.45 || !anchors.length) return false;
  if(dogScore<0.60 && anchors.length<2) return false;
  return anchors.every(p=>contains(face,p));
}
type Media = HTMLVideoElement | HTMLImageElement;
let loading: Promise<unknown> | undefined;
export async function createFaceAnalyzer() {
  const lite = await import("@litertjs/core");
  loading ??= lite.loadLiteRt(new URL(ROOT+"runtime/",location.origin).href,{threads:false}).catch(error=>{loading=undefined;throw error;});
  await loading;
  const opts = {accelerator:"wasm" as const};
  const localizer = await lite.loadAndCompile(ROOT+"localizer.tflite",opts);
  let landmarks: Awaited<ReturnType<typeof lite.loadAndCompile>> | undefined;
  try { landmarks = await lite.loadAndCompile(ROOT+"landmarks.tflite",opts); }
  catch(error) { localizer.delete(); throw error; }
  const model = landmarks;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d",{willReadFrequently:true})!;
  if (!ctx) {localizer.delete();model.delete();throw new Error("Face canvas unavailable");}
  async function infer(m: typeof model, dim: number, draw: ()=>void): Promise<number[]> {
    c.width=c.height=dim;
    draw();
    const pixels=ctx!.getImageData(0,0,dim,dim).data;
    const a=new Float32Array(dim*dim*3);
    for(let i=0;i<dim*dim;i++) for(let k=0;k<3;k++) a[i*3+k]=pixels[i*4+k]/255;
    const input=new lite.Tensor(a,[1,dim,dim,3]);
    let output: { delete(): void }[] | undefined;
    try {
      const tensors=await m.run(input);
      output=tensors;
      if(tensors.length!==1) return [];
      const result = tensors[0].toTypedArray();
      return result instanceof Float32Array ? Array.from(result) : [];
    } finally { input.delete(); if(Array.isArray(output)) output.forEach(t=>t.delete()); }
  }
  return {
    async analyze(media: Media, dog: Box, score: number, body: readonly Landmark[]): Promise<FaceEstimate|null> {
      const w=media instanceof HTMLVideoElement?media.videoWidth:media.naturalWidth;
      const h=media instanceof HTMLVideoElement?media.videoHeight:media.naturalHeight;
      if(!w||!h||score<0.45||!body.some(p=>p.id<=2&&p.score>=0.55)) return null;
      const x=clamp(dog.x*w,0,w), y=clamp(dog.y*h,0,h), dw=clamp(dog.w*w,0,w-x), dh=clamp(dog.h*h,0,h-y);
      if(Math.min(dw,dh)<64) return null;
      const side=Math.max(dw,dh), dx=(side-dw)/2, dy=(side-dh)/2, scale=224/side;
      const raw=await infer(localizer,224,()=>{ctx.fillStyle="black";ctx.fillRect(0,0,224,224);ctx.drawImage(media,x,y,dw,dh,dx*scale,dy*scale,dw*scale,dh*scale);});
      if(raw.length!==4||!raw.every(Number.isFinite))return null;
      const [rx1,rx2]=[raw[0],raw[2]].sort((a,b)=>a-b).map(v=>clamp(v,0,1)*side-dx);
      const [ry1,ry2]=[raw[1],raw[3]].sort((a,b)=>a-b).map(v=>clamp(v,0,1)*side-dy);
      const ex=(rx2-rx1)*0.1, ey=(ry2-ry1)*0.1;
      const left=x+clamp(rx1-ex,0,dw), top=y+clamp(ry1-ey,0,dh), right=x+clamp(rx2+ex,0,dw), bottom=y+clamp(ry2+ey,0,dh);
      if(Math.min(right-left,bottom-top)<64)return null;
      const box={x:left/w,y:top/h,w:(right-left)/w,h:(bottom-top)/h};
      if(!faceAgreesWithBody(box,body,score)) return null;
      async function predictPair(region: Box) {
        const predict = (flip: boolean) => infer(model, 384, () => {
          if (flip) {
            ctx!.translate(384, 0);
            ctx!.scale(-1, 1);
          }
          ctx!.drawImage(media, region.x * w, region.y * h, region.w * w, region.h * h, 0, 0, 384, 384);
        });
        return stableFacePoints(await predict(false), await predict(true), region);
      }
      let points = await predictPair(box);
      if (needsSecondScale(points)) {
        const zoom = {
          x: box.x + box.w * 0.05,
          y: box.y + box.h * 0.05,
          w: box.w * 0.9,
          h: box.h * 0.9,
        };
        if (Math.min(zoom.w * w, zoom.h * h) >= 64 && faceAgreesWithBody(zoom, body, score)) {
          try {
            points = combineFaceScales(points, await predictPair(zoom), box);
          } catch {
            // An optional refinement must not discard the primary estimate.
          }
        }
      }
      // Reject a largely inconsistent face instead of drawing a forced template.
      if(points.length<24 || !points.some(p=>faceRegion(p.id)==="eyes") || !points.some(p=>faceRegion(p.id)==="nose"))return null;
      return {box,points,attempted:46,warmPatch:sampleMouth(media,w,h,points,ctx)};
    },
    close(){localizer.delete();model.delete();}
  };
}

/** Report each region separately; missing contour candidates are not negative signals. */
export function summarizeFaces(samples: readonly { dog: { face?: FaceEstimate }; aspect?: number }[]) {
  const groups = [{id:"ears",label:"Ušnice",total:14},{id:"eyes",label:"Očné kontúry",total:8},{id:"nose",label:"Nos a nosový chrbát",total:10},{id:"mouth",label:"Papuľa a brada",total:14}] as const;
  const faces=samples.filter(s=>s.dog.face);
  // Projected contour measurements are only emitted when all named points
  // survived the mirror-consistency filter. These are not action-unit labels.
  const metrics = [
    {label:"Ľavé oko – výška/šírka obrysu",ids:[16,18,20,22],kind:"ratio"},
    {label:"Pravé oko – výška/šírka obrysu",ids:[17,19,21,23],kind:"ratio"},
    {label:"Ľavé ucho – výška obrysu k tvári",ids:[0,2,4,6,8,10,12],kind:"height"},
    {label:"Pravé ucho – výška obrysu k tvári",ids:[1,3,5,7,9,11,13],kind:"height"},
    {label:"Nos – šírka obrysu k tvári",ids:[24,25,26,27,28,29,30,31],kind:"width"},
    {label:"Papuľa a brada – výška obrysu k tvári",ids:[32,33,34,35,36,37,38,39,40,41,42,43,44,45],kind:"height"},
  ];
  const measures=metrics.flatMap(metric=>{
    const values=faces.flatMap(({dog,aspect})=>{
      if(!aspect||!Number.isFinite(aspect)||aspect<=0) return [];
      const face=dog.face!, map=new Map(face.points.map(p=>[p.id,p]));
      const points=metric.ids.flatMap(id=>map.get(id) ? [map.get(id)!] : []);
      if(points.length!==metric.ids.length)return [];
      const width=(Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x)))*aspect;
      const height=Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y));
      const divisor=metric.kind==="ratio"?width:metric.kind==="height"?face.box.h:face.box.w*aspect;
      const numerator=metric.kind==="width"?width:height;
      return divisor>0.005 && Number.isFinite(numerator) ? [Math.round(numerator/divisor*100)] : [];
    }).sort((a,b)=>a-b);
    if(!values.length)return [];
    return [{label:metric.label,count:values.length,min:values[0],max:values.at(-1)!,median:values[Math.floor(values.length/2)]}];
  });
  return { measures,
    samples:faces.length, total:samples.length,
    maxPoints:Math.max(0,...faces.map(s=>s.dog.face!.points.length)),
    groups:groups.map(g=>({label:g.label,total:g.total,
      max:Math.max(0,...faces.map(s=>s.dog.face!.points.filter(p=>faceRegion(p.id)===g.id).length)),
      samples:faces.filter(s=>s.dog.face!.points.some(p=>faceRegion(p.id)===g.id)).length})),
  };
}
