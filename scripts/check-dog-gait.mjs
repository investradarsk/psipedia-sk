import {createInterface} from "node:readline";
import {readSignals} from "../lib/dog-voice-signals.ts";

// This bypasses computer vision. Joint visibility, identity and standing
// posture are supplied so this checks only the temporal rules.
const totals={still:[0,0],travel:[0,0]};
for await(const line of createInterface({input:process.stdin})){
  const [name,axis,points,ref]=JSON.parse(line);
  const frames=points[3].map((_,i)=>({at:i/10,imageAspect:1,dogs:[{
    trackId:1,score:1,box:{x:0,y:0,w:1,h:1},anatomy:{posture:"stand",
      points:Object.entries(points).map(([id,path])=>({id:Number(id),score:1,x:path[i][0],y:path[i][1]}))},
  }]}));
  const signals=readSignals(frames,[]).items;
  for(const [i,key] of ref){
    totals[key][1]++;
    if(signals.some(s=>s.kind==="pace" && s.start<=(i+3)/10 && s.end>=(i+3)/10))totals[key][0]++;
  }
  const counts={};
  for(const s of signals)counts[s.kind]=(counts[s.kind]??0)+1;
  console.log(name,axis,frames.length,JSON.stringify(counts));
}

console.log("Matched / eligible windows",totals);
