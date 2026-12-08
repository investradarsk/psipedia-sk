/** Pure gate for the one-time Notion -> production D1 migration. Never writes. */
export const migrationAgendas=Object.freeze([
  "directory","breeds","events","adoptions","lost-found","organizations","other-help","eshops","articles",
]);
const lanes=Object.freeze(["profilesInbound","profilesOutbound","articlesInbound","articlesWriteback","serviceCatalog"]);
const count=n=>Number.isSafeInteger(n)&&n>=0;
const hash=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const validTime=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(s)&&Number.isFinite(Date.parse(s));
const uuid=s=>typeof s==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const validBuild=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
const uniq=a=>Array.isArray(a)&&a.length===new Set(a).size;
const stop=(code)=>Object.freeze({allowed:false,code});

export function authorizeMigrationBatch(e, approvedDigest, now){
  if(!validTime(now)||!e||!uuid(e.productionDatabaseId))return stop("WRONG_ENVIRONMENT");
  const b=e.backup,p=e.pause;
  if(!b||b.kind!=="d1-time-travel"||b.verified!==true||b.databaseId!==e.productionDatabaseId||
     !hash(b.artifactSha256)||!validTime(b.capturedAt)||!validTime(b.validUntil)||
     Date.parse(b.capturedAt)>Date.parse(now)||Date.parse(b.validUntil)<=Date.parse(now))
    return stop("BACKUP_UNVERIFIED");
  if(!p||p.databaseId!==e.productionDatabaseId||!validBuild(p.deployedCommit)||p.trafficPercent!==100||
     !validTime(p.verifiedAt)||Date.parse(p.verifiedAt)<Date.parse(b.capturedAt)||Date.parse(p.verifiedAt)>Date.parse(now)||
     !lanes.every(k=>p.stopped?.[k]===true)||p.receiptIntakeHealthy!==true||
     p.processingReceipts!==0||p.otherWritersQuiesced!==true)
    return stop("PAUSE_UNVERIFIED");
  const a=e.audit;
  if(!a||a.independent!==true||a.databaseId!==e.productionDatabaseId||!validTime(a.readAt)||
     Date.parse(a.readAt)<Date.parse(p.verifiedAt)||Date.parse(a.readAt)>Date.parse(now)||!uniq(a.agendas)||
     !migrationAgendas.every(k=>a.agendas.includes(k))||a.incomplete!==false||a.unknownValues!==0||
     a.unresolvedIdentities!==0) return stop("BASELINE_INCOMPLETE");
  const m=e.batch;
  if(!m||m.databaseId!==e.productionDatabaseId||!count(m.size)||m.size<1||m.size>19||
     m.source!=="notion"||m.deletionCount!==0||m.allExpectedRevisionsVerified!==true||
     !hash(approvedDigest)||m.digest!==approvedDigest||!validTime(m.plannedAt)||
     Date.parse(m.plannedAt)<Date.parse(a.readAt)||Date.parse(m.plannedAt)>Date.parse(now))
    return stop("BATCH_UNVERIFIED");
  return Object.freeze({allowed:true,code:"VERIFIED_PRECONDITIONS"});
}

export function summarizeFinalMigration({databaseId,postAudit,writeVerifiedAt,expectedAgendas=migrationAgendas}){
  if(!uuid(databaseId)||!validTime(writeVerifiedAt)||!uniq(expectedAgendas)||!postAudit||
     postAudit.databaseId!==databaseId||postAudit.independent!==true||!validTime(postAudit.readAt)||
     Date.parse(postAudit.readAt)<Date.parse(writeVerifiedAt)||!Array.isArray(postAudit.agendas))
    return {complete:false,reason:"POST_READ_UNVERIFIED",rows:[]};
  const rows=postAudit.agendas, keys=rows.map(k=>k?.agenda);
  if(!uniq(keys)||!expectedAgendas.every(k=>keys.includes(k)))return {complete:false,reason:"AGENDA_NOT_VERIFIED",rows:[]};
  const rowFields=["notionActive","adminMatched","fieldsExpected","fieldsCompared","fieldsMatched",
    "correctedVerified","differences","missing","duplicates","unknown","adminOnly"];
  for(const row of rows) {
    if(!row||!rowFields.every(k=>count(row[k]))||row.adminMatched>row.notionActive||
       row.fieldsCompared!==row.fieldsMatched+row.differences||
       row.fieldsExpected!==row.fieldsCompared+row.unknown||row.correctedVerified>row.fieldsMatched)
      return {complete:false,reason:"INVALID_COUNTS",rows:[]};
  }
  const normalized=rows.map(r=>({agenda:r.agenda,...Object.fromEntries(rowFields.map(k=>[k,r[k]])),
    agreementPercent:r.unknown===0&&r.missing===0&&r.duplicates===0&&r.adminMatched===r.notionActive&&r.fieldsCompared>0
      ? 100*r.fieldsMatched/r.fieldsCompared : null}));
  const complete=postAudit.publicSampleVerified===true&&postAudit.adminSampleVerified===true&&
    postAudit.lifecycleVerified===true&&postAudit.pausedStillVerified===true&&
    normalized.every(r=>r.adminMatched===r.notionActive&&r.unknown===0&&r.differences===0&&r.missing===0&&r.duplicates===0&&
      (r.notionActive===0||r.fieldsCompared>0));
  return {complete,reason:complete?"COMPLETE":"INCOMPLETE",rows:normalized};
}
