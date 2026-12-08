/**
 * Temporary approved one-shot bridge, not a synchronization mechanism.
 * The manifest expires after the reviewed exact scheduled tick.
 * There is no request endpoint, stored queue item, or additional Cron.
 */
import deployedRequest from "./notion-breed-structured-one-shot-request.json" with {type:"json"};
import {breedStructuredWorkerD1Port,breedStructuredNotionReadPort,executeBreedStructuredRepair,
  planBreedStructuredRepair,supportedBreedStructuredFields} from "../scripts/notion-breed-structured-reconcile-once.mjs";

const minuteCron="* * * * *";
const maxLateness=45_000;
const maxFields=39;
const requestIdPattern=/^breed-restore-[a-z0-9-]{8,48}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha=/^[a-f0-9]{64}$/;
const fields=new Set(supportedBreedStructuredFields);
const nowDefault=()=>Date.now();
const permit=(value)=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(value)&&new Date(value).toISOString()===value;
const safeBlockedReasons=new Set(["BREED_TARGET_HAS_ACTIVE_SYNC","BREED_CANONICAL_CHILD_ROW_MISSING","BREED_TARGET_OR_REGISTRY_UNVERIFIED",
  "BREED_NOTION_ID_NOT_UNIQUE","BREED_SOURCE_CHANGED_DURING_READ","BREED_PUBLISHED_TIMESTAMP_UNVERIFIED",
  "BREED_SOURCE_VALIDITY_WINDOW_EXPIRED","BREED_BATCH_TOO_LARGE","BREED_TARGET_OR_REGISTRY_UNVERIFIED"]);
const scopeKeys=new Set(["id","action","scheduledAt","profileId","pageId","fields","mode","approvedDigest"]);

function readRequest(raw){
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||!Object.keys(raw).every(k=>scopeKeys.has(k))||
    !requestIdPattern.test(raw.id)||!permit(raw.scheduledAt)||!Number.isSafeInteger(raw.profileId)||raw.profileId<1||
    (raw.pageId!==undefined&&!uuid.test(raw.pageId))||!Array.isArray(raw.fields)||!raw.fields.length||raw.fields.length>maxFields||
    new Set(raw.fields).size!==raw.fields.length||!raw.fields.every(f=>fields.has(f))||
    (raw.mode!==undefined&&raw.mode!=="fill_missing"&&raw.mode!=="reconcile_exact"))
    return null;
  if(raw.action==="plan"&&(!uuid.test(raw.pageId)||Object.hasOwn(raw,"approvedDigest")))return null;
  if(raw.action==="apply"&&!sha.test(raw.approvedDigest??""))return null;
  if(raw.action!=="plan"&&raw.action!=="apply")return null;
  return raw;
}
function slot(request,controller,now){
  if(!request||controller?.cron!==minuteCron||!Number.isSafeInteger(controller.scheduledTime)||!Number.isSafeInteger(now))return null;
  const scheduledAt=Date.parse(request.scheduledAt);
  const deadline=scheduledAt+maxLateness;
  return controller.scheduledTime===scheduledAt&&now>=scheduledAt&&now<deadline?deadline:null;
}

/** Cheap outer gate; no DB or Notion activity outside the exact approved tick. */
export function dueBreedStructuredOneShot(controller,now=Date.now(),manifest=deployedRequest){
  try{return slot(readRequest(manifest),controller,now)!==null;}catch{return false;}
}

/** Not an authorization endpoint. Only worker/index's existing cron may invoke
 * this with a protected deployment manifest and real internal bindings. */
export async function runBreedStructuredOneShot({controller,database,requestNotion,now=nowDefault,manifest=deployedRequest}){
  let request, deadline;
  try{
    request=readRequest(manifest);
    deadline=slot(request,controller,now());
  }catch{return {status:"not_due",verified:0};}
  if(deadline===null)return {status:"not_due",verified:0};
  const action=request.action;
  const output={requestId:request.id,action,verified:0};

  let dispatched=false;
  try{
    const d1=breedStructuredWorkerD1Port(database);
    // No internal Notion identifiers in a public operation manifest. The
    // approved digest binds the resolved ID and both fresh source/target revisions.
    let pageId=request.pageId;
    if(pageId===undefined){
      const ids=await d1.readD1({sql:"SELECT notion_page_id FROM notion_profile_v4_identity_links WHERE agenda='breeds' AND profile_id=? LIMIT 2",params:[request.profileId]});
      if(ids.length!==1||!uuid.test(ids[0]?.notion_page_id))throw Error("BREED_TARGET_OR_REGISTRY_UNVERIFIED");
      pageId=ids[0].notion_page_id;
    }
    const input={profileId:request.profileId,pageId,fields:request.fields,mode:request.mode??"fill_missing"};
    const ports={...d1,...breedStructuredNotionReadPort(requestNotion),now,
      executeAtomicD1Batch:async statements=>{
        // Prevent a late or stale invocation from writing even if reads were
        // admitted in time. Ordinary Notion pause flags are intentionally not
        // read or changed; synchronization queue conflicts are checked by CAS.
        if(slot(request,controller,now())!==deadline)throw Error("BREED_ONE_SHOT_EXPIRED_BEFORE_WRITE");
        dispatched=true;
        return d1.executeAtomicD1Batch(statements);
      }
    };
    if(action==="plan"){
      const result=await planBreedStructuredRepair(input,ports);
      if(slot(request,controller,now())!==deadline)return {...output,status:"expired_no_write"};
      // Only counters and opaque exact-plan digest. Never log page/profile IDs,
      // individual field data, source content or provider responses.
      return {...output,status:"plan_ready",digest:result.digest,
        eligible:result.plan.changes.length,unchanged:result.plan.unchanged.length,excluded:result.plan.excluded.length};
    }
    const result=await executeBreedStructuredRepair(input,{approvedDigest:request.approvedDigest,ports});
    return {...output,status:result.status,verified:result.verified};
  }catch(e){
    // No reruns from this bridge. Once dispatched, do not claim a rollback
    // based on an exception or return a raw provider payload.
    return {...output,status:dispatched?"write_outcome_requires_independent_check":
      e?.message==="BREED_ONE_SHOT_EXPIRED_BEFORE_WRITE"?"expired_no_write":"blocked_no_write",
      ...(!dispatched&&safeBlockedReasons.has(e?.message)?{code:e.message}:{})};
  }
}
