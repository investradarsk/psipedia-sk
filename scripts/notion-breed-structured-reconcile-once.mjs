/** One-time repair planner. No secrets, no network, no operating entrypoint. The
 * caller must provide approved Notion reads, verified atomic D1 batch, and
 * authorized independent reads. Do not retry an uncertain write. */
import {createHash} from "node:crypto";
import catalog from "../docs/notion-profile-field-catalog-v4.json" with {type:"json"};
import mapping from "../docs/notion-profile-v4-step-4-mapping.json" with {type:"json"};
import snapshot from "../docs/notion-profile-sync-v4-step-3-schema-snapshot.json" with {type:"json"};
import {buildProfileContract, equivalentProfileValue, notionToAdmin} from "../lib/notion-profile-v4-values.mjs";
import {planBreedSqlV2FieldWrite} from "../lib/breed-sql-v2-bridge.mjs";
import {cleanFciStandard, inspectBreedMeasurement} from "../lib/breed-fci.ts";

const source=snapshot.agendas.find(a=>a.agenda==="breeds");
const tables=["breed_editorial_text","breed_fci_standard"];
const scopedField=(f)=>tables.includes(f.sql.table)&&f.sql.type==="text"&&
  !f.sql.rowKey&&!f.sql.jsonPath&&f.empty?.allowed===true&&f.id.startsWith("breeds.");
let activeMapping;
function getMapping() {
  return activeMapping??=(new Map(buildProfileContract(catalog,mapping,snapshot).filter(m=>m.agenda==="breeds"&&
    m.actualType==="rich_text"&&scopedField(m.field)).map(m=>[m.adminFieldId,m])));
}
const measurement = {vyska_pes_cm:"height",vyska_suka_cm:"height",hmotnost_pes_kg:"weight",hmotnost_suka_kg:"weight"};
const maxWindowMs=30_000;
const maxFields=39;
const maxBatchBytes=250_000;
const repoActor="notion-v4@psipedia.sk"; // Exactly the deployed inbound writer; no reverse enqueue.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const check=(x,e)=>{if(!x)throw Error(e);};
const own=(o,k)=>Object.hasOwn(o,k);
const iso=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s)&&Number.isFinite(Date.parse(s));
const textOrNull=x=>x===null||typeof x==="string"&&!x.includes("\0");
const ident=s=>{check(/^[a-z][a-z0-9_]*$/.test(s),"BREED_UNSAFE_SQL_IDENTIFIER");return '"'+s+'"';};
const canonicalId=s=>decodeURIComponent(s);
const eq="json_extract(?, '$')";
const time = () => Date.now();
const alias=m=>m.field.sql.column;
export const supportedBreedStructuredFields=Object.freeze(catalog.fields.filter(scopedField).map(f=>f.id).sort());

function requestSpec(input) {
  check(input&&Number.isSafeInteger(input.profileId)&&input.profileId>0&&uuid.test(input.pageId)&&Array.isArray(input.fields)&&
    input.fields.length>0&&input.fields.length<=maxFields&&new Set(input.fields).size===input.fields.length&&
    input.fields.every(f=>getMapping().has(f)),"BREED_INVALID_STRUCTURED_REQUEST");
  const mode=input.mode??"fill_missing";
  check(mode==="fill_missing"||mode==="reconcile_exact","BREED_INVALID_STRUCTURED_MODE");
  return {profileId:input.profileId,pageId:input.pageId,fields:[...input.fields].sort(),mode};
}

function pageProperties(page,req){
  check(page?.id===req.pageId&&page.parent?.type==="data_source_id"&&page.parent.data_source_id===source.dataSourceId&&
    page.archived===false&&page.in_trash===false&&iso(page.last_edited_time)&&page.properties&&
    typeof page.properties==="object"&&!Array.isArray(page.properties),"BREED_SOURCE_PAGE_UNVERIFIED");
  const props=new Map();
  for(const p of Object.values(page.properties)){
    check(typeof p?.id==="string","BREED_SOURCE_PROPERTY_ID_INVALID");
    const id=canonicalId(p.id);
    check(!props.has(id),"BREED_SOURCE_PROPERTY_DUPLICATE");
    props.set(id,p);
  }
  const rel=props.get(canonicalId(source.identityPropertyId));
  check(rel?.type==="rich_text"&&Array.isArray(rel.rich_text)&&rel.rich_text.length<25&&
    rel.rich_text.every(t=>typeof t.plain_text==="string")&&rel.rich_text.map(t=>t.plain_text).join("")===String(req.profileId),
    "BREED_NOTION_IDENTITY_UNVERIFIED");
  return props;
}

/** Each attempt requires a unique exact source-ID query AND current page read.
 * A known page ID alone does not exclude a duplicate Notion ID declaration. */
async function observeSource(req,{queryById,getPage,now=time}){
  const readStartedAt=now();
  const result=await queryById({sourceId:source.dataSourceId,identityPropertyId:source.identityPropertyId,
    profileId:req.profileId,pageSize:2});
  check(result?.object==="list"&&result.has_more===false&&result.next_cursor===null&&
    Array.isArray(result.results)&&result.results.length===1,"BREED_NOTION_ID_NOT_UNIQUE");
  pageProperties(result.results[0],req);
  const page=await getPage(req.pageId);
  const properties=pageProperties(page,req);
  check(page.last_edited_time===result.results[0].last_edited_time&&Number.isSafeInteger(readStartedAt),
    "BREED_SOURCE_CHANGED_DURING_READ");
  return {properties,readStartedAt,sourceRevision:page.last_edited_time};
}

function sourceCell(m,props) {
  const prop=props.get(canonicalId(m.notionPropertyId));
  check(prop?.type==="rich_text"&&Array.isArray(prop.rich_text)&&prop.rich_text.length<25&&
    prop.has_more!==true&&prop.rich_text.every(t=>t.type==="text"&&typeof t.plain_text==="string"&&
      typeof t.text?.content==="string"&&t.plain_text===t.text.content),"BREED_SOURCE_FIELD_NOT_COMPLETE");
  const decoded=notionToAdmin(m,prop);
  check(textOrNull(decoded),"BREED_SOURCE_TEXT_INVALID");
  const key=m.field.adminKey.split(".")[1];
  let value;
  if(m.field.sql.table==="breed_fci_standard"){
    value=cleanFciStandard({[key]:decoded})[key]??null;
    if(value!==null&&own(measurement,key))check(!inspectBreedMeasurement(value,measurement[key],{requireUnit:false})
      .some(issue=>issue.severity==="error"),"BREED_FCI_MEASUREMENT_INVALID");
  } else value=String(decoded??"").trim().slice(0,8000); // deployed editor's six mapped fields
  // The canonical editor may trim, truncate, or reject an otherwise valid
  // string. Do not silently erase/truncate anything during reconciliation.
  check(value===(decoded===null&&m.field.sql.table==="breed_editorial_text"?"":decoded),"BREED_ADMIN_NORMALIZATION_WOULD_CHANGE_SOURCE");
  if(prop.rich_text.length>0&&!value) throw Error("BREED_SOURCE_EMPTY_NOT_EXPLICIT");
  const write=planBreedSqlV2FieldWrite(m.field.adminKey,value);
  check(write?.kind==="one-to-one"&&write.table===m.field.sql.table&&write.column===m.field.sql.column&&
    write.stored===value,"BREED_STORAGE_ROUTE_MISMATCH");
  return {prop,value};
}

function rootsGuard() {
  return `(SELECT COUNT(*) FROM notion_profile_v4_identity_links l WHERE l.agenda='breeds' AND l.profile_id=r.id)=1
    AND (SELECT COUNT(*) FROM notion_profile_v4_identity_links l WHERE l.notion_page_id=? COLLATE NOCASE)=1
    AND EXISTS(SELECT 1 FROM notion_profile_v4_identity_links l WHERE l.agenda='breeds' AND l.profile_id=r.id AND l.notion_page_id=? COLLATE NOCASE)
    AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones t WHERE t.kind='breeds' AND t.record_id=r.id)`;
}

/** Narrow canonical tables, exact row/identity guard. No PII or whole rows. */
function targetQuery(req) {
  const selected=req.fields.map(f=>getMapping().get(f));
  const cols=selected.map(m=>`${m.field.sql.table===tables[0]?"e":"f"}.${ident(alias(m))}`);
  const used=new Set(selected.map(m=>m.field.sql.table));
  return {sql:`SELECT r.id,r.updated_at,r.status,r.published_at,e.breed_id AS editorial_id,f.breed_id AS fci_id,
    EXISTS(SELECT 1 FROM notion_webhook_inbox q WHERE (q.page_id=? COLLATE NOCASE OR q.page_id=?)
      AND q.status IN ('PENDING','PROCESSING')) AS has_active_sync,${cols.join(",")}
    FROM managed_breeds r LEFT JOIN breed_editorial_text e ON e.breed_id=r.id LEFT JOIN breed_fci_standard f ON f.breed_id=r.id
    WHERE r.id=? AND r.status IN ('draft','published') AND ${rootsGuard()}`,
    params:[req.pageId,`v4-admin:breeds:${req.profileId}`,req.profileId,req.pageId,req.pageId],used};
}
async function target(req,readD1){
  const {sql,params,used}=targetQuery(req);
  const rows=await readD1({sql,params});
  check(Array.isArray(rows)&&rows.length===1&&rows[0].id===req.profileId&&iso(rows[0].updated_at)&&
    (rows[0].status==="published"||rows[0].status==="draft"),"BREED_TARGET_OR_REGISTRY_UNVERIFIED");
  const r=rows[0];
  check(r.status!=="published"||(typeof r.published_at==="string"&&Number.isFinite(Date.parse(r.published_at))),
    "BREED_PUBLISHED_TIMESTAMP_UNVERIFIED");
  check((!used.has(tables[0])||r.editorial_id===req.profileId)&&(!used.has(tables[1])||r.fci_id===req.profileId),
    "BREED_CANONICAL_CHILD_ROW_MISSING");
  return r;
}

function encodeIntent(req,observation,row) {
  const changes=[],unchanged=[],excluded=[];
  for(const id of req.fields){
    const m=getMapping().get(id), column=alias(m),before=row[column];
    check(own(row,column)&&textOrNull(before),"BREED_TARGET_CELL_UNVERIFIED");
    try {
      const {prop,value}=sourceCell(m,observation.properties);
      if(equivalentProfileValue(m,before,prop)){unchanged.push(id);continue;}
      if(req.mode==="fill_missing"&&((before!==null&&before!=="")||value===null||value==="")){
        excluded.push({id,reason:"BREED_FILL_MISSING_SCOPE"});
        continue;
      }
      changes.push({id,table:m.field.sql.table,column,before,value});
    } catch (e) {
      // Only safe fixed status/field IDs are for the operation report.
      const msg=String(e?.message??"").split(":")[0];
      excluded.push({id,reason:/^BREED_[A-Z_]{1,76}$/.test(msg)?msg:"BREED_FIELD_DECODE_FAILED"});
    }
  }
  const plan={...req,sourceRevision:observation.sourceRevision,targetRevision:row.updated_at,targetStatus:row.status,publishedAt:row.published_at,changes,unchanged,excluded};
  return {plan,digest:createHash("sha256").update(JSON.stringify(plan)).digest("hex"),readStartedAt:observation.readStartedAt};
}

function validatePorts(ports, executor=false){
  check(ports&&typeof ports.readD1==="function"&&typeof ports.getPage==="function"&&typeof ports.queryById==="function"&&
    (!executor||typeof ports.executeAtomicD1Batch==="function"),"BREED_PROTECTED_ADAPTER_NOT_CONFIGURED");
}
export async function planBreedStructuredRepair(input,ports) {
  validatePorts(ports);
  const req=requestSpec(input);
  const row=await target(req,ports.readD1);
  check(row.has_active_sync===0,"BREED_TARGET_HAS_ACTIVE_SYNC");
  // Source read last, just before the CAS boundary.
  return encodeIntent(req,await observeSource(req,ports),row);
}

function buildCas(plan,sourceReadStartedAt,stamp){
  const values=tables.map(t=>[t,plan.changes.filter(c=>c.table===t)]).filter(([,cells])=>cells.length);
  const recorded=values.map(([table,cells])=>`EXISTS(SELECT 1 FROM ${ident(table)} c WHERE c.breed_id=r.id AND ${cells.map(c=>`c.${ident(c.column)} IS ${eq} COLLATE BINARY`).join(" AND ")})`).join(" AND ");
  const outbound=`v4-admin:breeds:${plan.profileId}`;
  // Root CAS, exact before-value tests, and inbound/outbound queue safety are
  // checked in the SAME transaction as both child updates. A completed
  // outbound during the source read also invalidates the plan.
  const statements=[{sql:`UPDATE managed_breeds AS r SET updated_at=?,updated_by=?
      WHERE r.id=? AND r.updated_at=? COLLATE BINARY AND r.status=? AND r.published_at IS ${eq} COLLATE BINARY AND ${rootsGuard()}
      AND NOT EXISTS(SELECT 1 FROM notion_webhook_inbox q WHERE
        (q.page_id=? COLLATE NOCASE OR q.page_id=?) AND q.status IN ('PENDING','PROCESSING'))
      AND NOT EXISTS(SELECT 1 FROM notion_webhook_inbox q WHERE q.page_id=? AND q.updated_at>=?)
      AND ${recorded} RETURNING id,updated_at`,
    params:[stamp,repoActor,plan.profileId,plan.targetRevision,plan.targetStatus,JSON.stringify(plan.publishedAt),plan.pageId,plan.pageId,
      plan.pageId,outbound,outbound,Math.floor(sourceReadStartedAt/1000),
      ...values.flatMap(([,cells])=>cells.map(c=>JSON.stringify(c.before)))]}];
  const guard={sql:"SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('PSIPEDIA_BREED_STRUCTURED_CAS_FAILED','$') END AS guard",params:[]};
  statements.push(guard);
  for(const [table,cells] of values){
    statements.push({sql:`UPDATE ${ident(table)} SET ${cells.map(c=>`${ident(c.column)}=${eq}`).join(",")} WHERE breed_id=? RETURNING breed_id`,
      params:[...cells.map(c=>JSON.stringify(c.value)),plan.profileId]},guard);
  }
  return statements;
}

/** Fresh candidate and post-write independent Notion/D1 checks. Any ambiguous
 * batch result or post-read failure throws; the caller must stop, not replay. */
export async function executeBreedStructuredRepair(input,{approvedDigest,ports}){
  validatePorts(ports,true);
  check(typeof approvedDigest==="string"&&/^[a-f0-9]{64}$/.test(approvedDigest),"BREED_PLAN_APPROVAL_REQUIRED");
  const {plan,digest,readStartedAt}=await planBreedStructuredRepair(input,ports);
  if(digest!==approvedDigest) return {status:"plan_changed_no_write",verified:0};
  if(!plan.changes.length)return {status:"no_changes",verified:0,excluded:plan.excluded};
  const now=(ports.now??time)();
  check(Number.isSafeInteger(now)&&now>=readStartedAt&&now-readStartedAt<=maxWindowMs,"BREED_SOURCE_VALIDITY_WINDOW_EXPIRED");
  const stamp=new Date(Math.max(now,Date.parse(plan.targetRevision)+1)).toISOString();
  const statements=buildCas(plan,readStartedAt,stamp);
  check(new TextEncoder().encode(JSON.stringify(statements)).byteLength<=maxBatchBytes,"BREED_BATCH_TOO_LARGE");
  const result=await ports.executeAtomicD1Batch(statements);
  // Only an explicitly verified rolled-back transaction may be called no-write.
  if(result?.status==="proven_rollback")return {status:"guard_rejected_no_write",verified:0};
  check(result?.status==="committed"&&Array.isArray(result.results)&&result.results.length===statements.length&&
    result.results.every(x=>x.success===true)&&result.results[0]?.results?.length===1&&
    result.results[0].results[0]?.id===plan.profileId&&result.results[0].results[0]?.updated_at===stamp,
    "BREED_BATCH_RESULT_UNVERIFIED_STOP");
  const req=requestSpec(input);
  const post=await target(req,ports.readD1);
  check(post.updated_at===stamp&&post.status===plan.targetStatus&&post.published_at===plan.publishedAt&&plan.changes.every(c=>post[c.column]===c.value),
    "BREED_D1_POSTWRITE_UNVERIFIED_STOP");
  const obs=await observeSource(req,ports);
  check(obs.sourceRevision===plan.sourceRevision&&plan.changes.every(c=>sourceCell(getMapping().get(c.id),obs.properties).value===c.value),
    "BREED_NOTION_POSTWRITE_UNVERIFIED_STOP");
  return {status:"applied_verified",verified:plan.changes.length,excluded:plan.excluded};
}

/** Production integration boundary: accept a real Worker D1Database binding.
 * Worker batch is documented atomic; never substitute sequential REST writes.
 * Errors remain uncertain to the caller unless a binding-specific rollback is
 * independently proved, so a failed return does not cause automatic replay. */
export function breedStructuredWorkerD1Port(db){
  check(db&&typeof db.prepare==="function"&&typeof db.batch==="function","BREED_D1_BINDING_REQUIRED");
  return {
    async readD1({sql,params}){
      const response=await db.prepare(sql).bind(...params).all();
      check(response?.success===true&&Array.isArray(response.results),"BREED_D1_READ_UNVERIFIED");
      return response.results;
    },
    async executeAtomicD1Batch(statements){
      const results=await db.batch(statements.map(s=>db.prepare(s.sql).bind(...s.params)));
      return {status:"committed",results};
    },
  };
}

/** Use a normally authorized Notion client; no Notion mutation endpoint. */
export function breedStructuredNotionReadPort(request){
  check(typeof request==="function","BREED_NOTION_READER_REQUIRED");
  return {
    queryById({sourceId,identityPropertyId,profileId,pageSize}){
      check(sourceId===source.dataSourceId&&identityPropertyId===source.identityPropertyId&&
        Number.isSafeInteger(profileId)&&profileId>0&&pageSize===2,"BREED_NOTION_QUERY_SCOPE_REJECTED");
      return request("/data_sources/"+sourceId+"/query","POST",
        {page_size:2,filter:{property:identityPropertyId,rich_text:{equals:String(profileId)}}});
    },
    getPage(pageId){
      check(uuid.test(pageId),"BREED_NOTION_PAGE_READ_SCOPE_REJECTED");
      return request("/pages/"+pageId,"GET");
    },
  };
}
