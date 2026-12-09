import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {breedStructuredNotionReadPort, breedStructuredWorkerD1Port, executeBreedStructuredRepair, planBreedStructuredRepair, supportedBreedStructuredFields} from "../scripts/notion-breed-structured-reconcile-once.mjs";

const json=p=>JSON.parse(readFileSync(new URL("../docs/"+p,import.meta.url),"utf8"));
const source=json("notion-profile-sync-v4-step-3-schema-snapshot.json").agendas.find(a=>a.agenda==="breeds");
const mapping=json("notion-profile-v4-step-4-mapping.json").canonicalMappings;
const pageId="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",wrongPage="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const id=1234, r1="2026-12-08T19:00:00.000Z", r2="2026-12-08T20:00:00.000Z",now=Date.parse("2026-12-08T21:40:00.000Z");
const fieldA="breeds.editorial.overview",fieldB="breeds.fciStandard.historicky_suhrn",measurement="breeds.fciStandard.hmotnost_suka_kg";
const req={profileId:id,pageId,fields:[fieldA,fieldB]};
function rich(prop,value){
  return {id:prop,type:"rich_text",rich_text:value===null?[]:[{type:"text",plain_text:value,text:{content:value}}]};
}
function makePage(data={ [fieldA]:"Potvrdený text",[fieldB]:"Historický súhrn" }){
  const properties={identity:rich(source.identityPropertyId,String(id))};
  for(const [key,value] of Object.entries(data))properties[key]=rich(mapping.find(m=>m.adminFieldId===key).notionPropertyId,value);
  return {id:pageId,archived:false,in_trash:false,last_edited_time:r2,parent:{type:"data_source_id",data_source_id:source.dataSourceId},properties};
}
function fixture(t,data){
  const db=new DatabaseSync(":memory:"); t.after(()=>db.close());
  db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE managed_breeds(id INTEGER PRIMARY KEY,status TEXT,slug TEXT,updated_at TEXT,updated_by TEXT,published_at TEXT,fci_standard_json TEXT,editorial_json TEXT);
   CREATE TABLE breed_editorial_text(breed_id INTEGER PRIMARY KEY REFERENCES managed_breeds(id),overview TEXT,coat_care TEXT,health_tip TEXT);
   CREATE TABLE breed_fci_standard(breed_id INTEGER PRIMARY KEY REFERENCES managed_breeds(id),fci_historicky_suhrn TEXT,fci_hmotnost_suka_kg TEXT,fci_oci TEXT);
   CREATE TABLE notion_profile_v4_identity_links(agenda TEXT,profile_id INTEGER,notion_page_id TEXT);
   CREATE TABLE admin_record_tombstones(kind TEXT,record_id INTEGER);
   CREATE TABLE notion_webhook_inbox(page_id TEXT,status TEXT,updated_at INTEGER);
   INSERT INTO managed_breeds VALUES (${id},'published','case','${r1}','original','${r1}','{"keep":1}','{"keep":2}');
   INSERT INTO breed_editorial_text VALUES (${id},NULL,'unspecified','historic tip');
   INSERT INTO breed_fci_standard VALUES (${id},'','','untouched');
   INSERT INTO notion_profile_v4_identity_links VALUES ('breeds',${id},'${pageId}');`);
  let writes=0, hook=()=>{}, after=()=>{}, observed=makePage(data);
  const binding={
    prepare(sql){
      return {bind(...params){return {sql,params,async all(){return {success:true,results:db.prepare(sql).all(...params)};}};}};
    },
    async batch(statements){
      writes++;
      hook();
      db.exec("BEGIN");
      let results;
      try{
        results=statements.map(({sql,params})=>({success:true,results:db.prepare(sql).all(...params)}));
        db.exec("COMMIT");
      }catch(e){db.exec("ROLLBACK");throw e;}
      after();
      return results;
    },
  };
  const ports={
   ...breedStructuredWorkerD1Port(binding),
   queryById:async args=>{
     assert.deepEqual(args,{sourceId:source.dataSourceId,identityPropertyId:source.identityPropertyId,profileId:id,pageSize:2});
     return {object:"list",has_more:false,next_cursor:null,results:[structuredClone(observed)]};
   },
   getPage:async p=>{assert.equal(p,pageId);return structuredClone(observed);},
   now:()=>now,
  };
  return {ports,db,binding,writes:()=>writes,hook:f=>{hook=f;},after:f=>{after=f;},change:f=>{f(observed);}};
}

test("all 39 existing canonical IDs, not legacy/hero/SEO/new records",()=>{
 assert.equal(supportedBreedStructuredFields.length,39);
 assert.ok(supportedBreedStructuredFields.includes(fieldA));
 assert.ok(supportedBreedStructuredFields.includes(fieldB));
 assert.ok(!supportedBreedStructuredFields.includes("breeds.editorial.heroTraits"));
 assert.ok(!supportedBreedStructuredFields.includes("breeds.intro"));
});

test("fills only missing values from both existing canonical tables; exact independent readback",async t=>{
 const f=fixture(t);
 const {plan,digest}=await planBreedStructuredRepair(req,f.ports);
 assert.equal(plan.changes.length,2);
 const status=await executeBreedStructuredRepair(req,{approvedDigest:digest,ports:f.ports});
 assert.deepEqual(status,{status:"applied_verified",verified:2,excluded:[]});
 assert.deepEqual({...f.db.prepare("SELECT * FROM breed_editorial_text").get()},{breed_id:id,overview:"Potvrdený text",coat_care:"unspecified",health_tip:"historic tip"});
 assert.deepEqual({...f.db.prepare("SELECT * FROM breed_fci_standard").get()},{breed_id:id,fci_historicky_suhrn:"Historický súhrn",fci_hmotnost_suka_kg:"",fci_oci:"untouched"});
 const r=f.db.prepare("SELECT * FROM managed_breeds").get();
 assert.deepEqual({slug:r.slug,status:r.status,published:r.published_at,fci:r.fci_standard_json,editorial:r.editorial_json},
   {slug:"case",status:"published",published:r1,fci:'{"keep":1}',editorial:'{"keep":2}'});
 assert.equal(r.updated_by,"notion-v4@psipedia.sk");
 assert.equal(r.updated_at,new Date(now).toISOString());
 assert.equal(f.writes(),1);
});

test("fill mode never overwrites populated values; exact approved mode supports explicit blanks",async t=>{
 const f=fixture(t,{[fieldA]:null,[fieldB]:null});
 f.db.exec(`UPDATE breed_editorial_text SET overview='existing'; UPDATE breed_fci_standard SET fci_historicky_suhrn='existing';`);
 let p=await planBreedStructuredRepair(req,f.ports);
 assert.equal(p.plan.changes.length,0);
 assert.equal(p.plan.excluded.length,2);
 assert.equal(f.writes(),0);
 const explicit={...req,mode:"reconcile_exact"};
 p=await planBreedStructuredRepair(explicit,f.ports);
 const s=await executeBreedStructuredRepair(explicit,{approvedDigest:p.digest,ports:f.ports});
 assert.equal(s.verified,2);
 assert.equal(f.db.prepare("SELECT overview FROM breed_editorial_text").get().overview,"");
 assert.equal(f.db.prepare("SELECT fci_historicky_suhrn FROM breed_fci_standard").get().fci_historicky_suhrn,null);
});

test("notion revision changed, missing property, not unique, and unrepresentable source are fail closed",async t=>{
 const f=fixture(t,{[fieldA]:"  spaces ",[measurement]:"invalid"});
 const fields=[fieldA,fieldB,measurement];
 const p=await planBreedStructuredRepair({...req,fields},f.ports);
 assert.equal(p.plan.changes.length,0);
 assert.ok(p.plan.excluded.some(m=>m.reason==="BREED_ADMIN_NORMALIZATION_WOULD_CHANGE_SOURCE"));
 assert.ok(p.plan.excluded.some(m=>m.reason==="BREED_SOURCE_FIELD_NOT_COMPLETE"));
 const ok=fixture(t);
 const first=await planBreedStructuredRepair(req,ok.ports);
 ok.change(p=>{p.last_edited_time="2026-12-08T21:00:00.000Z";});
 assert.equal((await executeBreedStructuredRepair(req,{approvedDigest:first.digest,ports:ok.ports})).status,"plan_changed_no_write");
 const original=ok.ports.queryById;
 ok.ports.queryById=async q=>{const x=await original(q);x.results.push(x.results[0]);return x;};
 await assert.rejects(planBreedStructuredRepair(req,ok.ports),/NOTION_ID_NOT_UNIQUE/);
 assert.equal(ok.writes(),0);
});

for (const [label,mutate] of [
 ["stale root",f=>f.db.exec("UPDATE managed_breeds SET updated_at='2026-12-08T20:59:00Z'")],
 ["sidecar changed",f=>f.db.exec("UPDATE breed_fci_standard SET fci_historicky_suhrn='concurrent'")],
 ["duplicate registry",f=>f.db.exec(`INSERT INTO notion_profile_v4_identity_links VALUES ('breeds',${id},'${wrongPage}')`)],
 ["removed",f=>f.db.exec(`INSERT INTO admin_record_tombstones VALUES ('breeds',${id})`)],
 ["inbound pending",f=>f.db.exec(`INSERT INTO notion_webhook_inbox VALUES ('${pageId}','PENDING',0)`)],
 ["outbound processing",f=>f.db.exec(`INSERT INTO notion_webhook_inbox VALUES ('v4-admin:breeds:${id}','PROCESSING',0)`)],
 ["outbound completed after source observation",f=>f.db.exec(`INSERT INTO notion_webhook_inbox VALUES ('v4-admin:breeds:${id}','DONE',${Math.floor(now/1000)})`)],
 ["second table write abort",f=>f.db.exec("CREATE TRIGGER deny_fci BEFORE UPDATE ON breed_fci_standard BEGIN SELECT RAISE(ABORT,'test rollback'); END")],
]){
 test("atomic fail-closed: "+label,async t=>{
   const f=fixture(t),p=await planBreedStructuredRepair(req,f.ports); f.hook(()=>mutate(f));
   await assert.rejects(executeBreedStructuredRepair(req,{approvedDigest:p.digest,ports:f.ports}),/malformed JSON|test rollback/);
   assert.equal(f.db.prepare("SELECT overview FROM breed_editorial_text").get().overview,null);
   assert.notEqual(f.db.prepare("SELECT fci_historicky_suhrn FROM breed_fci_standard").get().fci_historicky_suhrn,"Historický súhrn");
   assert.equal(f.db.prepare("SELECT updated_by FROM managed_breeds").get().updated_by,"original");
 });
}

test("after committed write, changed source is not success and no second write occurs",async t=>{
 const f=fixture(t),p=await planBreedStructuredRepair(req,f.ports);
 f.after(()=>f.change(p=>{p.last_edited_time="2026-12-08T21:39:59.000Z";}));
 await assert.rejects(executeBreedStructuredRepair(req,{approvedDigest:p.digest,ports:f.ports}),/NOTION_POSTWRITE_UNVERIFIED_STOP/);
 assert.equal(f.writes(),1);
 assert.equal(f.db.prepare("SELECT overview FROM breed_editorial_text").get().overview,"Potvrdený text");
});

test("missing child row and outdated publication metadata are not provisioned",async t=>{
 const f=fixture(t);
 f.db.exec("UPDATE managed_breeds SET published_at=NULL");
 await assert.rejects(planBreedStructuredRepair(req,f.ports),/PUBLISHED_TIMESTAMP_UNVERIFIED/);
 f.db.exec(`UPDATE managed_breeds SET published_at='${r1}'; DELETE FROM breed_fci_standard;`);
 await assert.rejects(planBreedStructuredRepair(req,f.ports),/CANONICAL_CHILD_ROW_MISSING/);
 assert.equal(f.writes(),0);
});

test("Notion adapter only permits target data-source query and a page GET",async ()=>{
 const calls=[];
 const port=breedStructuredNotionReadPort((...args)=>{calls.push(args);return {ok:true};});
 const input={sourceId:source.dataSourceId,identityPropertyId:source.identityPropertyId,profileId:id,pageSize:2};
 await port.queryById(input);
 await port.getPage(pageId);
 assert.deepEqual(calls,[
   [`/data_sources/${source.dataSourceId}/query`,"POST",
    {page_size:2,filter:{property:source.identityPropertyId,rich_text:{equals:String(id)}}}],
   [`/pages/${pageId}`,"GET"]
 ]);
 assert.throws(()=>port.queryById({...input,sourceId:wrongPage}),/QUERY_SCOPE_REJECTED/);
 assert.throws(()=>port.getPage(pageId+"/archive"),/READ_SCOPE_REJECTED/);
 assert.equal(calls.length,2);
});
test("source age cap and changed digest stop before transaction",async t=>{
 const f=fixture(t),plan=await planBreedStructuredRepair(req,f.ports);
 let reads=0;
 f.ports.now=()=>now+(reads++>0?31_000:0);
 await assert.rejects(executeBreedStructuredRepair(req,{approvedDigest:plan.digest,ports:f.ports}),/VALIDITY_WINDOW_EXPIRED/);
 assert.equal(f.writes(),0);
});
test("postwrite competing D1 modification is not falsely marked verified",async t=>{
 const f=fixture(t),plan=await planBreedStructuredRepair(req,f.ports);
 f.after(()=>f.db.exec("UPDATE breed_editorial_text SET overview='changed again'"));
 await assert.rejects(executeBreedStructuredRepair(req,{approvedDigest:plan.digest,ports:f.ports}),/D1_POSTWRITE_UNVERIFIED_STOP/);
 assert.equal(f.writes(),1);
});

test("approved manifest triggers only existing minute tick and never ordinary later ticks",async t=>{
 const {dueBreedStructuredOneShot,runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const controller={cron:"* * * * *",scheduledTime:now};
 const manifest={...req,id:"breed-restore-fixture-001",action:"plan",scheduledAt:new Date(now).toISOString()};
 assert.equal(dueBreedStructuredOneShot(controller,now),false); // deployment manifest is never due in the fixture slot
 assert.equal(dueBreedStructuredOneShot(controller,now,manifest),true);
 assert.equal(dueBreedStructuredOneShot({...controller,cron:"*/5 * * * *"},now,manifest),false);
 assert.equal(dueBreedStructuredOneShot({...controller,scheduledTime:now+60_000},now+60_000,manifest),false);
 assert.equal(dueBreedStructuredOneShot(controller,now+45_000,manifest),false);
 assert.equal(dueBreedStructuredOneShot(controller,now-1,manifest),false);
 assert.equal(dueBreedStructuredOneShot(controller,now,{...manifest,scheduledAt:"2026-02-31T21:40:00.000Z"}),false);
 assert.equal(dueBreedStructuredOneShot(controller,now,{...manifest,force:true}),false);
 assert.equal(dueBreedStructuredOneShot(controller,now,{...manifest,action:"apply"}),false);
 assert.equal(dueBreedStructuredOneShot(controller,now,{...manifest,action:"plan",approvedDigest:"0".repeat(64)}),false);
 let attempts=0;
 const unavailable={prepare(){attempts++;throw Error("test");}};
 const skipped=await runBreedStructuredOneShot({controller,database:unavailable,requestNotion:async()=>{attempts++;},now:()=>now});
 assert.deepEqual(skipped,{status:"not_due",verified:0});
 assert.equal(attempts,0);
});

function oneShotFixture(f){
 return {controller:{cron:"* * * * *",scheduledTime:now},database:f.binding,now:()=>now,
    requestNotion:async(path,method,payload)=>{
      if(method==="POST"&&path==="/data_sources/"+source.dataSourceId+"/query"){
        assert.deepEqual(payload,{page_size:2,filter:{property:source.identityPropertyId,rich_text:{equals:String(id)}}});
        return f.ports.queryById({sourceId:source.dataSourceId,identityPropertyId:source.identityPropertyId,profileId:id,pageSize:2});
      }
      assert.equal(method,"GET");assert.equal(path,"/pages/"+pageId);
      assert.equal(payload,undefined);
      return f.ports.getPage(pageId);
    }};
}
test("actual one-shot with real SQLite transaction: plan, exact apply, duplicate delivery",async t=>{
 const {runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const f=fixture(t),opts=oneShotFixture(f);
 const request={...req,id:"breed-restore-fixture-002",action:"plan",scheduledAt:new Date(now).toISOString()};
 const planned=await runBreedStructuredOneShot({...opts,manifest:request});
 assert.equal(planned.status,"plan_ready");
 assert.equal(planned.eligible,2);
 assert.match(planned.digest,/^[a-f0-9]{64}$/);
 assert.doesNotMatch(JSON.stringify(planned),/aaaa-aaaa|Potvrdený text|Historický súhrn/);
 assert.equal(f.writes(),0);
 const reviewed={...request,action:"apply",approvedDigest:planned.digest};
 delete reviewed.pageId; // public marker resolves the exact source from the production-equivalent registry
 const report=await runBreedStructuredOneShot({...opts,manifest:reviewed});
 assert.equal(report.status,"applied_verified");
 assert.equal(report.verified,2);
 assert.equal(f.writes(),1);
 assert.equal((await runBreedStructuredOneShot({...opts,manifest:reviewed})).status,"plan_changed_no_write");
 assert.equal(f.writes(),1);
});
test("duplicate delivery during apply can't commit the exact two-table CAS twice",async t=>{
 const {runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const f=fixture(t),opts=oneShotFixture(f);
 const request={...req,id:"breed-restore-fixture-003",action:"plan",scheduledAt:new Date(now).toISOString()};
 const p=await runBreedStructuredOneShot({...opts,manifest:request});
 const reviewed={...request,action:"apply",approvedDigest:p.digest};
 const parallel=await Promise.all([runBreedStructuredOneShot({...opts,manifest:reviewed}),runBreedStructuredOneShot({...opts,manifest:reviewed})]);
 assert.equal(parallel.filter(x=>x.status==="applied_verified").length,1);
 assert.equal(parallel.reduce((n,x)=>n+x.verified,0),2);
 assert.equal(f.db.prepare("SELECT overview FROM breed_editorial_text").get().overview,"Potvrdený text");
 assert.equal(f.db.prepare("SELECT updated_at FROM managed_breeds").get().updated_at,new Date(now).toISOString());
});

test("no write past deadline if fresh verification overruns; ambiguous results never reported as verified",async t=>{
 const {runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const f=fixture(t),opts=oneShotFixture(f);
 const request={...req,id:"breed-restore-fixture-004",action:"plan",scheduledAt:new Date(now).toISOString()};
 const p=await runBreedStructuredOneShot({...opts,manifest:request});
 const reviewed={...request,action:"apply",approvedDigest:p.digest};
 let n=0;
 const expired=await runBreedStructuredOneShot({...opts,manifest:reviewed,now:()=>n++>2?now+45_000:now+35_000});
 assert.equal(expired.status,"expired_no_write");
 assert.equal(f.writes(),0);
 const lost=await runBreedStructuredOneShot({...opts,manifest:reviewed,database:{
   prepare:(...args)=>f.binding.prepare(...args),
   batch:async statements=>{await f.binding.batch(statements);throw Error("private provider error");},
 }});
 assert.deepEqual(lost,{requestId:request.id,action:"apply",status:"write_outcome_requires_independent_check",verified:0});
 assert.equal(f.writes(),1);
 assert.equal((await runBreedStructuredOneShot({...opts,manifest:reviewed})).status,"plan_changed_no_write");
 assert.equal(f.writes(),1);
});

test("preexisting ordinary sync work produces a safe blocked reason even in plan mode",async t=>{
 const {runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const f=fixture(t),opts=oneShotFixture(f);
 f.db.exec(`INSERT INTO notion_webhook_inbox VALUES ('${pageId}','PENDING',0)`);
 const m={...req,id:"breed-restore-fixture-005",action:"plan",scheduledAt:new Date(now).toISOString()};
 assert.deepEqual(await runBreedStructuredOneShot({...opts,manifest:m}),{requestId:m.id,action:"plan",verified:0,
   status:"blocked_no_write",code:"BREED_TARGET_HAS_ACTIVE_SYNC"});
 assert.equal(f.writes(),0);
});

test("public marker binds the unique resolved Notion identity before attempting any write",async t=>{
 const {runBreedStructuredOneShot}=await import("../lib/notion-breed-structured-one-shot.mjs");
 const f=fixture(t),opts=oneShotFixture(f);
 const request={...req,id:"breed-restore-fixture-identity",action:"plan",scheduledAt:new Date(now).toISOString()};
 const planned=await runBreedStructuredOneShot({...opts,manifest:request});
 const reviewed={...request,action:"apply",approvedDigest:planned.digest};
 delete reviewed.pageId;
 const database={...f.binding,prepare(sql){
   if(sql.startsWith("SELECT notion_page_id FROM"))return {bind(){return {async all(){return {success:true,results:[{notion_page_id:pageId},{notion_page_id:wrongPage}]};}};}};
   return f.binding.prepare(sql);
 }};
 const report=await runBreedStructuredOneShot({...opts,database,manifest:reviewed});
 assert.equal(report.status,"blocked_no_write");
 assert.equal(report.code,"BREED_TARGET_OR_REGISTRY_UNVERIFIED");
 assert.equal(f.writes(),0);
});
