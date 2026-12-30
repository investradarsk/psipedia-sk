import type { BodyFrame } from "./dog-voice-body-client";
type Point={x:number;y:number};
type Patch={pattern:number[];point:Point};

// Track a user-selected image feature, never infer a tail from the dog's box.
// Match the original patch to limit drift and reject repeated textures.
export function followFeature(data:Uint8ClampedArray,w:number,h:number,point:Point,original?:number[]):Patch|undefined{
  const x=Math.round(point.x*w),y=Math.round(point.y*h);
  if(data.length!==4*w*h || !(x>=5 && y>=5 && x<w-5 && y<h-5))return;
  const patch=(u:number,v:number)=>{
    const values:number[]=[];
    for(let j=v-5;j<=v+5;j++)for(let i=u-5;i<=u+5;i++){
      const k=(j*w+i)*4;
      values.push((data[k]+2*data[k+1]+data[k+2])/4);
    }
    const avg=values.reduce((a,b)=>a+b,0)/121;
    return values.map(value=>value-avg);
  };
  if(!original){
    const pattern=patch(x,y);
    if(Math.hypot(...pattern)/11<18)return;
    return {pattern,point};
  }
  const scores:{i:number;j:number;error:number}[]=[];
  for(let j=Math.max(5,y-12);j<=Math.min(h-6,y+12);j++)
    for(let i=Math.max(5,x-12);i<=Math.min(w-6,x+12);i++){
      const error=patch(i,j).reduce((sum,n,k)=>sum+Math.abs(n-original[k]),0)/121;
      scores.push({i,j,error});
    }
  scores.sort((a,b)=>a.error-b.error);
  const best=scores[0];
  if(best.error>22 || Math.max(Math.abs(best.i-x),Math.abs(best.j-y))>=12 ||
    scores.some(p=>p.error<best.error+4 && Math.hypot(p.i-best.i,p.j-best.j)>3))return;
  return {pattern:original,point:{x:best.i/w,y:best.j/h}};
}

export function tipMotion(frames:readonly BodyFrame[]){
  const start=frames.findIndex(f=>f.tipSeed);
  if(start<0)return;
  const id=frames[start].dogs[0]?.trackId;
  const values:number[]=[];
  let length=0,axis=0;
  for(let i=start;i<frames.length;i++){
    const f=frames[i],d=f.dogs[0],r=f.imageAspect,t=f.tip;
    if(!id || !r || !t || f.dogs.length!==1 || d.trackId!==id || !(d.score>=.55) ||
       (i>start && (f.cut || f.at<=frames[i-1].at || f.at-frames[i-1].at>.15 || r!==frames[start].imageAspect)))break;
    const find=(k:number)=>d.anatomy?.points.find(p=>p.id===k && p.score>=.6);
    const a=find(3),b=find(4);
    if(!a || !b)break;
    const dx=(b.x-a.x)*r,dy=b.y-a.y,L=Math.hypot(dx,dy);
    if(!(L>.1 && Math.abs(dx)>.7*L))break;
    if(i===start){length=L;axis=dy/L}
    if(Math.abs(L/length-1)>.12 || Math.abs(dy/L-axis)>.12)break;
    const x=(t.x-b.x)*r,y=t.y-b.y;
    if(!(x*dx>0 && Math.hypot(x,y)<1.2*L && Math.hypot(x,y)>.12*L))break;
    const value=(x*dy-y*dx)*Math.sign(dx)/(L*L);
    if(values.length && Math.abs(value-values.at(-1)!)>.24)break;
    values.push(value);
  }
  if(values.length<5)return;
  const end=start+values.length-1,seconds=frames[end].at-frames[start].at;
  let anchor=values[0],direction=0,changes=0,path=0;
  for(const y of values){
    const delta=y-anchor;
    if(Math.abs(delta)<.055)continue;
    if(direction && Math.sign(delta)!==direction)changes++;
    direction=Math.sign(delta);
    path+=Math.abs(delta);
    anchor=y;
  }
  if(path<.14 || seconds<.15)return;
  return {start:frames[start].at,end:frames[end].at,changes,speed:path/seconds,direction,points:values.length};
}
