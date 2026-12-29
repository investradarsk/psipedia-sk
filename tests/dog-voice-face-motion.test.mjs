import test from "node:test";
import assert from "node:assert/strict";
import { facialSampleTimes, facialMuzzleRegion, faceMotionGeometry, faceMotionAtSound, faceMotionEvidence } from "../lib/dog-voice-face-motion.ts";
const make=(depth=.1,turn=0,track=1)=>{
 const ps=[];
 function contour(ids,x,y,w,h){ids.forEach((id,i)=>{const a=2*Math.PI*i/ids.length;ps.push({id,x:x+Math.cos(a)*w,y:y+Math.sin(a)*h,agreement:.01})})}
 contour([16,18,20,22],.4,.35,.035,.02);contour([17,19,21,23],.6,.35,.035,.02);
 contour([24,25,26,27,28,29,30,31],.5+turn,.46,.045,.02);
 contour(Array.from({length:14},(_,i)=>32+i),.5,.51+depth/2,.095,depth/2);
 return {trackId:track,score:.9,box:{x:.1,y:.1,w:.8,h:.8},face:{box:{x:.1,y:.1,w:.8,h:.8},points:ps,attempted:46}};
};
const frame=(at,dog,cut=false)=>({at,cut,imageAspect:1,dogs:[dog]});
test("dense real sample grid retains body samples and covers brief acoustic anchors within budget",()=>{
 const samples=facialSampleTimes(4,[1.15,3.8]);
 for(let i=0;i<8;i++)assert.ok(samples.includes(i/2));
 assert.ok(samples.includes(1.15));assert.ok(samples.some(t=>t>=1&&t<1.15));assert.ok(samples.some(t=>t>1.15&&t<1.4));
 assert.ok(facialSampleTimes(30,Array.from({length:100},(_,i)=>i*.29)).length<=84);
 assert.equal(facialSampleTimes(1,[]).length,2);
});
test("facial muzzle region follows real lower contour, refuses sparse points",()=>{
 const d=make(.15);const region=facialMuzzleRegion(d.face);
 assert.ok(region.y>.4 && region.y+region.h>.61);
 assert.equal(facialMuzzleRegion({...d.face,points:d.face.points.slice(0,8)}),null);
});
test("eye-relative geometry removes common translation, roll and zoom",()=>{
 const d=make(.1);const orig=faceMotionGeometry(d,1);
 const theta=.25, k=.8;
 const moved={...d,face:{...d.face,points:d.face.points.map(p=>({...p,x:.2+k*(p.x*Math.cos(theta)-p.y*Math.sin(theta)),y:.04+k*(p.x*Math.sin(theta)+p.y*Math.cos(theta))}))}};
 const next=faceMotionGeometry(moved,1);
 assert.ok(orig&&next);assert.ok(Math.abs(orig.lowerSpan-next.lowerSpan)<1e-8);
 assert.ok(Math.abs(orig.lowerOffset-next.lowerOffset)<1e-8);
});
test("contour change coincident with sound is reported but not called speaker certainty",()=>{
 const fs=[frame(.85,make(.06)),frame(1,make(.09)),frame(1.125,make(.18)),frame(1.25,make(.08))];
 const result=faceMotionAtSound(fs,1,1.22);
 assert.equal(result.ambiguous,false);assert.equal(result.tracks[0].observed,true);
 assert.match(faceMotionEvidence(result),/Časová zhoda nie je potvrdenie/);
 assert.match(faceMotionEvidence(result,true),/Súbežné zvuky/);
});
test("rigid head turn, gap, scene cut, missing points, or competing track never establish a correlation",()=>{
 const turn=[frame(.9,make(.06)),frame(1.03,make(.18,.1)),frame(1.16,make(.06))];
 assert.equal(faceMotionAtSound(turn,1,1.2),null);
 assert.equal(faceMotionAtSound([frame(.85,make()),frame(1.5,make(.2))],1,1.4),null);
 assert.equal(faceMotionAtSound([frame(.9,make()),frame(1.1,make(.2),true)],1,1.2),null);
 assert.equal(faceMotionAtSound([frame(.9,make()),frame(1.1,make(.2,0,2))],1,1.2),null);
 const fs=[frame(.85,make(.06)),frame(1,make(.09)),frame(1.125,make(.18)),frame(1.25,make(.08)),{at:1.28,imageAspect:1,dogs:[make(.1),make(.1,0,2)]}];
 assert.equal(faceMotionAtSound(fs,1,1.22).ambiguous,true);
 assert.match(faceMotionEvidence(faceMotionAtSound(fs,1,1.22)),/nie je jednoznačné/);
});
test("two disjoint tracks are measured independently but never promoted to speaker identification",()=>{
 const fs=[.85,1,1.125,1.25].map((at,i)=>({at,imageAspect:1,dogs:[make([.06,.09,.18,.08][i]),make(.1,0,2)]}));
 const result=faceMotionAtSound(fs,1,1.22);
 assert.equal(result.ambiguous,true);
 assert.equal(result.tracks.length,2);
 assert.equal(result.tracks[0].observed,true);
 assert.equal(result.tracks[1].observed,false);
 assert.match(faceMotionEvidence(result),/stopa 1.*nie je jednoznačné/);
});
test("caption includes concurrent contour observation only with unambiguous supported motion",async()=>{
 const {automaticMoment,buildAutomaticSubtitleFile}=await import("../lib/dog-voice-automatic.ts");
 const e={start:1,end:1.22,vocal:"bark",score:.8};
 const fs=[frame(.85,make(.06)),frame(1,make(.09)),frame(1.125,make(.18)),frame(1.25,make(.08))];
 const result=automaticMoment(e,{events:[e],frames:fs,offset:0});
 assert.match(result.body,/Zmena obrysu papule pri zvuku/);
 assert.match(buildAutomaticSubtitleFile([e],[result],fs,0,2),/Zmena obrysu papule pri zvuku/);
 assert.doesNotMatch(automaticMoment(e,{events:[e],frames:fs,offset:0,interference:["ľudský hlas"]}).body,/Zmena obrysu papule pri zvuku/);
});

test("eye and ear changes use normalized references and require repeated views",()=>{
  const frames=[0,.12,.24].map((at,i)=>{
    const dog=make();
    dog.face.warmPatch=true;
    for(let id=0;id<14;id++)dog.face.points.push({id,x:.25+id*.03,y:.2+i*.01,agreement:.01});
    return frame(at,dog);
  });
  const result=faceMotionAtSound(frames,.01,.23);
  assert.equal(result.tracks[0].ears,5);
  assert.equal(result.tracks[0].eyes,0);
  assert.equal(result.tracks[0].warm,true);
  frames[1].dogs[0].face.warmPatch=false;
  assert.equal(faceMotionAtSound(frames,.01,.23).tracks[0].warm,false);
});

import {readSignals,focusTimes} from "../lib/dog-voice-signals.ts";
import {catalogue,searchCatalogue,sources} from "../lib/dog-voice-ethogram.ts";
test("AV7 requires bilateral closing and recovery in a comparable, uninterrupted sequence",()=>{
 const closed=(one=false)=>{
   const d=make();
   for(const p of d.face.points)if(p.id<24 && (!one || p.id%2===0))p.y=.35+(p.y-.35)*.2;
   return d;
 };
 const a=frame(5,make()),b=frame(5.04,closed()),c=frame(5.08,make());
 const read=(...samples)=>readSignals(samples,[],5).items.filter(x=>x.kind==="blink");
 assert.equal(read(a,b,c)[0].start,0);
 const hidden=closed();hidden.face.points.shift();
 for(const fs of [[a,b],[a,frame(5.04,closed(true)),c],[a,b,{...c,cut:true}],
    [a,frame(5.04,hidden),c],[a,b,frame(5.08,make(.1,.12))],
    [a,b,frame(5.08,make(.1,0,2))],[a,b,{...c,at:5.25}],[a,{...b,dogs:[closed(),make()]},c]])
   assert.equal(read(...fs).length,0);
});
test("AV7 measures the ear and lower contour only with sustained change",()=>{
 const dog=(y,depth)=>{
   const d=make(depth);
   for(let id=0;id<14;id++)d.face.points.push({id,x:.3,y,agreement:.01});
   return d;
 };
 const a=frame(0,dog(.2,.15)),b=frame(.1,dog(.24,.08)),c=frame(.2,dog(.24,.08));
 assert.deepEqual(readSignals([a,b,c],[]).items.map(x=>x.kind),["ears","jaw"]);
 assert.deepEqual(readSignals([a,b,{...a,at:.2}],[]).items,[]);
});
test("AV7 pause needs movement relative to body then stillness with reliable limbs",()=>{
 const sample=(t,step=0,pan=0)=>frame(t,{trackId:1,score:.9,anatomy:{posture:"stand",
  points:[[2,.2,.3],[3,.3,.4],[4,.6,.4],[7,.3+step,.7],[13,.6,.7]].map(([id,x,y])=>({id,x:x+pan,y,score:.9}))}});
 const fs=[sample(4,.09),sample(4.5),sample(5),sample(5.5),sample(6)];
 const read=(xs,events=[])=>readSignals(xs,events,4).items.filter(x=>x.kind==="pause");
 assert.equal(read(fs)[0].start,.5);
 assert.equal(read(fs)[0].end,2);
 assert.match(read(fs,[{vocal:"growl",start:1,end:1.9,score:.7}])[0].interpretation,/vrčanie/);
 assert.equal(read(fs.slice(1)).length,0);
 assert.equal(read([sample(4,0,.1),...fs.slice(1)]).length,0);
 assert.equal(read(fs.map((f,i)=>({...f,cut:i===2}))).length,0);
 fs[2].dogs[0].anatomy.points.pop();
 assert.equal(read(fs).length,0);
});
test("AV7 focused sampling is bounded at clip edges and keeps the central 40 ms grid",()=>{
 for(const t of [0,.03,3.456,6]){
  const ts=focusTimes(6,t);
  assert.ok(ts.length<=41 && ts.length>15);
  assert.ok(ts.every((v,i)=>v>=0 && v<6 && (!i||v-ts[i-1]>.029)));
 }
 assert.ok(focusTimes(6,3.456).includes(3.496));
 assert.ok(facialSampleTimes(4,[1.15]).includes(1.19));
});
test("AV7 catalogue is searchable by plain Slovak and links each observation group",()=>{
 const all=catalogue.flatMap(g=>g.items);
 assert.equal(new Set(all).size,200);
 assert.equal(catalogue.filter(g=>g.area==="Zvuk").flatMap(g=>g.items).length,50);
 for(const g of catalogue)assert.match(sources[g.source][1],/^https:/);
 assert.ok(searchCatalogue("Zmurknutie").some(g=>g.id==="blink"));
 assert.ok(searchCatalogue("stuhnutie").some(g=>g.id==="pause"));
});
test("AV7 fractional millisecond origins cannot create duplicate decoder requests",()=>{
 for(let i=0;i<10000;i++){
  const ts=focusTimes(5,i/2000);
  assert.ok(ts.every((v,j)=>!j||v-ts[j-1]>.029));
 }
});
test("AV7 posture, head, tail root and bow require a change across consecutive samples",()=>{
 const sample=(at,posture,neck,nose,tail)=>frame(at,{box:{x:.2,y:.1,w:.7,h:.8},trackId:1,score:.9,anatomy:{posture,
   points:[[0,.6],[2,nose],[3,neck],[4,tail],[5,neck],[6,.8],[7,.9],[11,.3],[14,.3],[13,.9]]
    .map(([id,y])=>({id,y,x:.5,score:.9}))}});
 const kinds=fs=>readSignals(fs,[]).items.map(x=>x.kind);
 assert.deepEqual(kinds([sample(0,"stand",.4,.33,.2),sample(.5,"sit",.4,.4,.23),sample(1,"sit",.4,.5,.26)]),["head","stance","tail"]);
 const bow=t=>sample(t,null,.65,.7,.3);
 assert.deepEqual(kinds([sample(0,"sit",.4,.33,.2),bow(.5),bow(1)]),["bow"]);
 assert.deepEqual(kinds([bow(0),bow(.5),bow(1)]),[]);
});
