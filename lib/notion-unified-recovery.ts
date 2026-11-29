import { decodeBreedCursor, encodeBreedCursor } from "./notion-breed-recovery-cursor.mjs";
import { nonMirroredBreedPredicate } from "./notion-breed-unified-policy.ts";
import { UNIFIED_SYNC_AGENDAS, decideUnifiedField, type FieldIdentity, type UnifiedSyncAgenda } from "./notion-unified-field-sync.ts";
import { readUnifiedFieldState, claimUnifiedRecoveryField, type UnifiedRecoveryCandidate } from "./notion-unified-field-state.ts";
import { profileAuthorityTextFieldAllowed, readProfileAuthorityOwner } from "./notion-profile-authority.ts";
import { recoverDirectoryV2Field, directoryV2RecoveryFields, type NotionDirectorySyncBindings } from "./notion-directory-sync.ts";
import { recoverBreedV2Field, breedV2RecoveryFields, retryBreedV2AdminField, type BreedWorkCopyBindings } from "./notion-breed-workcopy-sync.ts";
import { recoverControlledBreedV2Field, controlledBreedV2RecoveryFields, retryControlledBreedV2AdminField, type ControlledBreedBindings } from "./notion-breed-workcopy-controlled.ts";
import { recoverEventV2Field, syncEventAdminFields, type EventFieldSyncBindings } from "./notion-event-field-sync.ts";
import { EVENT_NOTION_PATHS, type EventNotionField } from "./notion-event-field-contract.ts";
import { recoverEventsHelpV2Field, type NotionEventsHelpSyncBindings } from "./notion-events-help-sync.ts";
import { syncOneAdminHelpRecord } from "./notion-targeted-admin-help.ts";
import { recoverEshopV2Field, runNotionEshopSyncSweep, type NotionEshopSyncBindings, type EshopEventField } from "./notion-eshop-sync.ts";
import { ESHOP_V2_FIELDS } from "./notion-eshop-v2-contract.ts";
import { ORGANIZATION_V2_COLUMNS, ORGANIZATION_LOCATION_V2_COLUMNS } from "./notion-organization-admin-receipts.ts";
import { ADOPTION_V2_FIELDS } from "./notion-adoption-v2-contract.ts";
import { LOST_FOUND_V2_FIELDS } from "./notion-lost-found-v2-contract.ts";
import { HELP_CASE_V2_FIELDS, HELP_CASE_V2_SEO } from "./notion-help-case-v2-contract.ts";

type Bindings=NotionDirectorySyncBindings & BreedWorkCopyBindings & ControlledBreedBindings &
  EventFieldSyncBindings & NotionEventsHelpSyncBindings & NotionEshopSyncBindings & {
    NOTION_UNIFIED_FIELD_SYNC_ENABLED?:string;
    NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED?:string;
  };
type Candidate={agenda:UnifiedSyncAgenda;entity_id:string;notion_page_id:string;field_key:string};
const identity=(row:Candidate):FieldIdentity=>({agenda:row.agenda,entityId:row.entity_id,pageId:row.notion_page_id,field:row.field_key});
const mappingSql:Record<UnifiedSyncAgenda,string>={
  directory:"SELECT directory_profile_id AS id,notion_page_id AS page FROM directory_notion_sync WHERE directory_profile_id>=? ORDER BY directory_profile_id LIMIT 1",
  breeds:"SELECT breed_id AS id,work_notion_page_id AS page FROM breed_notion_workcopy_links WHERE status='ACTIVE' AND breed_id>=? ORDER BY breed_id LIMIT 1",
  events:"SELECT event_id AS id,notion_page_id AS page FROM event_notion_sync WHERE event_id>=? ORDER BY event_id LIMIT 1",
  eshops:"SELECT eshop_id AS id,notion_page_id AS page FROM eshop_notion_sync WHERE eshop_id>=? ORDER BY eshop_id LIMIT 1",
  organizations:"SELECT entity_id AS id,notion_page_id AS page FROM notion_agenda_sync WHERE agenda='organizations' AND entity_id>=? ORDER BY entity_id LIMIT 1",
  adoptions:"SELECT entity_id AS id,notion_page_id AS page FROM notion_agenda_sync WHERE agenda='adoptions' AND entity_id>=? ORDER BY entity_id LIMIT 1",
  "lost-found":"SELECT entity_id AS id,notion_page_id AS page FROM notion_agenda_sync WHERE agenda='lost-found' AND entity_id>=? ORDER BY entity_id LIMIT 1",
  "help-cases":"SELECT entity_id AS id,notion_page_id AS page FROM notion_agenda_sync WHERE agenda='help-cases' AND entity_id>=? ORDER BY entity_id LIMIT 1",
};
async function fields(database:D1Database,agenda:UnifiedSyncAgenda,id:number,v3=false):Promise<string[]>{
  switch(agenda){
    case "directory":return directoryV2RecoveryFields(database,id,v3);
    case "breeds":return [...breedV2RecoveryFields(),...controlledBreedV2RecoveryFields()].sort();
    case "events":return [...EVENT_NOTION_PATHS].sort();
    case "eshops":return Object.keys(ESHOP_V2_FIELDS).sort();
    case "organizations":return [...Object.keys(ORGANIZATION_V2_COLUMNS),...Object.keys(ORGANIZATION_LOCATION_V2_COLUMNS)].sort();
    case "adoptions":return [...Object.keys(ADOPTION_V2_FIELDS),...(v3?["Galéria"]:[])].sort();
    case "lost-found":return Object.keys(LOST_FOUND_V2_FIELDS).sort();
    case "help-cases":return [...Object.keys(HELP_CASE_V2_FIELDS),...Object.keys(HELP_CASE_V2_SEO)].sort();
  }
}
async function observe(database:D1Database,bindings:Bindings,field:FieldIdentity,direction:"observe"|"pull"="observe"){
  const id=Number(field.entityId);
  if(!Number.isSafeInteger(id)||id<1)throw Error("UNIFIED_RECOVERY_ID");
  switch(field.agenda){
    case "directory":return recoverDirectoryV2Field(database,bindings,id,field.pageId,field.field,direction);
    case "breeds":return field.field.startsWith("controlled.")
      ?recoverControlledBreedV2Field(database,bindings,id,field.pageId,field.field.slice(11),direction)
      :recoverBreedV2Field(database,bindings,id,field.pageId,field.field,direction);
    case "events":return recoverEventV2Field(database,bindings,id,field.pageId,field.field,direction);
    case "eshops":return recoverEshopV2Field(database,bindings,id,field.pageId,field.field,direction);
    default:return recoverEventsHelpV2Field(database,bindings,field.agenda,id,field.pageId,field.field,direction);
  }
}
/** A request-local D1 facade: only a single SELECT or read-only table_info
 * is accepted. No run/exec/dump or writable statements, including in batch. */
export function v3PreviewReadOnlyDatabase(db:D1Database):D1Database{
  const statements=new WeakMap<object,D1PreparedStatement>();
  function wrap(statement:D1PreparedStatement):D1PreparedStatement{
    const facade={
      bind:(...args:unknown[])=>wrap(statement.bind(...args)),
      first:(...args:[])=>statement.first(...args),
      all:()=>statement.all(),
      raw:()=>statement.raw(),
      run:()=>{throw Error("V3_PREVIEW_D1_WRITE_FORBIDDEN");},
    } as unknown as D1PreparedStatement;
    statements.set(facade,statement);return facade;
  }
  return {
    prepare(sql:string){
      if(!/^\s*(SELECT\b|PRAGMA\s+table_info\s*\()/i.test(sql)||/;|--|\/\*/.test(sql))
        throw Error("V3_PREVIEW_D1_WRITE_FORBIDDEN");
      return wrap(db.prepare(sql));
    },
    batch(items:D1PreparedStatement[]){
      const raw=items.map(item=>{const statement=statements.get(item);if(!statement)throw Error("V3_PREVIEW_D1_WRITE_FORBIDDEN");return statement;});
      return db.batch(raw);
    },
  } as unknown as D1Database;
}
type PreviewField={field:string;action:"unchanged"|"pull"|"review";reason?:string;wouldClear:boolean};
const previewCode=(error:unknown)=>{
  const message=error instanceof Error?error.message:"";
  const code=message.split(":")[0];
  return /^[A-Z][A-Z0-9_]{1,100}$/.test(code)?code:"OBSERVATION_FAILED";
};
/** Bounded stateless dry run. Explicit agenda, ID/field cursor, stable catalog
 * signature. Results contain no property values or Notion IDs. Observation
 * reuses the normal adapter and pure V3 decision, not the recovery journal.
 * This is NOT apply authorization: each future write re-observes live state. */
export async function previewV3ProfileBatch(input:{
  database:D1Database;bindings:Bindings;agenda:UnifiedSyncAgenda;
  id?:number;offset?:number;catalog?:string;limit?:number;
}){
  const {agenda}=input;
  const id=input.id??0,offset=input.offset??0,limit=input.limit??4;
  if(!UNIFIED_SYNC_AGENDAS.includes(agenda)||!Number.isSafeInteger(id)||id<0||
    !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>4||
    (offset>0&&!input.catalog))throw Error("V3_PREVIEW_CURSOR_INVALID");
  const database=v3PreviewReadOnlyDatabase(input.database);
  const mapping=await database.prepare(mappingSql[agenda]).bind(id).first<{id:number;page:string}>();
  if(!mapping)return {readOnly:true,agenda,done:true,rows:[],next:null};
  if(offset>0&&mapping.id!==id)throw Error("V3_PREVIEW_MAPPING_CHANGED");
  const identity={agenda,entityId:String(mapping.id),pageId:mapping.page,field:""};
  const owner=await readProfileAuthorityOwner(database,identity);
  if(owner!=="notion")return {readOnly:true,agenda,id:mapping.id,owner,done:false,rows:[],next:{id:mapping.id+1,offset:0}};
  const catalog=[...new Set(await fields(database,agenda,mapping.id,true))].filter(field=>profileAuthorityTextFieldAllowed({...identity,field})).sort();
  // A resumed cursor is bound to the exact mapping and field catalog,
  // not merely the numeric ID. No raw property values leave the server.
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([mapping.page,catalog])));
  const signature=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  if(offset>catalog.length||input.catalog&&signature!==input.catalog)throw Error("V3_PREVIEW_CATALOG_CHANGED");
  const rows:PreviewField[]=[];
  let cursor=offset;
  const start=Date.now();
  for(;cursor<catalog.length&&rows.length<limit;cursor++){
    if(rows.length&&Date.now()-start>=12_000)break;
    const key={...identity,field:catalog[cursor]};
    const observations:PreviewField[]=[];
    const sourceBucket=input.bindings.BUCKET;
    // Preview media proofs may HEAD existing objects, never put/delete.
    const bucket=sourceBucket?{head:(key:string)=>sourceBucket.head(key)} as R2Bucket:undefined;
    const bindings:Bindings={...input.bindings,BUCKET:bucket,NOTION_PROFILE_AUTHORITY_MODE:"validated-text",profileAuthorityPreview(row){
      if(JSON.stringify(row.identity)!==JSON.stringify(key))throw Error("V3_PREVIEW_SCOPE_CHANGED");
      observations.push({field:key.field,action:row.action,reason:row.reason,wouldClear:row.wouldClear});
    }};
    try{
      await observe(database,bindings,key);
      if(observations.length!==1)throw Error("V3_PREVIEW_NO_OBSERVATION");
      rows.push(observations[0]);
    }catch(error){rows.push({field:key.field,action:"review",reason:previewCode(error),wouldClear:false});}
  }
  return {readOnly:true,agenda,id:mapping.id,owner,done:false,fieldCount:catalog.length,rows,
    next:cursor<catalog.length?{id:mapping.id,offset:cursor,catalog:signature}:{id:mapping.id+1,offset:0}};
}

async function retryVerifiedAdminEdit(database:D1Database,bindings:Bindings,identity:FieldIdentity){
  if(bindings.NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED!=="true")return false;
  const state=await readUnifiedFieldState(database,identity);
  if(!state||state.status!=="REVIEW"||state.reason!=="RECOVERY_DIRECTION_REQUIRED"||
     !state.baselineVersion||!state.psipediaEdit||state.baseline===undefined||
     state.notion===undefined||state.psipedia===undefined)return false;
  const edit=state.psipediaEdit;
  // A read-only observation never fabricates a human edit. Only the exact
  // current revision-bound receipt may initiate a retry. The target adapter
  // re-observes, re-reserves and verifies the field before/after mutation.
  if(edit.source!=="psipedia"||edit.baselineVersion!==state.baselineVersion||
     JSON.stringify(edit.identity)!==JSON.stringify(identity)||
     JSON.stringify(edit.value)!==JSON.stringify(state.psipedia))return false;
  if(decideUnifiedField({identity,baseline:{value:state.baseline,version:state.baselineVersion},
    notion:{present:true,value:state.notion},psipedia:{present:true,value:state.psipedia},
    psipediaEdit:edit}).action!=="push")return false;
  return pushRecoveryField(database,bindings,identity);
}
async function pushRecoveryField(database:D1Database,bindings:Bindings,identity:FieldIdentity,initial=false){
  if(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")return false;
  if(bindings.NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED!=="true")return false;
  const id=Number(identity.entityId);
  switch(identity.agenda){
    case "events":
      return await syncEventAdminFields({database,bindings,eventId:id,changedFields:[identity.field as EventNotionField]})==="synced";
    case "eshops":{
      const result=await runNotionEshopSyncSweep({database,bindings,targetShopId:id,adminChangedFields:[identity.field as EshopEventField]});
      return result.enabled&&result.schemaReady&&!result.failed&&Boolean(result.pushedToNotion||result.unchanged);
    }
    case "organizations":case "adoptions":case "lost-found":case "help-cases":
      return await syncOneAdminHelpRecord({database,bindings,agenda:identity.agenda,entityId:id,expectedNotionPageId:identity.pageId,changedHelpFields:[identity.field]})==="synced";
    case "directory":
      await recoverDirectoryV2Field(database,bindings,id,identity.pageId,identity.field,"push");return true;
    case "breeds":
      if(identity.field.startsWith("controlled.")){if(initial)await recoverControlledBreedV2Field(database,bindings,id,identity.pageId,identity.field.slice(11),"push");else await retryControlledBreedV2AdminField(database,bindings,id,identity.pageId,identity.field.slice(11));return true;}
      return retryBreedV2AdminField(database,bindings,id,identity.pageId,identity.field);
  }
}
async function recoverOne(database:D1Database,bindings:Bindings,row:Candidate){
  const key=identity(row);
  await observe(database,bindings,key);
  const observed=await readUnifiedFieldState(database,key);
  // Catch missed inbound events only where one current value differs from a
  // verified baseline. The adapter re-observes and reserves before writing.
  // A confirmed blank may be filled from SQL without a fabricated receipt;
  // its scoped marker must survive the adapter's fresh pre-write check.
  // Never fabricate a signed event, resolve a dual edit or erase with blanks.
  if(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
    if(observed?.status==="REVIEW"&&observed.reason==="NOTION_AUTHORITY_PULL_REQUIRED")
      await observe(database,bindings,key,"pull");
    const state=await readUnifiedFieldState(database,key);
    return state?.status==="SYNCED"?"synced":"review";
  }
  if(observed?.status==="REVIEW"&&observed.reason==="INITIAL_FILL_PULL"){
    await observe(database,bindings,key,"pull");
  }else if(observed?.status==="REVIEW"&&(observed.reason==="INITIAL_FILL_PUSH"||observed.reason==="CONFIRMED_BLANK_PUSH")){
    await pushRecoveryField(database,bindings,key,true);
  }else if(observed?.status==="REVIEW"&&observed.reason==="RECOVERY_DIRECTION_REQUIRED"&&
    observed.baselineVersion&&observed.baseline!==undefined&&observed.notion!==undefined&&observed.psipedia!==undefined&&
    decideUnifiedField({identity:key,baseline:{value:observed.baseline,version:observed.baselineVersion},
      notion:{present:true,value:observed.notion},psipedia:{present:true,value:observed.psipedia}}).action==="pull"){
    await observe(database,bindings,key,"pull");
  }else await retryVerifiedAdminEdit(database,bindings,key);
  const state=await readUnifiedFieldState(database,key);
  return state?.status==="SYNCED"?"synced":"review";
}

/** Requeue only transient provider failures, never replay a stored mutation.
 * The existing claimed deadline is the compare-and-swap fence; content,
 * reservation state and manual locks are not modified by this retry. */
async function rescheduleTransientRecovery(database:D1Database,row:Candidate,table:"notion_unified_field_state"|"notion_unified_admin_field_edits",claimedUntil:string,error:unknown){
  if(!(error instanceof Error)||!/^Notion API (429|500|502|503|504|529):/.test(error.message))return;
  const retryAt=new Date(Date.now()+300_000).toISOString();
  await database.prepare("UPDATE "+table+" SET recovery_after=? WHERE agenda=? AND entity_id=? AND notion_page_id=? AND field_key=? AND recovery_after=?")
    .bind(retryAt,row.agenda,row.entity_id,row.notion_page_id,row.field_key,claimedUntil).run();
}

/** Keep permanent policy exclusions out of provider calls. Review state
 * stays visible; if ownership or the mapping changes, the next due check
 * re-evaluates it rather than granting a write from historical metadata. */
async function skipPolicyReview(database:D1Database,row:UnifiedRecoveryCandidate){
  if(row.status!=="REVIEW")return false;
  const key=identity(row);
  if(row.reason==="PROTECTED_FIELD")return !profileAuthorityTextFieldAllowed(key);
  if(row.reason==="LOCKED")return await readProfileAuthorityOwner(database,key)!=="notion";
  return false;
}
async function deferV3Recovery(database:D1Database,row:Candidate,claimedUntil:string,delay:number){
  const retryAt=new Date(Date.now()+delay).toISOString();
  await database.prepare("UPDATE notion_unified_field_state SET recovery_after=? WHERE agenda=? AND entity_id=? AND notion_page_id=? AND field_key=? AND recovery_after=? AND status IN ('PENDING','REVIEW')")
    .bind(retryAt,row.agenda,row.entity_id,row.notion_page_id,row.field_key,claimedUntil).run();
}
const HOUR=3600_000;
/** Existing minute cron. V3 prioritizes due writes with a bounded review
 * slot, skips provider calls for confirmed policy exclusions and defers
 * persistent invalid/locked fields. Legacy V2 keeps its original policy. */
export async function runNotionUnifiedRecoverySweep(input:{database:D1Database;bindings:Bindings;now?:Date}){
  const {database,bindings}=input;
  const result={checked:0,synced:0,review:0,failed:0,seeded:0};
  if(bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true")return result;
  const now=input.now??new Date(), stamp=now.toISOString();
  const next=new Date(now.getTime()+HOUR).toISOString();
  const v3=bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text";
  const retryStarted=Date.now();
  const retryLimit=v3?4:2;
  for(let i=0;i<retryLimit;i++){
    if(v3&&i>0&&Date.now()-retryStarted>=15_000)break;
    const row=await claimUnifiedRecoveryField(database,{
      now,claimedUntil:next,v3,preferReview:v3&&i===1,
      nonMirroredBreedSql:nonMirroredBreedPredicate(),
    });
    if(!row)break;
    result.checked++;
    try{
      if(v3&&await skipPolicyReview(database,row)){
        result.review++;
        await deferV3Recovery(database,row,next,24*HOUR);
        continue;
      }
      const outcome=await recoverOne(database,bindings,row);result[outcome]++;
      if(v3&&outcome==="review"){
        const state=await readUnifiedFieldState(database,identity(row));
        const delay=state?.status==="PENDING"?600_000:
          state?.reason==="PROTECTED_FIELD"||state?.reason==="LOCKED"?24*HOUR:
          state?.reason==="INVALID_NOTION_FIELD"||state?.reason==="MISSING_FIELD"?6*HOUR:HOUR;
        await deferV3Recovery(database,row,next,delay);
      }
    }
    catch(error){
      result.failed++;
      if(v3){
        // A fresh reservation is retried after its existing ten-minute
        // safety window. Provider throttling gets the existing short retry.
        const state=await readUnifiedFieldState(database,identity(row)).catch(()=>null);
        if(state?.status==="PENDING")await deferV3Recovery(database,row,next,600_000).catch(()=>{});
        else if(error instanceof Error&&/LOCKED|AUTHORITY_CHANGED|MAPPING_CHANGED|PROTECTED|ARCHIVED|RECOVERY_SCOPE/.test(error.message))
          await deferV3Recovery(database,row,next,6*HOUR).catch(()=>{});
        else await rescheduleTransientRecovery(database,row,"notion_unified_field_state",next,error).catch(()=>{});
      }
    }
  }
  // Prioritize authenticated edits even when the first direct writeback failed
  // before reserving any field. No stale receipt is replayed as a mutation.
  const receipt = await database.prepare(
    "UPDATE notion_unified_admin_field_edits SET recovery_after=? WHERE rowid=("+
    "SELECT e.rowid FROM notion_unified_admin_field_edits e "+
    "LEFT JOIN notion_unified_field_state s ON s.agenda=e.agenda AND s.entity_id=e.entity_id AND s.notion_page_id=e.notion_page_id AND s.field_key=e.field_key "+
    "WHERE (s.version IS NULL OR (s.status='SYNCED' AND s.baseline_version=e.baseline_version)) "+
    "AND (e.recovery_after IS NULL OR e.recovery_after<=?) "+
    "AND NOT "+nonMirroredBreedPredicate("e.")+" "+
    "AND NOT EXISTS(SELECT 1 FROM notion_unified_manual_fence f WHERE f.agenda=e.agenda AND f.entity_id=e.entity_id) "+
    "ORDER BY e.observed_at,e.agenda,e.entity_id,e.field_key LIMIT 1) "+
    "RETURNING agenda,entity_id,notion_page_id,field_key"
  ).bind(next,stamp).first<Candidate>();
  if(receipt){
    result.checked++;
    try{const outcome=await recoverOne(database,bindings,receipt);result[outcome]++;}
    catch(error){result.failed++;if(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")await rescheduleTransientRecovery(database,receipt,"notion_unified_admin_field_edits",next,error).catch(()=>{});}
  }
  await database.batch(UNIFIED_SYNC_AGENDAS.map(agenda=>database.prepare(
    "INSERT OR IGNORE INTO notion_unified_recovery_cursor(agenda) VALUES(?)").bind(agenda)));
  const cursor=await database.prepare(
    "UPDATE notion_unified_recovery_cursor SET lease_until=?,last_run_at=?,version=version+1 WHERE agenda=("+
    "SELECT agenda FROM notion_unified_recovery_cursor WHERE lease_until IS NULL OR lease_until<=? "+
    "ORDER BY last_run_at,agenda LIMIT 1) RETURNING agenda,entity_id,field_offset,version"
  ).bind(new Date(now.getTime()+600_000).toISOString(),stamp,stamp)
    .first<{agenda:UnifiedSyncAgenda;entity_id:number;field_offset:number;version:number}>();
  if(!cursor)return result;
  let id=cursor.entity_id, offset=cursor.field_offset;
  let breedCatalog:string[]|null=null;
  // Rotate through existing mappings with the same durable per-agenda cursor.
  // A V3 tick may inspect twelve positions, but performs at most three
  // remote field observations here; the existing retry probes are unchanged.
  const started=Date.now();
  let observations=0;
  let decodedBreed=false;
  try{
    breedCatalog=cursor.agenda==="breeds"?await fields(database,"breeds",0):null;
    if(breedCatalog){const decoded=decodeBreedCursor(breedCatalog,id,offset);id=decoded.id;offset=decoded.offset;decodedBreed=true;}
    for(let step=0;step<(v3?12:1)&&observations<(v3?3:1);step++){
      if(v3&&step>0&&Date.now()-started>=15_000)break;
      const mapping=await database.prepare(mappingSql[cursor.agenda]).bind(id).first<{id:number;page:string}>();
      if(!mapping){id=0;offset=0;break;}
      if(id!==mapping.id){id=mapping.id;offset=0;}
      const catalog=breedCatalog??await fields(database,cursor.agenda,id,v3);
      if(offset>=catalog.length){id++;offset=0;continue;}
      const key={agenda:cursor.agenda,entityId:String(id),pageId:mapping.page,field:catalog[offset]};
      const existing=await readUnifiedFieldState(database,key);
      offset++;
      if(!existing||existing.status==="SYNCED"){
        if(v3){
          if(!profileAuthorityTextFieldAllowed(key))continue;
          // All fields on a reviewed/partner-owned profile share its owner.
          // Advance to the next profile without making a provider request.
          if(await readProfileAuthorityOwner(database,key)!=="notion"){id++;offset=0;continue;}
        }
        observations++;
        if(!existing)result.seeded++;
        result.checked++;
        try{const outcome=await recoverOne(database,bindings,{agenda:key.agenda,entity_id:key.entityId,notion_page_id:key.pageId,field_key:key.field});result[outcome]++;}
        catch{result.failed++;}
      }
    }
  }catch{result.failed++;}
  finally{
    await database.prepare("UPDATE notion_unified_recovery_cursor SET entity_id=?,field_offset=?,lease_until=NULL WHERE agenda=? AND version=?")
      .bind(id,breedCatalog&&decodedBreed?encodeBreedCursor(breedCatalog,offset):offset,cursor.agenda,cursor.version).run();
  }
  return result;
}
