import test from "node:test";
import assert from "node:assert/strict";
import { stableFacePoints, faceAgreesWithBody, summarizeFaces } from "../lib/dog-voice-face-client.ts";
const box={x:.2,y:.1,w:.5,h:.6};
test("face candidates require 46 real coordinate pairs and consistent horizontal inference",()=>{
 const raw=Array.from({length:92},(_,i)=>i%2?.4:.3);
 const mirror=Array.from({length:92},(_,i)=>i%2?.4:.7);
 const points=stableFacePoints(raw,mirror,box);
 assert.equal(points.length,46);assert.ok(Math.abs(points[0].x-.35)<1e-8);
 assert.equal(stableFacePoints(raw.slice(0,90),mirror,box).length,0);
 mirror[2]=.1;assert.equal(stableFacePoints(raw,mirror,box).length,45);
 raw[0]=NaN;assert.deepEqual(stableFacePoints(raw,mirror,box),[]);
});
test("face must agree with independently detected body anchors",()=>{
 const a={id:2,x:.4,y:.4,score:.8};
 assert.equal(faceAgreesWithBody(box,[],.95),false);
 assert.equal(faceAgreesWithBody(box,[a],.5),false);
 assert.equal(faceAgreesWithBody(box,[a],.95),true);
 assert.equal(faceAgreesWithBody(box,[{...a,x:.9}],.95),false);
});
test("face coverage never fills absent or rejected points",()=>{
 const points=[{id:0,x:.3,y:.4,agreement:.02},{id:18,x:.4,y:.4,agreement:.01}];
 const result=summarizeFaces([{dog:{face:{box,points,attempted:46}}},{dog:{}}]);
 assert.equal(result.samples,1);assert.equal(result.total,2);assert.equal(result.maxPoints,2);
 assert.deepEqual(result.groups.map(g=>g.max),[1,1,0,0]);
});
test("eye contour measurements require a complete local group and correct aspect",()=>{
 const points=[{id:16,x:.3,y:.4},{id:18,x:.35,y:.38},{id:20,x:.4,y:.4},{id:22,x:.35,y:.42}].map(p=>({...p,agreement:.01}));
 const face={box,points,attempted:46};
 const result=summarizeFaces([{dog:{face},aspect:2},{dog:{face},aspect:undefined}]);
 assert.equal(result.measures.length,1);assert.equal(result.measures[0].median,20);assert.equal(result.measures[0].count,1);
 assert.equal(summarizeFaces([{dog:{face:{...face,points:points.slice(1)}},aspect:2}]).measures.length,0);
});
