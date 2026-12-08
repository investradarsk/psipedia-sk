import test from "node:test";
import assert from "node:assert/strict";
import {executeMissingArticleTextBatch,makeBinding,verifyRequest} from "../scripts/notion-article-migration-text-once.mjs";
const id="3f1793fc-1d18-81dc-8d77-f4fff267ab99";
const rows=Array.from({length:10},(_,i)=>({id:i+1,notion_page_id:id}));
const cfg={maxCandidates:30,maxVerifiedArticles:5};
const before=Date.parse("2026-12-08T22:00:00Z");
const env={GITHUB_REPOSITORY:"investradarsk/psipedia-sk",GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"push",GITHUB_RUN_ATTEMPT:"1"};
test("trigger accepts exact scoped request only, no rerun, branch, tamper or expiry",()=>{
 assert.equal(verifyRequest(env,before).maxVerifiedArticles,5);
 assert.throws(()=>verifyRequest({...env,GITHUB_RUN_ATTEMPT:"2"},before),/TRIGGER_REJECTED/);
 assert.throws(()=>verifyRequest({...env,GITHUB_REF:"refs/heads/feature"},before),/TRIGGER_REJECTED/);
 assert.throws(()=>verifyRequest(env,before,()=>Buffer.from("tampered")),/TRIGGER_REJECTED/);
 assert.throws(()=>verifyRequest(env,Date.parse("2026-12-09T05:30:00Z")),/TRIGGER_REJECTED/);
});
test("real operational loop restricts every request, confirms digest and caps successful records",async()=>{
 const api={select:async(sql,bind)=>{assert.match(sql,/^SELECT /);assert.equal(bind[1],30);return rows;}};
 let writes=0,reports=[];
 const adapter={plan:async op=>{assert.equal(op.fillsOnly,true);return {digest:"fixed",fields:["excerpt"]};},
 apply:async (op,digest)=>{assert.equal(digest,"fixed");writes++;return {outcome:"verified",verified:1};}};
 const result=await executeMissingArticleTextBatch(cfg,{api,adapter,report:x=>reports.push(x)});
 assert.equal(writes,5);assert.equal(result.verifiedFields,5);assert.equal(reports.length,1);
});
test("unknown write or readback outcome stops and records only verified work",async()=>{
 const api={select:async()=>rows};
 let writes=0,report;
 const adapter={plan:async()=>({digest:"d",fields:["excerpt"]}),
 apply:async()=>{if(++writes===2)throw Error("ARTICLE_APPLY_WRITE_OUTCOME_UNKNOWN_STOP");return {outcome:"verified",verified:1};}};
 await assert.rejects(executeMissingArticleTextBatch(cfg,{api,adapter,report:x=>report=x}),/UNKNOWN_STOP/);
 assert.equal(writes,2);assert.equal(report.verifiedArticles,1);
});
test("single named REST UPDATE is not retried on transport failure; other tables rejected",async()=>{
 let calls=0;
 const b=makeBinding(async()=>[],"https://api.cloudflare.com/example","fixture-secret",async(url,init)=>{calls++;assert.equal(init.method,"POST");throw Error("timeout");});
 await assert.rejects(b.prepare("DELETE FROM managed_articles").bind().all(),/UNEXPECTED_WRITE/);
 await assert.rejects(b.prepare("UPDATE managed_articles AS target SET excerpt=? WHERE id=? RETURNING id, updated_at").bind("value",1).all(),/timeout/);
 assert.equal(calls,1);
});
