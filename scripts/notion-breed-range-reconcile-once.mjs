import {createHash} from "node:crypto";
import {appendFileSync,readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {loadContract,scanNotion} from "./notion-profile-one-time-content-import.mjs";

const fields = Object.freeze({
  height: ["heightMinCm", "heightMaxCm", "height_min_cm", "height_max_cm", 8, 130],
  weight: ["weightMinKg", "weightMaxKg", "weight_min_kg", "weight_max_kg", .5, 150],
  lifespan: ["lifespanMinYears", "lifespanMaxYears", "lifespan_min_years", "lifespan_max_years", 3, 30],
});
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const iso = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s));
const check = (v,code) => {if (!v) throw Error(code);};
const own = (o,k) => Object.hasOwn(o,k);
const normalized = id => typeof id==="string" ? decodeURIComponent(id) : "";
const prop = (page,id) => Object.values(page.properties).find(p=>normalized(p.id)===normalized(id));
const writeLimit = 19;
const pilotFile = "../.github/operations/psipedia-breed-weights-pilot-20261208.json";
const pilotDigest = "d7991af826cb1b1cd6f96ac11647ea967151b7570ee5ce1c3bad519addf4529a";
export function verifyPilotRequest({env,bytes,now=Date.now()}) {
  check(env.GITHUB_EVENT_NAME==="push"&&env.GITHUB_REF==="refs/heads/main"&&
    env.GITHUB_REPOSITORY==="investradarsk/psipedia-sk","PILOT_PRODUCTION_MAIN_ONLY");
  check(env.GITHUB_RUN_ATTEMPT==="1","PILOT_RERUN_BLOCKED");
  check(Buffer.isBuffer(bytes)&&createHash("sha256").update(bytes).digest("hex")===pilotDigest,"PILOT_REQUEST_UNVERIFIED");
  const marker=JSON.parse(bytes.toString("utf8"));
  check(marker.request==="psipedia-breed-weights-pilot-20261208"&&marker.source==="notion"&&
    marker.kind==="weight"&&marker.limit===10&&marker.backupWorkflowRun===48157095606&&
    Number.isFinite(now)&&now<Date.parse(marker.expiresAt),"PILOT_REQUEST_EXPIRED");
  return {kind:marker.kind,limit:marker.limit};
}

export function makePlan({kind,limit,snapshots,pages,agenda}) {
  check(own(fields,kind),"INVALID_RANGE_KIND");
  check(Number.isSafeInteger(limit)&&limit>0&&limit<=writeLimit,"INVALID_BATCH_LIMIT");
  const [minKey,maxKey,lowCol,highCol,lower,upper] = fields[kind];
  const find = (key,column) => {
    const found = agenda.fields.find(m=>m.adminFieldId==="breeds.controlled."+key);
    check(found?.actualType==="number"&&found.field.sql.table==="breed_public_facts"&&found.field.sql.column===column,"RANGE_MAPPING_MISMATCH");
    return found.notionPropertyId;
  };
  const lowId = find(minKey,lowCol), highId = find(maxKey,highCol);
  const byPage = new Map(), idCounts = new Map();
  for (const p of pages) {
    if(p.archived||p.in_trash||!uuid.test(p.id)||p.parent?.data_source_id!==agenda.dataSourceId) continue;
    const owner=prop(p,agenda.identityPropertyId);
    if(owner?.type!=="rich_text"||!Array.isArray(owner.rich_text)) continue;
    const id=owner.rich_text.map(t=>t.plain_text??t.text?.content??"").join("").trim();
    if(!/^[1-9]\d*$/.test(id)||!Number.isSafeInteger(Number(id))) continue;
    check(!byPage.has(p.id.toLowerCase()),"DUPLICATE_PAGE");
    byPage.set(p.id.toLowerCase(),{p,id:Number(id)});
    idCounts.set(Number(id),(idCounts.get(Number(id))??0)+1);
  }
  const eligible=[];
  const seen=new Set();
  for(const s of snapshots){
    check(Number.isSafeInteger(s.id)&&s.id>0&&!seen.has(s.id),"INVALID_D1_IDENTITY");
    seen.add(s.id);
    // Missing row properties are not the same as SQL NULL.
    if(s[lowCol]!==null||s[highCol]!==null||s.status!=="published"||s.busy!==0||s.deleted!==0||
       !uuid.test(s.page)||!iso(s.rev)||idCounts.get(s.id)!==1) continue;
    const linked=byPage.get(s.page.toLowerCase());
    if(!linked||linked.id!==s.id||!iso(linked.p.last_edited_time)) continue;
    const a=prop(linked.p,lowId),b=prop(linked.p,highId),min=a?.number,max=b?.number;
    if(a?.type!=="number"||b?.type!=="number"||!Number.isFinite(min)||!Number.isFinite(max)||min<lower||max<min||max>upper) continue;
    eligible.push([s.id,s.page.toLowerCase(),s.rev,min,max,linked.p.last_edited_time]);
  }
  eligible.sort((a,b)=>a[0]-b[0]);
  const entries=eligible.slice(0,limit);
  const digest=createHash("sha256").update(JSON.stringify({version:1,kind,limit,entries})).digest("hex");
  return {kind,limit,entries,eligible:eligible.length,digest};
}

export const snapshotSql = `SELECT b.id,l.notion_page_id AS page,b.updated_at AS rev,b.status,
 f.height_min_cm,f.height_max_cm,f.weight_min_kg,f.weight_max_kg,f.lifespan_min_years,f.lifespan_max_years,
 EXISTS(SELECT 1 FROM admin_record_tombstones t WHERE t.kind='breeds' AND t.record_id=b.id) AS deleted,
 EXISTS(SELECT 1 FROM notion_webhook_inbox q WHERE (q.page_id=l.notion_page_id AND q.status IN ('PENDING','PROCESSING'))
 OR q.page_id='v4-admin:breeds:'||b.id) AS busy
 FROM managed_breeds b JOIN notion_profile_v4_identity_links l ON l.agenda='breeds' AND l.profile_id=b.id
 JOIN breed_public_facts f ON f.breed_id=b.id ORDER BY b.id`;

export function command(plan) {
  check(own(fields,plan.kind)&&plan.entries.length>0&&plan.entries.length<=writeLimit,"INVALID_WRITE_PLAN");
  const [,,low,high,min,max]=fields[plan.kind];
  const vars=plan.entries.map(()=>"(?, ?, ?, ?, ?)").join(",");
  return {
    params:plan.entries.flatMap(row=>row.slice(0,5).map(String)),
    sql:`WITH incoming(id,page,rev,lower,upper) AS (VALUES ${vars})
    UPDATE breed_public_facts AS f
    SET ${low}=(SELECT lower FROM incoming WHERE CAST(id AS INTEGER)=f.breed_id),
        ${high}=(SELECT upper FROM incoming WHERE CAST(id AS INTEGER)=f.breed_id)
    WHERE f.${low} IS NULL AND f.${high} IS NULL AND EXISTS (
      SELECT 1 FROM incoming i
      JOIN managed_breeds b ON b.id=CAST(i.id AS INTEGER)
      JOIN notion_profile_v4_identity_links l ON l.agenda='breeds' AND l.profile_id=b.id AND l.notion_page_id=i.page
      WHERE b.id=f.breed_id AND b.status='published' AND b.updated_at=i.rev
        AND CAST(i.lower AS REAL) BETWEEN ${min} AND ${max}
        AND CAST(i.upper AS REAL) BETWEEN CAST(i.lower AS REAL) AND ${max}
        AND NOT EXISTS (SELECT 1 FROM admin_record_tombstones WHERE kind='breeds' AND record_id=b.id)
        AND NOT EXISTS (SELECT 1 FROM notion_webhook_inbox q WHERE
          (q.page_id=i.page AND q.status IN ('PENDING','PROCESSING')) OR q.page_id='v4-admin:breeds:'||b.id)
    ) RETURNING breed_id,${low},${high}`,
  };
}

export async function reconcile({mode,kind,limit,digest,agenda,notion,d1}) {
  check(mode==="plan"||mode==="apply","INVALID_MODE");
  const read=async()=>{const pages=await notion();return makePlan({kind,limit,agenda,pages,snapshots:await d1({sql:snapshotSql})});};
  const first=await read();
  if(mode==="plan")return {eligible:first.eligible,selected:first.entries.length,digest:first.digest,verified:0,skipped:0};
  check(/^[0-9a-f]{64}$/.test(digest)&&first.digest===digest,"PLAN_CHANGED_OR_NOT_APPROVED");
  if(!first.entries.length)return {eligible:0,selected:0,digest,verified:0,skipped:0};
  const current=await read();
  check(current.digest===digest,"PLAN_CHANGED_BEFORE_WRITE");
  const result=await d1(command(current),{write:true});
  const byId=new Map(current.entries.map(e=>[e[0],e]));
  const [,,low,high]=fields[kind];
  const ids=result.map(row=>row.breed_id);
  check(new Set(ids).size===ids.length&&result.every(row=>{
    const expected=byId.get(row.breed_id);
    return expected&&row[low]===expected[3]&&row[high]===expected[4];
  }),"WRITE_CONFIRMATION_INVALID");
  const final=new Map((await d1({sql:snapshotSql})).map(row=>[row.id,row]));
  check(ids.every(id=>{
    const row=final.get(id),expected=byId.get(id);
    return row?.page.toLowerCase()===expected[1]&&row[low]===expected[3]&&row[high]===expected[4];
  }),"POST_WRITE_MISMATCH");
  return {eligible:current.eligible,selected:current.entries.length,digest,verified:ids.length,skipped:current.entries.length-ids.length};
}

export async function runWeightPilot({pilot,agenda,notion,d1}) {
  check(pilot?.kind==="weight"&&pilot?.limit===10,"INVALID_PILOT_SCOPE");
  const args={kind:"weight",limit:10,agenda,notion,d1};
  const plan=await reconcile({...args,mode:"plan"});
  if(!plan.selected)return plan;
  // Re-run the existing guarded apply with the exact plan digest, then the
  // existing final independent D1 readback. Never retry a write.
  return reconcile({...args,mode:"apply",digest:plan.digest});
}

async function main(){
  const env=process.env;
  const pilot=env.GITHUB_EVENT_NAME==="push"
    ?verifyPilotRequest({env,bytes:readFileSync(new URL(pilotFile,import.meta.url))}):null;
  check((env.GITHUB_EVENT_NAME==="workflow_dispatch"||pilot)&&env.GITHUB_REF==="refs/heads/main"&&
    env.GITHUB_REPOSITORY==="investradarsk/psipedia-sk","MANUAL_MAIN_ONLY");
  const cfg=JSON.parse(readFileSync(new URL("../config/cloudflare-resources.json",import.meta.url),"utf8"));
  check(cfg.d1?.database_name==="psipedia-sk-db"&&uuid.test(cfg.d1.database_id)&&/^[0-9a-f]{32}$/i.test(cfg.account_id),"INVALID_D1_CONFIG");
  const nt=[...new Set([process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  const ct=process.env.CLOUDFLARE_API_TOKEN;
  check(nt.length&&ct,"MISSING_EXISTING_SECRETS");
  const mode=pilot?"pilot":(env.RECONCILE_MODE||"plan"),kind=pilot?.kind??(env.RECONCILE_KIND||"weight");
  const limit=pilot?.limit??Number(env.RECONCILE_LIMIT||"10"),digest=env.RECONCILE_CONFIRM_DIGEST||"";
  const agenda=loadContract().breeds;
  const endpoint=`https://api.cloudflare.com/client/v4/accounts/${cfg.account_id}/d1/database/${cfg.d1.database_id}/query`;
  const d1=async (body,{write=false}={})=>{
    if(write)check(mode==="apply"||pilot,"WRITE_NOT_ALLOWED");
    try {
      const r=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+ct,"Content-Type":"application/json"},
        body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(60000)});
      const j=await r.json();
      check(r.ok&&j.success&&j.result?.length===1&&j.result[0].success&&Array.isArray(j.result[0].results),"D1_RESULT_INVALID");
      return j.result[0].results;
    } catch {throw Error(write?"D1_WRITE_RESULT_UNKNOWN_NO_RETRY":"D1_READ_FAILED");}
  };
  let result;
  try {
    const input={agenda,notion:()=>scanNotion(agenda,nt),d1};
    result=pilot?await runWeightPilot({...input,pilot}):await reconcile({...input,mode,kind,limit,digest});
  }
  catch(e) {throw Error(/^[A-Z_\d]{3,80}$/.test(e?.message)?e.message:"RECONCILE_FAILED");}
  const out=JSON.stringify({mode,kind,...result});
  console.log("BREED_RANGE_RECONCILE "+out);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"### Guarded Notion → Admin breed ranges\n\n`"+out+"`\n");
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(e=>{console.error(/^[A-Z_\d]{3,80}$/.test(e?.message)?e.message:"RECONCILE_FAILED");process.exitCode=1;});
