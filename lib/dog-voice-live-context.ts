import type { BodyFrame } from "./dog-voice-body-client";
import type { VocalEvent } from "./dog-voice-lab";
import { sceneNames } from "./dog-voice-body.ts";

// Only observations already processed at caption time. Reject stale, crowded or
// discontinuous scenes. Object positions provide context, never a speaker ID.
export function liveContext(frames:readonly BodyFrame[],e:VocalEvent,mixed:boolean){
  if(mixed || e.vocal!=="bark" || e.score<.5)return;
  const [a,b]=frames.slice(-2);
  if(!a || !b || b.at<=a.at || b.at-a.at>1.55 || b.at>e.end || b.at<e.start-.3 ||
    b.cut || a.cut || a.dogs.length!==1 || b.dogs.length!==1)return;
  const [u,v]=[a.dogs[0],b.dogs[0]];
  if(Math.min(u.score,v.score)<.6)return;
  const x=Math.min(u.box.x+u.box.w,v.box.x+v.box.w)-Math.max(u.box.x,v.box.x);
  const y=Math.min(u.box.y+u.box.h,v.box.y+v.box.h)-Math.max(u.box.y,v.box.y);
  if(x<=0 || y<=0 || x*y<.4*Math.max(u.box.w*u.box.h,v.box.w*v.box.h))return;
  const candidates=(["sports ball","frisbee","bowl","person"] as const).filter(kind=>
    [a,b].every(f=>f.scene?.some(o=>{
      if(o.kind!==kind || o.score<.6)return false;
      const d=f.dogs[0].box;
      const dx=Math.max(0,o.box.x-d.x-d.w,d.x-o.box.x-o.box.w);
      const dy=Math.max(0,o.box.y-d.y-d.h,d.y-o.box.y-o.box.h);
      return Math.hypot(dx,dy)<.25*Math.max(d.w,d.h);
    })));
  const items=candidates.filter(k=>k!=="person");
  if(items.length>1)return;
  const kind=items[0]??candidates[0];
  if(!kind)return;
  const line={"sports ball":"Hav! Čo tá loptička?",frisbee:"Hav! A čo ten disk?",
    bowl:"Hav! Tu je miska!",person:"Hej! Som tu!"}[kind];
  return {line,object:sceneNames[kind]};
}
