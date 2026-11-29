import { prepareGoogleSourceGeoInvalidation, reconcileGeoAfterSourceMutation } from "./geo-store";
import { prepareProfileMedia, profileMediaSourceAlias, requireProfileMediaProof, type VerifiedProfileMedia } from "./notion-profile-owned-media.ts";
import { isAdminNotionSyncLocked, partnerReviewOwnerSql } from "./admin-notion-review-lock";
import type { DogEvent } from "./events.ts";
import { eventTypes, slovakRegions } from "./events.ts";
import { getManagedEventById, updateManagedEvent, nextManagedEventUpdatedAt } from "./event-store.ts";
import { readProfileFieldBaseline } from "./notion-profile-field-baseline.ts";
import { reserveUnifiedField, confirmUnifiedField, assertUnifiedReservationCurrent, type FieldReservation } from "./notion-unified-field-transfer.ts";
import type { FieldIdentity, FieldObservation } from "./notion-unified-field-sync.ts";
import { readUnifiedAdminEdit } from "./notion-unified-admin-edits.ts";
import { loadNotionBulkEvents } from "./notion-bulk-sources.ts";
import { hasCurrentGooglePlace } from "./notion-events-help-adapters.ts";
import { notionRequest } from "./notion-sync-shared.ts";
import { notionPageBelongsToDataSource, type NotionOwnedPage } from "./notion-sync-page-ownership.ts";
import { sameNotionProperty } from "./notion-selective-property-patch.ts";
import {
  EVENT_NOTION_FIELDS, EVENT_NOTION_PATHS, EVENT_LOCATION_PATHS, EVENT_CONTACT_BACKFILL_PATHS,
  eventChangedNotionFields, eventReadNotionProperty, eventEmpty,
  eventValidateURL, eventGetPath, type EventNotionField,
} from "./notion-event-field-contract.ts";

export type EventFieldSyncBindings = {
  BUCKET?: R2Bucket;
  NOTION_PROFILE_AUTHORITY_MODE?: string;
  NOTION_API_TOKEN?: string;
  NOTION_EVENTS_DATA_SOURCE_ID?: string;
  NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED?: string;
  NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED?: string;
  /** Pilot only. Do not enable before the reviewed field-state migration and recovery. */
  NOTION_UNIFIED_FIELD_SYNC_ENABLED?: string;
};
type Page=NotionOwnedPage & {properties?:Record<string,unknown>;last_edited_time?:string};
type SyncStatus="disabled"|"unlinked"|"synced"|"pending";
type Source=Awaited<ReturnType<typeof loadNotionBulkEvents>>[number];
const SYSTEM_ACTOR="notion-event-field-sync@psipedia.sk";
const SCALARS:Partial<Record<EventNotionField,string>>={
  title:"title",eventType:"event_type",startDate:"start_date",startTime:"start_time",
  endDate:"end_date",endTime:"end_time",organizer:"organizer",
  excerpt:"excerpt",description:"description",practicalInfo:"practical_info",
  contactPhone:"contact_phone",contactEmail:"contact_email",admissionFee:"admission_fee",
  websiteUrl:"website_url",registrationUrl:"registration_url",
  imageAlt:"image_alt",internalNotes:"internal_notes",
  venue:"venue",city:"city",region:"region",address:"address",
};
const SEO:Partial<Record<EventNotionField,string>>={
  "seo.title":"title","seo.description":"description","seo.focusKeyword":"focusKeyword",
  "seo.canonicalUrl":"canonicalUrl","seo.noindex":"noindex","seo.ogTitle":"ogTitle",
  "seo.ogDescription":"ogDescription","seo.ogImage":"ogImage",
};
function available(bindings:EventFieldSyncBindings){
  return bindings.NOTION_EVENTS_HELP_BIDIRECTIONAL_SYNC_ENABLED==="true" &&
    Boolean(bindings.NOTION_API_TOKEN?.trim()) &&
    Boolean(bindings.NOTION_EVENTS_DATA_SOURCE_ID?.trim());
}
function verifyIdentity(page:Page, source:Source, bindings:EventFieldSyncBindings){
  if(!notionPageBelongsToDataSource(page,bindings.NOTION_EVENTS_DATA_SOURCE_ID!))
    throw Error("EVENT_NOTION_SOURCE_MISMATCH");
  if(eventReadNotionProperty(page.properties?.["Psipedia ID"])!==source.id)
    throw Error("EVENT_NOTION_ID_MISMATCH");
  const remoteURL=eventReadNotionProperty(page.properties?.["URL Psipedia"]);
  if(remoteURL!==source.url) throw Error("EVENT_NOTION_URL_MISMATCH");
}
async function loadSource(db:D1Database,id:number):Promise<Source>{
  const source=(await loadNotionBulkEvents(db,id)).find(v=>v.id===String(id));
  if(!source)throw Error("EVENT_CANONICAL_NOT_FOUND");
  return source;
}
async function getMapping(db:D1Database,id:number){
  return db.prepare("SELECT notion_page_id FROM event_notion_sync WHERE event_id=? LIMIT 1")
    .bind(id).first<{notion_page_id:string}>();
}
async function confirmMapping(db:D1Database,pageId:string,id:number){
  const mapping=await getMapping(db,id);
  if(!mapping?.notion_page_id || mapping.notion_page_id!==pageId)throw Error("EVENT_NOTION_MAPPING_INVALID");
  const collision=await db.prepare(
    "SELECT event_id FROM event_notion_sync WHERE notion_page_id=? AND event_id<>? LIMIT 1",
  ).bind(pageId,id).first<{event_id:number}>();
  if(collision)throw Error("EVENT_NOTION_MAPPING_COLLISION");
}
function valueFromPage(raw:unknown,field:EventNotionField):string|boolean|null{
  const value=eventReadNotionProperty(raw);
  if(field==="seo.noindex")return typeof value==="boolean"?value:null;
  return typeof value==="string"?value:null;
}
function pilotEnabled(bindings: EventFieldSyncBindings) {
  if(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED!=="true")throw Error("PROFILE_AUTHORITY_REQUIRES_V2");
  return bindings.NOTION_UNIFIED_FIELD_SYNC_ENABLED === "true";
}
function eventObservation(value: unknown, present: boolean, field: EventNotionField): FieldObservation {
  if (!present || value === undefined) return { present: false };
  if (field === "seo.noindex") return typeof value === "boolean"
    ? { present: true, value } : { present: false };
  if (value === null) return { present: true, value: "" };
  return typeof value === "string" ? { present: true, value: value.trim() } : { present: false };
}
async function observePilotField(db: D1Database, bindings: EventFieldSyncBindings,
  id: number, pageId: string, field: EventNotionField) {
  const before = await getManagedEventById(id);
  if (!before) throw Error("EVENT_CANONICAL_MISSING");
  if(bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&EVENT_LOCATION_PATHS.has(field)){
    const manual=await db.prepare("SELECT 1 AS locked FROM geo_points WHERE managed_event_id=? AND manual_override=1").bind(id).first();
    if(manual||await hasCurrentGooglePlace(db,"MANAGED_EVENT",id))throw Error("EVENT_V2_LOCATION_PROTECTED");
  }
  if (await isAdminNotionSyncLocked(db, "events", id)) throw Error("EVENT_SYNC_LOCKED");
  await confirmMapping(db, pageId, id);
  const source = await loadSource(db, id);
  const page = await notionRequest<Page>(bindings, "/pages/" + encodeURIComponent(pageId));
  if (page.id !== pageId) throw Error("EVENT_NOTION_PAGE_MISMATCH");
  verifyIdentity(page, source, bindings);
  const after = await getManagedEventById(id);
  if (!after || before.updatedAt !== after.updatedAt) throw Error("EVENT_FIELD_CONCURRENT_UPDATE");
  const name = EVENT_NOTION_FIELDS[field];
  const notion=eventObservation(valueFromPage(page.properties?.[name],field),Object.hasOwn(page.properties??{},name),field);
  const canonical=source.properties[name];
  const logical=bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&field==="imageUrl"&&notion.present?await profileMediaSourceAlias("events",canonical,notion.value,bindings.BUCKET):canonical;
  return {page,revision:before.updatedAt,canonical,notion,psipedia:eventObservation(logical,Object.hasOwn(source.properties,name),field)};
}
async function reservePilotField(db: D1Database, bindings: EventFieldSyncBindings,
  id: number, pageId: string, field: EventNotionField, direction: "pull" | "push" | "observe") {
  const observation = await observePilotField(db, bindings, id, pageId, field);
  const mapping = await db.prepare(
    "SELECT content_hash FROM event_notion_sync WHERE event_id=? AND notion_page_id=? LIMIT 1",
  ).bind(id, pageId).first<{content_hash:string}>();
  if (!mapping) throw Error("EVENT_NOTION_MAPPING_INVALID");
  // V3 uses fresh validated provider observations; V2 still needs history.
  const authority = bindings.NOTION_PROFILE_AUTHORITY_MODE === "validated-text";
  const snapshot = authority ? null : await readProfileFieldBaseline({
    database: db, agenda: "events", entityId: id, pageId, expectedHash: mapping.content_hash,
  });
  const name = EVENT_NOTION_FIELDS[field];
  const historical = eventObservation(snapshot?.[name], !!snapshot && Object.hasOwn(snapshot, name), field);
  const identity: FieldIdentity = { agenda: "events", entityId: String(id), pageId, field };
  const receipt = authority ? undefined : await readUnifiedAdminEdit(db, identity, observation.revision);
  const rawReceipt = receipt?.value;
  const normalizedReceipt = receipt && eventObservation(
    field === "seo.noindex" && (rawReceipt === 0 || rawReceipt === 1) ? rawReceipt === 1 : rawReceipt,
    true, field,
  );
  const psipediaEdit = receipt && normalizedReceipt?.present
    ? { ...receipt, value: normalizedReceipt.value } : undefined;
  const reservation = await reserveUnifiedField({
    database: db, identity, psipediaEdit,
    authorityBindings: bindings, authorityProperty: observation.page.properties?.[name],
    historicalBaseline: historical.present ? { value: historical.value, version: mapping.content_hash } : null,
    notion: observation.notion, psipedia: observation.psipedia, direction,
  });
  return { ...observation, reservation };
}
async function confirmPilotField(db: D1Database, bindings: EventFieldSyncBindings,
  id: number, pageId: string, field: EventNotionField, reservation: FieldReservation) {
  const fresh = await observePilotField(db, bindings, id, pageId, field);
  await confirmUnifiedField(db, reservation, fresh.notion, fresh.psipedia);
}
function encodeValue(value:unknown,raw:unknown):Record<string,unknown>{
  if(!raw || typeof raw!=="object")throw Error("EVENT_NOTION_PROPERTY_MISSING");
  const prop=raw as Record<string,unknown>;
  const type=typeof prop.type==="string"?prop.type:Object.keys(prop)
    .find(v=>["rich_text","title","url","email","phone_number","date","checkbox","select"].includes(v));
  const text=value==null?"":String(value);
  if(type==="checkbox")return {checkbox:value===true};
  if(type==="date")return {date:text?{start:text}:null};
  if(type==="url")return {url:text||null};
  if(type==="email")return {email:text||null};
  if(type==="phone_number")return {phone_number:text||null};
  if(type==="select")return {select:text?{name:text}:null};
  if(type==="rich_text" || type==="title"){
    if(text.length>50000)throw Error("EVENT_NOTION_TEXT_TOO_LONG");
    const rich_text=[];
    for(let start=0;start<text.length;start+=1700){
      rich_text.push({type:"text",text:{content:text.slice(start,start+1700)}});
    }
    return {[type]:rich_text};
  }
  throw Error("EVENT_NOTION_UNSUPPORTED_PROPERTY_TYPE");
}
async function patchNotion(bindings:EventFieldSyncBindings,pageId:string,
  properties:Record<string,unknown>):Promise<Page>{
  return notionRequest<Page>(bindings,"/pages/"+encodeURIComponent(pageId),{
    method:"PATCH",body:JSON.stringify({properties}),
  });
}
function validate(path:EventNotionField,value:string|boolean,live:DogEvent){
  if(path==="seo.noindex"){
    if(typeof value!=="boolean")throw Error("CHECKBOX_INVALID");
    return;
  }
  if(typeof value!=="string")throw Error("TEXT_EXPECTED");
  // Explicit signed empty edits clear optional values; essential identity remains.
  if(!value.trim()){
    if(path==="title" || path==="eventType")throw Error("EVENT_REQUIRED_FIELD");
    return;
  }
  if(value.length>60000)throw Error("VALUE_TOO_LONG");
  if(path==="imageAlt" && value.length>500)throw Error("IMAGE_ALT_TOO_LONG");
  if(path==="internalNotes" && value.length>20000)throw Error("INTERNAL_NOTES_TOO_LONG");
  if(path==="contactPhone" && value.length>80)throw Error("PHONE_TOO_LONG");
  if(path==="admissionFee" && value.length>160)throw Error("ADMISSION_TOO_LONG");
  if(path==="contactEmail" &&
    (value.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))
    throw Error("EMAIL_INVALID");
  if(["registrationUrl","websiteUrl","imageUrl","seo.canonicalUrl","seo.ogImage"].includes(path))
    eventValidateURL(value);
  if(path==="title" && !value.trim())throw Error("TITLE_REQUIRED");
  if(path==="eventType" && !(eventTypes as readonly string[]).includes(value))
    throw Error("EVENT_TYPE_INVALID");
  if(path==="region" && !(slovakRegions as readonly string[]).includes(value))
    throw Error("REGION_INVALID");
  if(path==="startDate" || path==="endDate"){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(Date.parse(value+"T12:00:00Z")))throw Error("DATE_INVALID");
    if(path==="startDate" && live.endDate && live.endDate<value)
      throw Error("DATE_AFTER_END");
    if(path==="endDate" && live.startDate>value)
      throw Error("DATE_BEFORE_START");
  }
  if(["startTime","endTime"].includes(path) &&
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error("TIME_INVALID");
}
async function saveField(db:D1Database,id:number,path:EventNotionField,value:string|boolean,expectedRevision?:string,reservation?:FieldReservation,proof?:VerifiedProfileMedia){
  const live=await getManagedEventById(id);
  if(!live)throw Error("EVENT_CANONICAL_MISSING");
  if(expectedRevision!==undefined && live.updatedAt!==expectedRevision)throw Error("EVENT_FIELD_CONCURRENT_UPDATE");
  if(await isAdminNotionSyncLocked(db,"events",id))throw Error("EVENT_SYNC_LOCKED");
  validate(path,value,live);
  if (path === "imageUrl"&&!reservation?.profileAuthority) {
    if(typeof value!=="string")throw Error("TEXT_EXPECTED");
    // A blank Notion URL is not proof that the owner deleted an Admin-uploaded file.
    if (!value.trim()) return false;
    // Notion keeps an absolute URL, while Psipedia stores its own media paths.
    const normalized = value.startsWith("https://psipedia.sk/")
      ? value.slice("https://psipedia.sk".length)
      : value;
    if (normalized === live.imageUrl) return false;
    const saved = await updateManagedEvent(id, {
      ...live,
      imageUrl: normalized,
      imageKey: null,
      thumbnailImageDisplay: null,
      detailImageDisplay: null,
    }, SYSTEM_ACTOR, live);
    if (!saved) throw Error("EVENT_IMAGE_URL_WRITE_FAILED");
    return true;
  }
  const geo=EVENT_LOCATION_PATHS.has(path);
  if(geo&&!reservation?.profileAuthority){
    // Never bypass the managed GEO invalidation and Google Place protection.
    if(await hasCurrentGooglePlace(db,"MANAGED_EVENT",id))
      throw Error("GOOGLE_PLACE_LOCATION_LOCKED");
    if(eventGetPath(live as unknown as Record<string,unknown>,path)===value)return false;
    const next={...live,[path]:value} as DogEvent;
    const saved=await updateManagedEvent(id,next,SYSTEM_ACTOR,live);
    if(!saved)throw Error("EVENT_LOCATION_WRITE_FAILED");
    return true;
  }
  const owned=path==="imageUrl"&&reservation?.profileAuthority?requireProfileMediaProof("events",value,proof):undefined;
  const scalar=SCALARS[path],seo=SEO[path];
  if(!scalar && !seo&&!owned)throw Error("EVENT_FIELD_NOT_ALLOWED");
  const current=eventGetPath(live as unknown as Record<string,unknown>,path);
  const comparable=(v:unknown)=>v==null?"":v;
  if(comparable(current)===value)return false;
  const now=nextManagedEventUpdatedAt(live.updatedAt);
  // SQL identifiers and JSON paths are from compile-time allowlists;
  // content is always parameter-bound. Revision guard prevents lost updates.
  const assignment=owned?"image_url=?,image_key=?,thumbnail_display_json=NULL,detail_display_json=NULL":scalar?scalar+"=?":"seo_json=json_set(COALESCE(seo_json,'{}'),?,?)";
  const args=owned?[owned.url,owned.key]:scalar?[value]:["$."+seo,value];
  const authority=reservation?.profileAuthority===true;
  const geoWrite=authority&&geo?await prepareGoogleSourceGeoInvalidation("MANAGED_EVENT",id,db,undefined,{sql:"SELECT 1 FROM managed_events WHERE id=? AND updated_at=?",args:[id,now]}):null;
  if(geoWrite&&(geoWrite.current?.manualOverride||await hasCurrentGooglePlace(db,"MANAGED_EVENT",id)))throw Error("EVENT_V2_LOCATION_PROTECTED");
  const geoGuard=geoWrite?" AND NOT EXISTS(SELECT 1 FROM geo_points g WHERE g.managed_event_id=managed_events.id AND (g.manual_override=1 OR (length(trim(COALESCE(g.google_place_id,'')))>0 AND g.google_place_source_fingerprint=g.source_fingerprint))) AND "+geoWrite.sourceGuard:"";
  const guard=authority
    ? " AND EXISTS(SELECT 1 FROM event_notion_sync m WHERE m.event_id=managed_events.id AND m.notion_page_id=?)"+
      " AND EXISTS(SELECT 1 FROM notion_unified_field_state s WHERE s.agenda='events' AND s.entity_id=CAST(managed_events.id AS TEXT) AND s.notion_page_id=? AND s.field_key=? AND s.version=? AND s.status='PENDING')"+
      " AND NOT EXISTS(SELECT 1 FROM notion_unified_manual_fence f WHERE f.agenda='events' AND f.entity_id=CAST(managed_events.id AS TEXT))"
    : "";
  const statement=db.prepare(
    "UPDATE managed_events SET "+assignment+
    ",updated_at=?,updated_by=? WHERE id=? AND updated_at=?"+
    " AND status<>'archived' AND NOT EXISTS(SELECT 1 FROM admin_entity_reviews WHERE entity_type='EVENT' AND entity_id=managed_events.id)"+
    " AND NOT "+partnerReviewOwnerSql("EVENT","managed_events.id")+
    " AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='events' AND record_id=managed_events.id)"+
    guard+geoGuard+" RETURNING id"
  ).bind(...args,now,SYSTEM_ACTOR,id,live.updatedAt,
    ...(authority?[reservation!.identity.pageId,reservation!.identity.pageId,reservation!.identity.field,reservation!.version]:[]),...(geoWrite?.sourceGuardArgs??[]));
  let saved:{id:number}|null;
  if(geoWrite){
    const result=await db.batch([statement,db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('EVENT_LOCATION_CAS_CONFLICT','$.invalid') END"),...(geoWrite.invalidation?[geoWrite.invalidation]:[])]);
    if(result.some(item=>!item.success)||geoWrite.invalidation&&result.at(-1)?.meta.changes!==1)throw Error("EVENT_LOCATION_ATOMIC_WRITE_FAILED");
    saved=(result[0]?.results?.[0]??null) as {id:number}|null;
  }else saved=await statement.first<{id:number}>();
  if(!saved)throw Error("EVENT_FIELD_CONCURRENT_UPDATE");
  if(geoWrite)await reconcileGeoAfterSourceMutation({targetType:"MANAGED_EVENT",targetId:id,actorRef:SYSTEM_ACTOR,actorType:"SYSTEM",expectedGeoRevision:geoWrite.current?geoWrite.now:null},db);
  return true;
}
async function updateMetadata(bindings:EventFieldSyncBindings,page:Page,
  errors:string[],wasWritten:boolean,touched:string[]){
  const previous=eventReadNotionProperty(page.properties?.["Sync chyba"]);
  const outstanding=typeof previous==="string"&&previous.startsWith("POLIA: ")
    ? previous.slice(7).split(", ").filter(Boolean):[];
  const newErrors=[
    ...outstanding.filter(problem=>!problem.includes("GOOGLE_PLACE_LOCATION_LOCKED") && !touched.some(name=>problem.startsWith(name+" ("))),
    ...errors,
  ];
  // Preserve unresolved field errors from other webhooks, rather than falsely
  // announcing that a different valid field repaired the old invalid URL.
  const data:Record<string,unknown>={
    "Sync stav":newErrors.length?"Chyba":"Synchronizované",
    "Sync chyba":newErrors.length?"POLIA: "+newErrors.join(", ").slice(0,1500):"",
  };
  if((wasWritten || touched.length>0) && !newErrors.length)data["Posledný sync"]=new Date().toISOString();
  const patch:Record<string,unknown>={};
  for(const [name,value] of Object.entries(data)){
    const raw=page.properties?.[name];
    if(!raw)continue;
    const converted=encodeValue(value,raw);
    if(!sameNotionProperty(raw,converted))patch[name]=converted;
  }
  if(Object.keys(patch).length)await patchNotion(bindings,page.id,patch);
}

/**
 * Signed Notion webhook -> D1: only property IDs in updated_properties.
 * An invalid contact/URL/date can never cancel the other field commits.
 */
export async function syncEventNotionFields(input:{
  database:D1Database;bindings:EventFieldSyncBindings;page:Page;
  updatedPropertyIds:readonly string[];
}):Promise<"processed"|"review-required"|"deferred">{
  if(!available(input.bindings))return "deferred";
  const mapping=await input.database.prepare(
    "SELECT event_id FROM event_notion_sync WHERE notion_page_id=? LIMIT 1",
  ).bind(input.page.id).first<{event_id:number}>();
  if(!mapping)return "deferred";
  const id=Number(mapping.event_id);
  if(!Number.isSafeInteger(id)||id<1)throw Error("EVENT_ID_INVALID");
  if(await isAdminNotionSyncLocked(input.database,"events",id))return "deferred";
  const source=await loadSource(input.database,id);
  verifyIdentity(input.page,source,input.bindings);
  await confirmMapping(input.database,input.page.id,id);
  const fields=eventChangedNotionFields(input.page.properties,input.updatedPropertyIds);
  if(!fields.length)return "processed";
  let saved=0;
  const errors:string[]=[];
  for(const path of fields){
    const property=EVENT_NOTION_FIELDS[path];
    try{
      const value=valueFromPage(input.page.properties?.[property],path);
      // Null from a present URL/date/select is an explicit clear, not an absent field.
      if(!Object.hasOwn(input.page.properties??{},property) ||
         (value===null && path==="seo.noindex"))continue;
      // A confirmed Place deliberately owns its location; skipping is not a sync error.
      if(EVENT_LOCATION_PATHS.has(path) &&
         await hasCurrentGooglePlace(input.database,"MANAGED_EVENT",id)) continue;
      if (pilotEnabled(input.bindings)) {
        const planned = await reservePilotField(input.database, input.bindings, id, input.page.id, path, "pull");
        if (!planned.reservation) continue;
        const chosen = planned.reservation.value;
        if (typeof chosen !== "string" && typeof chosen !== "boolean") throw Error("EVENT_FIELD_INVALID");
        const proof=planned.reservation.profileAuthority&&path==="imageUrl"?await prepareProfileMedia("events",chosen,input.bindings,planned.canonical):undefined;
        if(planned.reservation.profileAuthority){const fresh=await observePilotField(input.database,input.bindings,id,input.page.id,path);
          if(fresh.revision!==planned.revision||fresh.page.last_edited_time!==planned.page.last_edited_time||JSON.stringify(fresh.notion)!==JSON.stringify(planned.notion)||JSON.stringify(fresh.psipedia)!==JSON.stringify(planned.psipedia))throw Error("EVENT_NOTION_FIELD_CHANGED");}
        await assertUnifiedReservationCurrent(input.database,planned.reservation);
        if (await saveField(input.database,id,path,chosen,planned.revision,planned.reservation,proof)) saved++;
        await confirmPilotField(input.database,input.bindings,id,input.page.id,path,planned.reservation);
      } else if (await saveField(input.database,id,path,value??"")) saved++;
    }catch(e){
      const reason=e instanceof Error?e.message:"UNKNOWN";
      errors.push(property+" ("+reason+")");
      console.error("EVENT_NOTION_FIELD_FAILED",id,property,reason);
    }
  }
  await updateMetadata(input.bindings,input.page,errors,saved>0,
    fields.map(path=>EVENT_NOTION_FIELDS[path]));
  return errors.length?"review-required":"processed";
}
/**
 * Targeted Admin save -> mapped Notion page: ONLY the fields actually edited
 * in Admin, plus a non-destructive initial contact/keyword backfill.
 */
export async function syncEventAdminFields(input:{
  database:D1Database;bindings:EventFieldSyncBindings;eventId:number;
  changedFields:readonly EventNotionField[];
}):Promise<SyncStatus>{
  if(input.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")return "disabled";
  if(input.bindings.NOTION_TARGETED_ADMIN_WRITEBACK_ENABLED!=="true" ||
      !available(input.bindings))return "disabled";
  if(!Number.isSafeInteger(input.eventId)||input.eventId<1)return "unlinked";
  if(await isAdminNotionSyncLocked(input.database,"events",input.eventId))return "disabled";
  const mapping=await getMapping(input.database,input.eventId);
  if(!mapping)return "unlinked";
  try{
    const source=await loadSource(input.database,input.eventId);
    const page=await notionRequest<Page>(input.bindings,
      "/pages/"+encodeURIComponent(mapping.notion_page_id));
    if(page.id!==mapping.notion_page_id)throw Error("EVENT_NOTION_PAGE_MISMATCH");
    verifyIdentity(page,source,input.bindings);
    await confirmMapping(input.database,page.id,input.eventId);
    const selected=new Set<EventNotionField>(input.changedFields);
    if (!pilotEnabled(input.bindings)) for(const path of [...EVENT_CONTACT_BACKFILL_PATHS,"seo.focusKeyword" as EventNotionField,"imageUrl" as EventNotionField]){
      const name=EVENT_NOTION_FIELDS[path];
      const before=valueFromPage(page.properties?.[name],path);
      const canonical=source.properties[name];
      if(eventEmpty(before)&&!eventEmpty(canonical))selected.add(path);
    }
    const errors:string[]=[];
    let latest=page;
    let written=0;
    for(const path of EVENT_NOTION_PATHS){
      if(!selected.has(path))continue;
      if(await isAdminNotionSyncLocked(input.database,"events",input.eventId))return "disabled";
      const name=EVENT_NOTION_FIELDS[path];
      try{
        const planned = pilotEnabled(input.bindings)
          ? await reservePilotField(input.database,input.bindings,input.eventId,page.id,path,"push") : null;
        if (planned && !planned.reservation) continue;
        const original=(planned?.page ?? latest).properties?.[name];
        if(!original)throw Error("NOTION_FIELD_MISSING");
        const value=planned?.reservation ? planned.reservation.value : source.properties[name];
        if (planned) {
          const live = await getManagedEventById(input.eventId);
          if (!live || live.updatedAt !== planned.revision) throw Error("EVENT_FIELD_CONCURRENT_UPDATE");
          if (await isAdminNotionSyncLocked(input.database,"events",input.eventId)) throw Error("EVENT_SYNC_LOCKED");
          await confirmMapping(input.database,page.id,input.eventId);
        }
        // Only explicitly edited Admin fields may clear an existing Notion value.
        // All unedited and missing fields remain unchanged.
        if(value===undefined)continue;
        const encoded=encodeValue(value,original);
        if(sameNotionProperty(original,encoded)){
          if(planned?.reservation)await confirmPilotField(input.database,input.bindings,input.eventId,page.id,path,planned.reservation);
          continue;
        }
        if(planned?.reservation){
          const fresh=await observePilotField(input.database,input.bindings,input.eventId,page.id,path);
          if(fresh.revision!==planned.revision||fresh.page.last_edited_time!==planned.page.last_edited_time||
            JSON.stringify(fresh.notion)!==JSON.stringify(planned.notion))throw Error("EVENT_NOTION_FIELD_CHANGED");
          await assertUnifiedReservationCurrent(input.database,planned.reservation);
        }
        // Each PATCH is isolated: a rejected URL must not undo other writes.
        const reply=await patchNotion(input.bindings,page.id,{[name]:encoded});
        if(reply.id!==page.id || !reply.properties?.[name] ||
           !sameNotionProperty(reply.properties[name],encoded))
          throw Error("EVENT_NOTION_WRITEBACK_UNVERIFIED:"+name);
        latest=reply;
        if (planned?.reservation) await confirmPilotField(input.database,input.bindings,input.eventId,page.id,path,planned.reservation);
        written++;
      }catch(e){
        errors.push(name+" ("+(e instanceof Error?e.message:"UNKNOWN")+")");
      }
    }
    await updateMetadata(input.bindings,latest,errors,written>0,
      [...selected].map(path=>EVENT_NOTION_FIELDS[path]));
    return errors.length?"pending":"synced";
  }catch(e){
    console.error("EVENT_ADMIN_FIELD_SYNC_FAILED",input.eventId,
      e instanceof Error?e.message:"UNKNOWN");
    return "pending";
  }
}

export async function recoverEventV2Field(database:D1Database,bindings:EventFieldSyncBindings,id:number,pageId:string,field:string,direction:"observe"|"pull"="observe") {
  if(!pilotEnabled(bindings)||!available(bindings)||!EVENT_NOTION_PATHS.includes(field as EventNotionField))throw Error("EVENT_V2_RECOVERY_SCOPE");
  const path=field as EventNotionField;
  if(EVENT_LOCATION_PATHS.has(path)&&await hasCurrentGooglePlace(database,"MANAGED_EVENT",id))throw Error("EVENT_V2_LOCATION_PROTECTED");
  const planned=await reservePilotField(database,bindings,id,pageId,path,direction);
  if(direction==="pull"&&planned.reservation){
    const fresh=await observePilotField(database,bindings,id,pageId,path);
    if(fresh.revision!==planned.revision||JSON.stringify(fresh.notion)!==JSON.stringify(planned.notion))throw Error("EVENT_NOTION_FIELD_CHANGED");
    await assertUnifiedReservationCurrent(database,planned.reservation);
    const value=planned.reservation.value;
    if(typeof value!=="string"&&typeof value!=="boolean")throw Error("EVENT_FIELD_INVALID");
    await assertUnifiedReservationCurrent(database,planned.reservation);
    const proof=planned.reservation.profileAuthority&&path==="imageUrl"?await prepareProfileMedia("events",value,bindings,planned.canonical):undefined;
    if(planned.reservation.profileAuthority){const current=await observePilotField(database,bindings,id,pageId,path);if(current.revision!==planned.revision||current.page.last_edited_time!==planned.page.last_edited_time||JSON.stringify(current.notion)!==JSON.stringify(planned.notion)||JSON.stringify(current.psipedia)!==JSON.stringify(planned.psipedia))throw Error("EVENT_NOTION_FIELD_CHANGED");}
    await assertUnifiedReservationCurrent(database,planned.reservation);
    await saveField(database,id,path,value,planned.revision,planned.reservation,proof);
    await confirmPilotField(database,bindings,id,pageId,path,planned.reservation);
  }
}
