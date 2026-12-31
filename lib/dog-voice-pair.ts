import type { BodyFrame, BodyDetection } from "./dog-voice-body-client";
import type { Signal } from "./dog-voice-signals";
import type { VocalEvent } from "./dog-voice-lab";
import {silentInvitation} from "./dog-voice-timeline.ts";

// Never infer a speaker, temperament or safety from a pair of boxes.
export function pairSignals(frames:readonly BodyFrame[],events:readonly VocalEvent[],offset:number,allEvents:readonly VocalEvent[]){
  const out:Signal[]=[];
  for(let i=4;i<frames.length;i++){
    const fs=frames.slice(i-4,i+1);
    const [a,b]=fs[0].dogs;
    const r=fs[0].imageAspect;
    if(!r || !a?.trackId || !b?.trackId || a.trackId===b.trackId || fs[0].at<offset ||
      fs[4].at-fs[0].at<.35 || fs.some((f,j)=>f.imageAspect!==r || f.cut || f.dogs.length!==2 ||
        !f.dogs.some(d=>d.trackId===a.trackId) || !f.dogs.some(d=>d.trackId===b.trackId) ||
        f.dogs.some(d=>!(d.score>=.6 && d.box.h>.08 && d.box.w>0)) ||
        (j>0 && (!(f.at>fs[j-1].at) || f.at-fs[j-1].at>.55))))continue;
    const paths=[a,b].map(d=>fs.map(f=>f.dogs.find(x=>x.trackId===d.trackId)!));
    const center=(d:BodyDetection)=>({x:(d.box.x+d.box.w/2)*r,y:d.box.y+d.box.h/2});
    const scale=(a.box.h+b.box.h)/2;
    const [p,q]=paths.map(path=>path.map(center));
    const dx=q[0].x-p[0].x,dy=q[0].y-p[0].y,len=Math.hypot(dx,dy);
    if(!(len>.55*scale && len<3*scale) || paths.some(path=>path.some(d=>Math.abs(d.box.h/path[0].box.h-1)>.16)) ||
       p.some((u,j)=>((q[j].x-u.x)*dx+(q[j].y-u.y)*dy)/len<.45*scale))continue;
    const shift=(path:typeof p,j:number,k:number)=>((path[k].x-path[j].x)*dx+(path[k].y-path[j].y)*dy)/len/scale;
    const gap=(j:number)=>Math.hypot(p[j].x-q[j].x,p[j].y-q[j].y)/scale;
    const start=fs[0].at-offset,end=fs[4].at-offset;
    if(out.some(x=>x.end>start))continue;
    const growl=events.some(e=>e.vocal==="growl" && e.score>=.55 && e.start<end+.25 && e.end>start-.25);
    const caution=allEvents.some(e=>e.vocal==="growl" && e.start<end+.25 && e.end>start-.25);
    const pause=[p,q].every(path=>Math.hypot(path[1].x-path[0].x,path[1].y-path[0].y)<.055*scale);
    const bow=paths.some(path=>silentInvitation([1,2].map(j=>({...fs[j],dogs:[path[j]]}))));
    const together=shift(p,2,4)>.12 && shift(q,2,4)<-.12 && gap(2)>gap(3) && gap(3)>gap(4);
    const apart=gap(4)-gap(2)>.28 && gap(4)>gap(3) && gap(3)>gap(2);
    const stopped=gap(0)-gap(2)>.25 && gap(0)>gap(1) && gap(1)>gap(2) &&
      [p,q].every(path=>[3,4].every(j=>Math.hypot(path[j].x-path[2].x,path[j].y-path[2].y)<.06*scale));
    if(growl && (apart || stopped)){
      out.push({kind:"social",start,end,track:0,title:"Možné napätie medzi psami",
        detail:(apart?"Rozostup psov sa zväčšil.":"Po priblížení sa oba psy v obraze zastavili.")+" V rovnakom úseku počuť možné vrčanie.",
        interpretation:"Vrčanie môže sprevádzať aj hru. Zdroj zvuku je neistý. Sleduj, či má každý pes možnosť odísť."});
    }else if(!caution && !growl && pause && bow && together && !fs.some(f=>f.scene?.some(o=>o.kind==="bowl" && o.score>=.55))){
      out.push({kind:"social",start,end,track:0,source:"bow",title:"Možná spoločná hra",
        detail:"Po krátkej prestávke vidno úklon a oba psy sa v obraze priblížili k sebe.",
        interpretation:"Môže ísť o výzvu na hru. Všímaj si, či sa obidva psy ďalej dobrovoľne zapájajú."});
    }else if(apart && [p,q].some(path=>Math.hypot(path[4].x-path[2].x,path[4].y-path[2].y)<.06*scale)){
      out.push({kind:"withdraw",start,end,track:0,title:"Jeden pes sa vzďaľuje",
        detail:"Vzdialenosť v obraze rastie, druhý pes zostáva približne na mieste.",
        interpretation:"Samotné vzdialenie nepotvrdzuje strach ani konflikt."});
    }
  }
  return out;
}
