import test from "node:test";
import assert from "node:assert/strict";
import {assertVerificationEvent,inspectProductionPause} from "../scripts/verify-production-notion-pause-once.mjs";
const id="023e105f-2a42-4f8b-a1c1-73f6a2a30c0f";
const now=Date.parse("2026-12-08T22:49:00Z");
const deployment={id:"stable",created_on:"2026-12-08T22:30:00Z",versions:[{version_id:id,percentage:100}]};
const version={id,resources:{bindings:["NOTION_MIGRATION_PAUSED","NOTION_WEBHOOK_INBOX_ENABLED","NOTION_WEBHOOK_SYNC_ENABLED"].map(name=>({name,type:"plain_text",text:"true"}))}};
const records={active:0,expired:1,pending:4};
const select=async(sql)=>{assert.match(sql,/^SELECT /);return [records];};
const getWorker=async path=>path==="/deployments"?{deployments:[deployment]}:version;
test("exact protected request only",()=>{
 const valid={GITHUB_REPOSITORY:"investradarsk/psipedia-sk",GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"push",GITHUB_RUN_ATTEMPT:"1"};
 assert.doesNotThrow(()=>assertVerificationEvent(valid,now));
 assert.throws(()=>assertVerificationEvent({...valid,GITHUB_RUN_ATTEMPT:"2"},now),/TRIGGER_REJECTED/);
 assert.throws(()=>assertVerificationEvent(valid,now,()=>Buffer.from("alter")),/TRIGGER_REJECTED/);
});
test("confirms active version, preserves nonzero pending and stale rows",async()=>{
 const x=await inspectProductionPause({getWorker,select,now});
 assert.equal(x.confirmed,true);assert.equal(x.pending,4);assert.equal(x.processingExpired,1);
});
test("denied Workers permission, mixed deployment or active processing never confirm",async()=>{
 for(const args of [
   {getWorker:async()=>{throw Error("PAUSE_VERIFICATION_PROVIDER_HTTP_403");}},
   {getWorker:async path=>path==="/deployments"?{deployments:[{...deployment,versions:[{version_id:id,percentage:50}]}]}:version},
   {select:async()=>[{...records,active:1}]},
   {now:Date.parse("2026-12-08T22:31:00Z")},
 ])assert.equal((await inspectProductionPause({getWorker,select,now,...args})).confirmed,false);
});
test("a redeploy during inspection invalidates the first snapshot",async()=>{
 let count=0;
 const get=async path=>path==="/deployments"?{deployments:[{...deployment,id:"test-"+(++count)}]}:version;
 const x=await inspectProductionPause({getWorker:get,select,now});
 assert.equal(x.confirmed,false);assert.equal(x.workerVerification,"PAUSE_VERIFICATION_DEPLOYMENT_CHANGED");
});
