import test from "node:test";
import assert from "node:assert/strict";
import {migrationAgendas,authorizeMigrationBatch,summarizeFinalMigration} from "../scripts/notion-migration-evidence.mjs";
const id="8157b5ee-f944-42ea-8d60-470d47eab42a", d="d".repeat(64), now="2026-12-08T20:20:00Z";
const evidence=()=>({
  productionDatabaseId:id,
  backup:{kind:"d1-time-travel",verified:true,databaseId:id,artifactSha256:"b".repeat(64),capturedAt:"2026-12-08T20:01:00Z",validUntil:"2026-12-09T20:01:00Z"},
  liveSafety:{databaseId:id,deployedCommit:"c".repeat(40),trafficPercent:100,verifiedAt:"2026-12-08T20:03:00Z",syncKeptOn:true,
    exactSourceRevisionsVerified:true,atomicIdleIdentityRevisionGuard:true,uncertainWritesNeverRetried:true},
  audit:{databaseId:id,readAt:"2026-12-08T20:10:00Z",independent:true,agendas:[...migrationAgendas],incomplete:false,unknownValues:0,unresolvedIdentities:0},
  batch:{databaseId:id,source:"notion",size:5,deletionCount:0,allExpectedRevisionsVerified:true,digest:d,plannedAt:"2026-12-08T20:17:00Z"},
});
test("backup, per-record live safety, complete audit and exact bounded batch all required",()=>{
  assert.equal(authorizeMigrationBatch(evidence(),d,now).allowed,true);
  for(const [section,key,v,code] of [
    ["backup","verified",false,"BACKUP_UNVERIFIED"],["backup","validUntil","2026-12-08T20:20:00Z","BACKUP_UNVERIFIED"],
    ["liveSafety","trafficPercent",99,"LIVE_WRITE_SAFETY_UNVERIFIED"],["liveSafety","atomicIdleIdentityRevisionGuard",false,"LIVE_WRITE_SAFETY_UNVERIFIED"],
    ["liveSafety","exactSourceRevisionsVerified",false,"LIVE_WRITE_SAFETY_UNVERIFIED"],["liveSafety","syncKeptOn",false,"LIVE_WRITE_SAFETY_UNVERIFIED"],
    ["audit","agendas",migrationAgendas.slice(0,-1),"BASELINE_INCOMPLETE"],["audit","unknownValues",1,"BASELINE_INCOMPLETE"],
    ["batch","source","admin","BATCH_UNVERIFIED"],["batch","deletionCount",1,"BATCH_UNVERIFIED"],["batch","size",20,"BATCH_UNVERIFIED"]
  ]){const e=evidence();e[section][key]=v;assert.equal(authorizeMigrationBatch(e,d,now).code,code,section+"."+key);}
  assert.equal(authorizeMigrationBatch(evidence(),"a".repeat(64),now).allowed,false);
});
const audit=()=>({readAt:now,independent:true,databaseId:id,lifecycleVerified:true,publicSampleVerified:true,adminSampleVerified:true,syncStateUnchangedVerified:true,
  agendas:migrationAgendas.map(agenda=>({agenda,notionActive:2,adminMatched:2,fieldsExpected:8,fieldsCompared:8,fieldsMatched:8,correctedVerified:1,differences:0,missing:0,duplicates:0,unknown:0,adminOnly:1}))});
test("100% is verified only with a fresh independent post-read and all checks; retained Admin-only harmless",()=>{
  const results=summarizeFinalMigration({databaseId:id,writeVerifiedAt:now,postAudit:audit()});
  assert.equal(results.complete,true);
  assert.equal(results.rows[0].agreementPercent,100);
  assert.equal(results.rows[0].adminOnly,1);
});
test("unknown values, missing articles, or unverified production display prevent completion",()=>{
  const a=audit();a.agendas[0].fieldsCompared=7;a.agendas[0].fieldsMatched=7;a.agendas[0].unknown=1;
  let x=summarizeFinalMigration({databaseId:id,writeVerifiedAt:now,postAudit:a});
  assert.equal(x.complete,false);assert.equal(x.rows[0].agreementPercent,null);
  const b=audit();b.agendas.pop();
  assert.equal(summarizeFinalMigration({databaseId:id,writeVerifiedAt:now,postAudit:b}).reason,"AGENDA_NOT_VERIFIED");
  const c=audit();c.adminSampleVerified=false;
  assert.equal(summarizeFinalMigration({databaseId:id,writeVerifiedAt:now,postAudit:c}).complete,false);
});
