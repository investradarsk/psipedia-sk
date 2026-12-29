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
