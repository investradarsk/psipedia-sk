import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {makePlan,reconcile,snapshotSql,runWeightPilot,verifyPilotRequest} from "../scripts/notion-breed-range-reconcile-once.mjs";
import {loadContract} from "../scripts/notion-profile-one-time-content-import.mjs";

const agenda=loadContract().breeds, page="18aaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", rev="2026-01-02T03:04:05.000Z";
const byKey=k=>agenda.fields.find(f=>f.adminFieldId==="breeds.controlled."+k).notionPropertyId;
const prop=(id,type,value)=>({id,type,[type]:value});
function sample(id=11,p=page){
 return {id:p,parent:{data_source_id:agenda.dataSourceId},last_edited_time:rev, properties:{
  id:prop(agenda.identityPropertyId,"rich_text",[{plain_text:String(id)}]),
  from:prop(byKey("weightMinKg"),"number",20),to:prop(byKey("weightMaxKg"),"number",25),
  short:prop(byKey("heightMinCm"),"number",55),tall:prop(byKey("heightMaxCm"),"number",60),
  young:prop(byKey("lifespanMinYears"),"number",10),old:prop(byKey("lifespanMaxYears"),"number",15),
 }};
}
function init(){
 const db=new DatabaseSync(":memory:");
 db.exec(`
 CREATE TABLE managed_breeds (id INTEGER PRIMARY KEY, updated_at TEXT, status TEXT);
 CREATE TABLE notion_profile_v4_identity_links (agenda TEXT, profile_id INT, notion_page_id TEXT);
 CREATE TABLE breed_public_facts (breed_id INTEGER PRIMARY KEY,height_min_cm REAL,height_max_cm REAL,
   weight_min_kg REAL,weight_max_kg REAL,lifespan_min_years REAL,lifespan_max_years REAL);
 CREATE TABLE admin_record_tombstones (kind TEXT,record_id INT);
 CREATE TABLE notion_webhook_inbox (page_id TEXT,status TEXT);
 INSERT INTO managed_breeds VALUES (11,'${rev}','published'),(12,'${rev}','published');
 INSERT INTO notion_profile_v4_identity_links VALUES ('breeds',11,'${page}');
 INSERT INTO breed_public_facts(breed_id) VALUES(11),(12);`);
 const writes=[];
 const api=(s,{write}={})=>{if(write)writes.push(s);return db.prepare(s.sql).all(...(s.params??[]));};
 return {db,writes,api,input:{agenda,kind:"weight",limit:19,notion:async()=>[sample()],d1:api}};
}
test("dry plan only reads, approved apply updates both values and independently verifies",async()=>{
 const {db,writes,input}=init();
 const plan=await reconcile({...input,mode:"plan"});
 assert.equal(plan.selected,1);assert.equal(writes.length,0);
 const result=await reconcile({...input,mode:"apply",digest:plan.digest});
 assert.equal(result.verified,1);assert.equal(writes.length,1);
 const rows=db.prepare("SELECT * FROM breed_public_facts ORDER BY breed_id").all();
 assert.deepEqual(rows.map(x=>[x.weight_min_kg,x.weight_max_kg,x.height_min_cm,x.lifespan_min_years]),[[20,25,null,null],[null,null,null,null]]);
 await assert.rejects(reconcile({...input,mode:"apply",digest:plan.digest}),/PLAN_CHANGED/);
});
test("no write with absent plan digest or stale Notion value, revision or identity",async()=>{
 for(const stale of ["digest","notion","revision","identity"]){
  const {db,writes,input}=init();
  const a=await reconcile({...input,mode:"plan"});
  const p=sample();
  if(stale==="notion")p.properties.to.number=30;
  if(stale==="revision")db.exec("UPDATE managed_breeds SET updated_at='2026-01-03T03:04:05.000Z'");
  if(stale==="identity")db.exec("DELETE FROM notion_profile_v4_identity_links");
  await assert.rejects(reconcile({...input,mode:"apply",digest:stale==="digest"?"":a.digest,notion:async()=>[p]}),/PLAN_CHANGED/);
  assert.equal(writes.length,0);
 }
});
test("only typed ordered full pairs on uniquely registered active eligible profiles",()=>{
 const {db}=init(), snapshots=db.prepare(snapshotSql).all();
 const simple=sample();
 assert.equal(makePlan({kind:"weight",limit:1,snapshots,pages:[simple],agenda}).eligible,1);
 const changed=[
  [{...simple,archived:true}],
  [{...simple,parent:{data_source_id:"wrong"}}],
  [{...simple,properties:{...simple.properties,from:{...simple.properties.from,number:null}}}],
  [{...simple,properties:{...simple.properties,from:{...simple.properties.from,number:26}}}],
  [simple,sample(11,"28aaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")],
  [sample(12)],
 ];
 for(const pages of changed)assert.equal(makePlan({kind:"weight",limit:1,snapshots,pages,agenda}).eligible,0);
 for(const patch of [{busy:1},{deleted:1},{status:"draft"},{weight_max_kg:22},{weight_min_kg:undefined}]){
  assert.equal(makePlan({kind:"weight",limit:1,snapshots:[{...snapshots[0],...patch}],pages:[simple],agenda}).eligible,0);
 }
 assert.throws(()=>makePlan({kind:"weight",limit:20,snapshots,pages:[simple],agenda}),/INVALID_BATCH_LIMIT/);
});
test("CAS preserves concurrent edits/protection after planning or skips newly busy items",async()=>{
 for(const race of [
   "UPDATE breed_public_facts SET weight_min_kg=30",
   "UPDATE managed_breeds SET updated_at='2026-01-03T03:04:05.000Z'",
   "INSERT INTO admin_record_tombstones VALUES('breeds',11)",
   "INSERT INTO notion_webhook_inbox VALUES('v4-admin:breeds:11','REVIEW')",
   `INSERT INTO notion_webhook_inbox VALUES('${page}','PROCESSING')`,
  ]){
  const {db,input,api}=init();
  const plan=await reconcile({...input,mode:"plan"});
  const result=await reconcile({...input,mode:"apply",digest:plan.digest,d1:async(s,meta)=>{
    if(meta?.write)db.exec(race);
    return api(s,meta);
  }});
  assert.equal(result.verified,0);assert.equal(result.skipped,1);
 }
});
test("second source read blocks changes while preparing the exact batch",async()=>{
 const {input,writes}=init();
 const plan=await reconcile({...input,mode:"plan"});
 let n=0;
 await assert.rejects(reconcile({...input,mode:"apply",digest:plan.digest,notion:async()=>{
  const p=sample();if(++n===2)p.properties.to.number=30;return [p];
 }}),/PLAN_CHANGED_BEFORE_WRITE/);
 assert.equal(writes.length,0);
});
test("if an independently read value does not match the write, fail rather than report success",async()=>{
 const {input,db,api}=init();
 const plan=await reconcile({...input,mode:"plan"});
 await assert.rejects(reconcile({...input,mode:"apply",digest:plan.digest,d1:async(s,meta)=>{
   const response=api(s,meta);
   if(meta?.write)db.exec("UPDATE breed_public_facts SET weight_max_kg=26 WHERE breed_id=11");
   return response;
 }}),/POST_WRITE_MISMATCH/);
});
test("preserves protected manual workflow and requires plan by default",()=>{
 const workflow=readFileSync(new URL("../.github/workflows/notion-profile-one-time-content-import.yml",import.meta.url),"utf8");
 assert.match(workflow,/workflow_dispatch:/);
 assert.match(workflow,/default: plan/);
 assert.match(workflow,/environment: production/);
 assert.match(workflow,/refs\/heads\/main/);
 assert.doesNotMatch(workflow,/run: node scripts\/notion-profile-one-time-content-import\.mjs/);
});

test("pilot only accepts the reviewed short-lived main request, never supplied overrides",()=>{
 const bytes=readFileSync(new URL("../.github/operations/psipedia-breed-weights-pilot-20261208.json",import.meta.url));
 const env={GITHUB_EVENT_NAME:"push",GITHUB_RUN_ATTEMPT:"1",GITHUB_REPOSITORY:"investradarsk/psipedia-sk",GITHUB_REF:"refs/heads/main",RECONCILE_KIND:"lifespan",RECONCILE_LIMIT:"19"};
 const now=Date.parse("2026-12-08T20:50:00Z");
 assert.deepEqual(verifyPilotRequest({env,bytes,now}),{kind:"weight",limit:10});
 for(const overrides of [{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_REPOSITORY:"outside/fork"},{GITHUB_REF:"refs/heads/test"}])
  assert.throws(()=>verifyPilotRequest({env:{...env,...overrides},bytes,now}),/PILOT_PRODUCTION_MAIN_ONLY/);
 assert.throws(()=>verifyPilotRequest({env:{...env,GITHUB_RUN_ATTEMPT:"2"},bytes,now}),/PILOT_RERUN_BLOCKED/);
 assert.throws(()=>verifyPilotRequest({env,bytes:Buffer.concat([bytes,Buffer.from(" ")]),now}),/PILOT_REQUEST_UNVERIFIED/);
 assert.throws(()=>verifyPilotRequest({env,bytes,now:Date.parse("2026-12-09T03:00:00Z")}),/PILOT_REQUEST_EXPIRED/);
});

test("one approved pilot applies freshly checked missing weights only and does not replay",async()=>{
 const {input,db,writes}=init(), pilot={kind:"weight",limit:10};
 const result=await runWeightPilot({...input,pilot});
 assert.equal(result.verified,1);assert.equal(writes.length,1);
 const row=db.prepare("SELECT * FROM breed_public_facts WHERE breed_id=11").get();
 assert.deepEqual([row.weight_min_kg,row.weight_max_kg,row.height_min_cm,row.lifespan_min_years],[20,25,null,null]);
 const second=await runWeightPilot({...input,pilot});
 assert.equal(second.verified,0);assert.equal(writes.length,1);
});

test("active receipt or a shifted source aborts or skips instead of concurrent write",async()=>{
 const pilot={kind:"weight",limit:10};
 const busy=init();busy.db.exec(`INSERT INTO notion_webhook_inbox VALUES('${page}','PENDING')`);
 assert.equal((await runWeightPilot({...busy.input,pilot})).verified,0);
 assert.equal(busy.writes.length,0);
 const moved=init();let reads=0;
 await assert.rejects(runWeightPilot({...moved.input,pilot,notion:async()=>{
   const p=sample();if(++reads>1)p.properties.to.number=26;
   return [p];
 }}),/PLAN_CHANGED/);
 assert.equal(moved.writes.length,0);
});
