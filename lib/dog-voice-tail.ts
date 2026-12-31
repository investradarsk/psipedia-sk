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

// A short, contrasting shaft extending from the measured rump. No assumption
// about coat colour. This estimates the visible direction, never the tip.
export function tailAxis(data:Uint8ClampedArray,w:number,h:number,neck:Point,root:Point){
  const dx=(root.x-neck.x)*w,dy=(root.y-neck.y)*h,L=Math.hypot(dx,dy);
  if(data.length!==4*w*h || !(L>=55 && Math.abs(dx)>.82*L))return;
  const x=root.x*w,y=root.y*h;
  function gray(u:number,v:number){
    const i=Math.round(u),j=Math.round(v);
    if(i<0 || j<0 || i>=w || j>=h)return NaN;
    const k=4*(j*w+i);
    return (data[k]+2*data[k+1]+data[k+2])/4;
  }
  const scores:{angle:number;score:number}[]=[];
  for(let angle=-70;angle<=70;angle+=5){
    const theta=angle*Math.PI/180;
    const a=dx*Math.cos(theta)-dy*Math.sin(theta)*Math.sign(dx);
    const b=dy*Math.cos(theta)+dx*Math.sin(theta)*Math.sign(dx);
    const sample=(r:number,s:number)=>gray(x+r*a-s*b,y+r*b+s*a);
    let sum=0,sign=0,hits=0;
    for(const r of [.13,.17,.21,.25,.29,.33,.37,.41]){
      const mid=(sample(r,0)+sample(r,.013)+sample(r,-.013))/3;
      const left=mid-sample(r,.105),right=mid-sample(r,-.105);
      if(!(left*right>0 && Math.min(Math.abs(left),Math.abs(right))>28))continue;
      if(sign && Math.sign(left)!==sign)break;
      sign=Math.sign(left);
      hits++;
      sum+=Math.min(110,Math.abs(left),Math.abs(right));
    }
    if(hits>=6)scores.push({angle,score:sum});
  }
  scores.sort((a,b)=>b.score-a.score);
  const best=scores[0];
  if(!best || best.score<305 || scores.some(s=>Math.abs(s.angle-best.angle)>20 && s.score>best.score*.7))return;
  const near=scores.filter(s=>Math.abs(s.angle-best.angle)<=10);
  return near.reduce((sum,s)=>sum+s.angle*s.score,0)/near.reduce((sum,s)=>sum+s.score,0);
}

// An isolated line is often a leg or background edge. Require two reversals
// with hysteresis and a stable trunk before reporting any candidate.
export function oscillations(frames:readonly BodyFrame[]){
  const spans:{start:number;end:number;changes:number}[]=[];
  let start=-1,anchor=0,extreme=0,dir=0,changes=0;
  let length=0,tilt=0,initial:Point={x:0,y:0};
  function flush(end:number){
    if(start>=0 && changes>=2 && end-start>=6 && frames[end].at-frames[start].at>=.35)
      spans.push({start,end,changes});
    start=-1;
    changes=dir=0;
  }
  for(const [i,f] of frames.entries()){
    const dog=f.dogs[0],angle=f.tailAngle,r=f.imageAspect;
    const find=(id:number)=>dog?.anatomy?.points.find(p=>p.id===id && p.score>=.6);
    const a=find(3),b=find(4);
    if(!a || !b || !r || !dog.trackId || f.dogs.length!==1 || !(dog.score>=.6) ||
      angle===undefined || !Number.isFinite(angle)){flush(i-1);continue}
    const dx=(b.x-a.x)*r,dy=b.y-a.y,L=Math.hypot(dx,dy);
    if(!(L>.12 && Math.abs(dx)>.82*L)){flush(i-1);continue}
    const previous=frames[i-1];
    if(start>=0 && (f.cut || f.at<=previous.at || f.at-previous.at>.15 || r!==previous.imageAspect ||
       dog.trackId!==previous.dogs[0].trackId || Math.abs(angle-previous.tailAngle!)>32 ||
       Math.abs(L/length-1)>.12 || Math.abs(dy/dx-tilt)>.13 ||
       Math.hypot((b.x-initial.x)*r,b.y-initial.y)>.15*L))flush(i-1);
    if(start<0){
      start=i;anchor=extreme=angle;length=L;tilt=dy/dx;initial=b;
      continue;
    }
    if(!dir){
      if(Math.abs(angle-anchor)>=18){dir=Math.sign(angle-anchor);extreme=angle}
    }else if((angle-extreme)*dir>0)extreme=angle;
    else if(Math.abs(angle-extreme)>=18){
      changes++;dir=-dir;extreme=angle;
    }
  }
  flush(frames.length-1);
  return spans;
}
