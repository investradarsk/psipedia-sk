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

import {followFeature,tipMotion} from "../lib/dog-voice-tail.ts";
import {matchBody,readExamples} from "../lib/dog-voice-personal.ts";
import {recall} from "../lib/dog-voice-memory.ts";
import {situation} from "../lib/dog-voice-context.ts";
const stance=(i,shift=0)=>frame(i*.08,{trackId:1,score:.9,box:{x:.1,y:.1,w:.7,h:.7},anatomy:{posture:"stand",
  points:[[2,.12+shift,.3],[3,.25+shift,.4],[4,.65+shift,.4],[7,.2,.8],[10,.27,.8],[13,.6,.8],[16,.7,.8]]
    .map(([id,x,y])=>({id,x,y,score:.9}))}});
test("AV10 head motion survives hidden paws without inventing a stop",()=>{
 const fs=[0,1,2].map(i=>{const f=stance(i),a=f.dogs[0].anatomy;a.points=a.points.slice(0,3);a.points[0].y+=i*.05;return f});
 assert.deepEqual(readSignals(fs,[]).items.map(x=>x.kind),["head"]);
});
test("AV10 each paw requires two stable anchors, no cut and a standing dog",()=>{
 for(const id of [7,10,13,16]){
   const fs=[0,1,2].map(i=>{const f=stance(i);f.dogs[0].anatomy.points.find(p=>p.id===id).y-=i*.04;return f});
   const kinds=()=>readSignals(fs,[]).items.map(x=>x.kind);
   assert.deepEqual(kinds(),[id<11?"front":"hind"]);
   fs[1].cut=true;assert.deepEqual(kinds(),[]);
   fs[1].cut=false;fs[1].dogs[0].anatomy.posture=null;assert.deepEqual(kinds(),[]);
 }
});
test("AV10 projected trunk shift rejects a common camera pan",()=>{
 const fs=[0,1,2].map(i=>stance(i,.03*i));
 const sees=()=>readSignals(fs,[]).items.some(x=>x.kind==="balance");
 assert.ok(sees());
 fs.forEach((f,i)=>f.dogs[0].anatomy.points.filter(p=>p.id>=7).forEach(p=>p.x+=i*.03));
 assert.ok(!sees());
});
test("AV10 unilateral eye change is distinct from a blink",()=>{
 const fs=[0,1,2].map(i=>frame(i*.04,make()));
 fs[1].dogs[0].face.points.filter(p=>[16,18,20,22].includes(p.id)).forEach(p=>p.y=.35);
 assert.deepEqual(readSignals(fs,[]).items.map(x=>x.kind),["eyes"]);
});
test("AV10 requires appearance, mouth expansion and disappearance of mouth colour",()=>{
 const fs=[false,true,true,false].map((x,i)=>{const d=make(x?.15:.1);d.face.warmPatch=x;return frame(i*.08,d)});
 assert.ok(readSignals(fs,[]).items.some(x=>x.kind==="tongue"));
 delete fs[3].dogs[0].face.warmPatch;
 assert.ok(!readSignals(fs,[]).items.some(x=>x.kind==="tongue"));
});
test("AV10 selected tip follows unique texture and rejects ambiguity and low contrast",()=>{
 const image=(...centers)=>{
   const data=new Uint8ClampedArray(40*40*4);
   for(const x of centers)for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++)data.fill(255,((20+j)*40+x+i)*4,((20+j)*40+x+i)*4+4);
   return data;
 };
 const p={x:.5,y:.5};
 const seed=followFeature(image(20),40,40,p);
 assert.equal(followFeature(image(),40,40,p),undefined);
 assert.equal(followFeature(image(24),40,40,p,seed.pattern).point.x,.6);
 assert.equal(followFeature(image(14,26),40,40,p,seed.pattern),undefined);
});
test("AV10 tip trajectory is relative to body and stops at identity breaks",()=>{
 const fs=[0,1,2,1,0].map((v,i)=>({...stance(i),tipSeed:i===0,tip:{x:.85,y:.4-v*.04}}));
 assert.equal(tipMotion(fs).changes,1);
 fs[2].dogs[0].trackId=2;assert.equal(tipMotion(fs),undefined);
 fs[2].dogs[0].trackId=1;fs[3].cut=true;assert.equal(tipMotion(fs),undefined);
});
test("AV10 body profile leaves current clip out and separates dogs",()=>{
 const all=readExamples(JSON.stringify(["a","b","c","d"].map(clip=>({dog:"Neo",clip,kind:"bark",vector:[1,2,3,4,5],label:0,body:["bow"]}))));
 assert.equal(matchBody(all,"Neo","d","bark",["bow"]).n,3);
 assert.equal(matchBody(all,"Darcy","d","bark",["bow"]),undefined);
 assert.equal(matchBody(all.slice(1),"Neo","d","bark",["bow"]),undefined);
});
test("AV10 minute history needs a continuous track and respects cuts",()=>{
 const events=[1,43].map(start=>({start,end:start+.25,vocal:"bark",score:.9}));
 const fs=Array.from({length:89},(_,i)=>({...stance(0),at:i*.5}));
 const read=()=>recall(events,[{mix:[]},{mix:[]}],fs,0,1);
 assert.equal(read().minute,1);assert.deepEqual(read().counts,[0,0,0]);
 fs[30].cut=true;assert.equal(read().minute,0);
});
test("AV10 growl with repeated object proximity requires movement for a caption",()=>{
 const e={vocal:"growl",start:0,end:.2,score:.8};
 const fs=[0,1,2].map(i=>({...stance(i),scene:[{kind:"bowl",score:.9,box:{x:.1,y:.28,w:.1,h:.1}}]}));
 const read=(ss)=>situation(e,[e],fs,ss,0,false);
 assert.equal(read([]).priority,0);
 assert.equal(read([{kind:"balance",start:0,end:.16,track:1,title:"Posun"}]).priority,3);
});
test("AV10 missing muzzle blocks jaw and speaker evidence but preserves eye and ear motion",()=>{
 const fs=[0,1,2].map(i=>{
   const d=make();
   d.face.points=d.face.points.filter(p=>p.id<32);
   if(i===1)for(const p of d.face.points)if(p.id<24)p.y=.35;
   for(let id=0;id<14;id+=2)d.face.points.push({id,x:.28,y:i?.25:.2,agreement:.01});
   return frame(i*.04,d);
 });
 const items=readSignals(fs,[]).items;
 assert.deepEqual(items.map(x=>x.kind).sort(),["blink","ears"]);
 assert.match(items.find(x=>x.kind==="ears").detail,/vľavo.*nižšie/);
 assert.equal(faceMotionAtSound(fs,0,.08),null);
});
test("AV10 approach avoids a moving person and crowded scenes",()=>{
 const fs=[0,1,2].map(i=>({...stance(i),scene:[{kind:"person",score:.9,box:{x:.65,w:.2,y:.1,h:.7}}]}));
 fs.forEach((f,i)=>f.dogs[0].box.x+=i*.1);
 assert.ok(readSignals(fs,[]).items.some(s=>s.kind==="approach"));
 fs[1].scene[0].box.x=.5;
 assert.ok(!readSignals(fs,[]).items.some(s=>s.kind==="approach"));
 fs[1].scene.push(fs[0].scene[0]);
 assert.ok(!readSignals(fs,[]).items.some(s=>s.kind==="approach"));
});

function steps(){
 return [-.09,-.05,-.01,.04,.08,.04,0,-.04,-.09].map((delta,i)=>{
   const f=stance(i);
   for(const p of f.dogs[0].anatomy.points){
     if([7,16].includes(p.id))p.x+=delta;
     if([10,13].includes(p.id))p.x-=delta;
   }
   f.at=i/10;
   return f;
 });
}
const gait=fs=>readSignals(fs,[]).items.filter(x=>x.kind==="pace");
test("AV11 merges overlapping side-view steps, including one hidden paw",()=>{
 const fs=steps();
 assert.deepEqual(gait(fs).map(x=>[x.start,x.end]),[[0,.8]]);
 for(const f of fs)f.dogs[0].anatomy.points=f.dogs[0].anatomy.points.filter(p=>p.id!==7);
 assert.equal(gait(fs).length,1);
 for(const f of fs)f.dogs[0].anatomy.points=f.dogs[0].anatomy.points.filter(p=>p.id!==10);
 assert.equal(gait(fs).length,0);
});
test("AV11 avoids connecting short bursts across cuts, gaps and other dogs",()=>{
 for(const change of [f=>f.cut=true,f=>f.dogs.push(f.dogs[0]),f=>f.dogs[0].trackId=2,
   f=>f.dogs[0].anatomy.posture="sit",f=>f.at+=.07]){
   const fs=steps();change(fs[4]);assert.equal(gait(fs).length,0);
 }
 assert.equal(gait(steps().map((f,i)=>({...f,at:i*.5}))).length,0);
});
test("AV11 a common pan and zoom or a single lifted paw cannot trigger alternating steps",()=>{
 const fs=steps().map((_,i)=>stance(i));
 fs.forEach((f,i)=>f.dogs[0].anatomy.points.forEach(p=>{
   p.x=p.x*(1+i*.012)+i*.01;p.y*=1+i*.012;
   if(p.id===7)p.y-=.03*i;
 }));
 assert.equal(gait(fs).length,0);
});
test("AV11 dense silent burst is bounded and retains coarse targets",()=>{
 for(const duration of [1.5,2.1,7,30,60]){
   const ts=facialSampleTimes(duration,[]);
   assert.equal(ts.length,Math.ceil(duration*2)+8);
   assert.ok(ts.every((t,i)=>t>=0 && t<duration && (!i || t-ts[i-1]>.09)));
   assert.ok(ts.some((t,i)=>ts[i+6]-t<.61));
 }
});
test("AV11 head motion overlapping steps cannot suggest a response to a sound",()=>{
 const e={vocal:"bark",score:.8,start:.1,end:.3};
 const fs=steps();
 const signals=[{kind:"ears",title:"Uši",track:1,start:.1,end:.2},{kind:"head",title:"Hlava",track:1,start:.4,end:.6}];
 assert.equal(situation(e,[e],fs,signals,0,false).priority,1);
 assert.equal(situation(e,[e],fs,signals.concat(gait(fs)),0,false).priority,0);
});

import {tailAxis} from "../lib/dog-voice-tail.ts";
function tailImage(degrees,mirror=false){
 const w=240,h=180,buf=new Uint8ClampedArray(4*w*h).fill(230);
 const root={x:.5,y:.5},neck={x:mirror?.875:.125,y:.5};
 const angle=degrees*Math.PI/180;
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const x=(i-120)*(mirror?-1:1),y=j-90;
   if(x>=0 && x<60 && Math.abs(y*Math.cos(angle)-x*Math.sin(angle))<4)
     buf.fill(35,4*(j*w+i),4*(j*w+i)+4);
 }
 return tailAxis(buf,w,h,neck,root);
}
const tailSeq=angles=>angles.map((a,i)=>({...stance(i),tailAngle:tailImage(a)}));
test("AV12 tail direction handles mirrored contrast and requires repeated reversals",()=>{
 for(const a of [-35,0,30])for(const flip of [true,false])assert.ok(Math.abs(tailImage(a,flip)-a)<5);
 const fs=tailSeq([0,15,30,15,0,-15,0,15]);
 const read=()=>readSignals(fs,[]).items.filter(x=>x.kind==="wag");
 assert.equal(read().length,1);
 fs[3].cut=true;assert.equal(read().length,0);
 fs[3].cut=false;fs[4].tailAngle=undefined;assert.equal(read().length,0);
 fs[4].tailAngle=0;fs[4].dogs[0].trackId=2;assert.equal(read().length,0);
});
test("AV12 ignores weak outlines, static edges, brief excursions and unstable trunks",()=>{
 assert.equal(tailAxis(new Uint8ClampedArray(160000),200,200,{x:.1,y:.3},{x:.5,y:.3}),undefined);
 const fs=tailSeq([0,15,30,15,0,-15,0,15]);
 fs[3].dogs[0].anatomy.points.find(p=>p.id===4).y+=.18;
 for(const frames of [fs,tailSeq(Array(10).fill(15)),tailSeq([0,5,10,15,10,5,0,5])])
   assert.ok(!readSignals(frames,[]).items.some(x=>x.kind==="wag"));
});
test("AV12 sustained muzzle expansion, width change and eyelid narrowing are separate",()=>{
 const read=fs=>readSignals(fs,[]).items.map(x=>x.kind);
 const opened=[.06,.14,.14].map((x,i)=>frame(i*.1,make(x)));
 assert.deepEqual(read(opened),["jaw"]);
 const wide=[0,1,2].map(i=>frame(i*.1,make()));
 for(const f of wide.slice(1))for(const p of f.dogs[0].face.points)if(p.id>=32)p.x=.5+(p.x-.5)*1.3;
 assert.deepEqual(read(wide),["lips"]);
 wide[1].dogs[0].face.points.pop();assert.deepEqual(read(wide),[]);
 const eyes=Array.from({length:8},(_,i)=>frame(i*.1,make()));
 for(const f of eyes.slice(1))for(const p of f.dogs[0].face.points)if(p.id<24)p.y=.35+(p.y-.35)*.45;
 assert.deepEqual(read(eyes),["lids"]);
 eyes[4].cut=true;assert.deepEqual(read(eyes),[]);
});
function pair(xs,ys,bow=true){
 return xs.map((x,i)=>{
   const dogs=[x,ys[i]].map((cx,j)=>{
     const lowered=bow && j===0 && (i===1 || i===2);
     return {trackId:j+1,score:.95,box:{x:cx-.1,y:.2,w:.2,h:.4},
       anatomy:{posture:"stand",points:[[0,.32],[2,.36],[3,lowered?.48:.31],[4,.3],[5,lowered?.48:.32],[6,.55],[7,.59],[11,.34],[13,.59]]
         .map(([id,y])=>({id,x:cx,y,score:.9}))}};
   });
   return {at:3+i*.2,imageAspect:1,dogs:i%2?dogs.reverse():dogs};
 });
}
const pairRead=(fs,events=[])=>readSignals(fs,events,3).items;
const growl={start:.3,end:.7,score:.8,vocal:"growl"};
test("AV12 play candidate requires bow and both dogs returning after a pause",()=>{
 const a=[.2,.2,.2,.24,.28],b=[.8,.8,.8,.76,.72],fs=pair(a,b);
 assert.match(pairRead(fs)[0].title,/hra/);
 assert.equal(pairRead(fs)[0].start,0);
 assert.deepEqual(pairRead(fs,[growl]),[]);
 assert.deepEqual(readSignals(fs,[],3,[growl]).items,[]);
 assert.deepEqual(pairRead(pair(a,b,false)),[]);
 assert.deepEqual(pairRead(pair(a,b.map(()=>.8))),[]);
 fs[2].cut=true;assert.deepEqual(pairRead(fs),[]);
 fs[2].cut=false;fs[3].dogs[0].trackId=4;assert.deepEqual(pairRead(fs),[]);
});
test("AV12 retreat is neutral in silence and tentative with a concurrent growl",()=>{
 const fs=pair([.3,.3,.3,.3,.3],[.6,.6,.6,.67,.74],false);
 assert.equal(pairRead(fs)[0].kind,"withdraw");
 assert.match(pairRead(fs,[growl])[0].title,/napätie/);
 assert.equal(pairRead(fs,[{...growl,start:2,end:3}])[0].kind,"withdraw");
 const stop=pair([.2,.24,.28,.28,.28],[.8,.76,.72,.72,.72],false);
 assert.deepEqual(pairRead(stop),[]);
 assert.match(pairRead(stop,[growl])[0].title,/napätie/);
});
