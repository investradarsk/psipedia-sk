import type {FacePoint} from "./dog-voice-face-client";

// A compact warm-colour patch inside the lower contour is a candidate only.
// Pink toys, gums and lighting can look similar. Do not infer licking or intent.
export function mouthPatch(data:Uint8ClampedArray, n:number){
  if(n<16 || data.length!==4*n*n)return false;
  let center=0,border=0,area=0;
  for(let i=0;i<n*n;i++){
    const [r,g,b]=[data[4*i],data[4*i+1],data[4*i+2]];
    const inside=Math.abs(i%n-n/2)<.29*n && Math.floor(i/n)>.38*n && Math.floor(i/n)<.94*n;
    if(inside)area++;
    if(r>75 && g>22 && b>=g*.85 && r-g>28 && r>b*1.17 && r>g*1.23){
      if(inside)center++;else border++;
    }
  }
  return center/area>.18 && border/(n*n-area)<.075;
}
export function sampleMouth(media:CanvasImageSource,w:number,h:number,points:FacePoint[],ctx:CanvasRenderingContext2D){
  const ps=points.filter(p=>p.id>=32 && p.id<46 && p.agreement<=.05);
  if(ps.length<12)return;
  const x=ps.map(p=>p.x*w), y=ps.map(p=>p.y*h);
  const left=Math.min(...x),top=Math.min(...y),width=Math.max(...x)-left,height=Math.max(...y)-top;
  if(width<32 || height<18 || left<0 || top<0 || left+width>w || top+height>h)return;
  try{
    ctx.canvas.width=ctx.canvas.height=32;
    ctx.drawImage(media,left,top,width,height,0,0,32,32);
    return mouthPatch(ctx.getImageData(0,0,32,32).data,32);
  }catch{return}
}
