import {facebookVideoMime} from "./facebook-video.ts";
import {env} from "cloudflare:workers";
import {normalizeFacebookImageInput, readFacebookGallery, type FacebookImagePost, type FacebookImageInput} from "@/lib/facebook-image-post";
import {facebookImageScheduleV2Policy} from "@/lib/facebook-image-schedule-v2";
import {facebookSafeRetryEnabled,requireFacebookSafeRetrySchema} from "@/lib/facebook-image-publisher";
export class FacebookImageSchemaUnavailable extends Error {
  constructor() { super("Modul čaká na schválenú D1 migráciu 0128. Žiadne údaje sa nezapisujú."); }
}
export class FacebookImageConflict extends Error { constructor() { super("Príspevok sa medzičasom zmenil. Zavri editor a načítaj aktuálne údaje; skopíruj si neuložený text."); } }
export function facebookImageDb() { const db = (env as unknown as {DB?: D1Database}).DB; if (!db) throw new FacebookImageSchemaUnavailable(); return db; }
export async function requireFacebookImageSchema(db: D1Database) {
  try { await db.prepare("SELECT id,title,image_url,image_key,caption,scheduled_at,status,version,created_at,updated_at,created_by,updated_by FROM facebook_image_posts LIMIT 0").all(); }
  catch { throw new FacebookImageSchemaUnavailable(); }
}
type Row = {gallery_keys_json?:string;id:string;title:string;image_url:string;image_key:string;caption:string;
  scheduled_at:string|null;status:FacebookImagePost["status"];version:number;created_at:string;
  updated_at:string;approval_status:string;attempt_state?:string|null;error_code?:string|null;
  outcome_kind?:string|null;retry_not_before?:string|null;retry_count?:number|null;
  facebook_post_id?:string|null;published_at?:string|null;notion_page_id?:string|null;
  article_id?:number|null;article_image_mode?: "photo" | "graphic";article_include_link?:number;
  approved_at?:string|null;approved_by?:string|null;attempt_started_at?:string|null;
  direct_publish_consent?:number;direct_consent_at?:string|null;direct_consent_by?:string|null;
  attempt_completed_at?:string|null;deleted_at?:string|null;deleted_by?:string|null;
};
function post(row:Row):FacebookImagePost {
  // The D1 attempt ledger is persistent; the automation can be stopped independently.
  // Never promise an automatic retry if the live feature flag is disabled.
  const retryEnabled=facebookSafeRetryEnabled(env as unknown as {FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED?:string});
  return {id:row.id,title:row.title,imageUrl:row.image_url,imageKey:row.image_key,
    galleryKeys:readFacebookGallery(row.gallery_keys_json,row.image_key),
    caption:row.caption,scheduledAt:row.scheduled_at,status:row.status,version:row.version,
    articleId:row.article_id??null,articleImageMode:row.article_image_mode??"photo",
    articleIncludeLink:row.article_include_link!==0,
    createdAt:row.created_at,updatedAt:row.updated_at,approvalStatus:row.approval_status,
    publicationState:row.outcome_kind==="SUPERSEDED"?"PENDING"
      :row.attempt_state==="UNCERTAIN"&&row.outcome_kind==="PROVEN_REJECTED"
        ?retryEnabled
          ?row.retry_not_before?"RETRY_PENDING":"RETRY_EXHAUSTED"
          :"UNCERTAIN"
        :row.attempt_state??"PENDING",
    publicationError:row.error_code??null,
    retryNotBefore:row.outcome_kind==="PROVEN_REJECTED"?row.retry_not_before??null:null,
    retryCount:row.retry_count??0,
    facebookPostId:row.facebook_post_id??null,publishedAt:row.published_at??null,
    source:row.article_id?"article":row.notion_page_id?"notion":"manual",notionPageId:row.notion_page_id??null,
    approvedAt:row.approved_at??null,approvedBy:row.approved_by??null,
    attemptStartedAt:row.attempt_started_at??null,
    attemptCompletedAt:row.attempt_completed_at??null,
    deletedAt:row.deleted_at??null,deletedBy:row.deleted_by??null,
    directPublishConsent:row.direct_publish_consent===1,
    directConsentAt:row.direct_consent_at??null,directConsentBy:row.direct_consent_by??null};
}
const columns="id,title,image_url,image_key,caption,scheduled_at,status,version,created_at,updated_at,approval_status,facebook_post_id,published_at,notion_page_id,approved_at,approved_by,article_id,article_image_mode,article_include_link";
async function hasPublisherSchema(db:D1Database) {
  try {await db.prepare("SELECT post_id,state,error_code FROM facebook_image_publish_attempts LIMIT 0").all();return true;}
  catch(error) {
    if(error instanceof Error && /no such table:\s*facebook_image_publish_attempts|table.*facebook_image_publish_attempts.*does not exist/i.test(error.message))return false;
    throw error;
  }
}
async function hasTrashSchema(db:D1Database) {
  try {await db.prepare("SELECT deleted_at,deleted_by FROM facebook_image_posts LIMIT 0").all();return true;}
  catch(error) {
    if(error instanceof Error && /no such column:\s*deleted_at|no such column:\s*deleted_by/i.test(error.message))return false;
    throw error;
  }
}
async function hasDirectConsentSchema(db:D1Database) {
  try {await db.prepare("SELECT direct_publish_consent,direct_consent_at,direct_consent_by FROM facebook_image_posts LIMIT 0").all();return true;}
  catch(error) {
    if(error instanceof Error && /no such column:\s*direct_(publish_consent|consent_at|consent_by)/i.test(error.message))return false;
    throw error;
  }
}
async function hasRetrySchema(db:D1Database) {
  try{
    await db.prepare("SELECT outcome_kind,retry_not_before,retry_count FROM facebook_image_publish_attempts LIMIT 0").all();
    return true;
  }catch(error){
    if(error instanceof Error&&/no such (column|table):\s*(outcome_kind|retry_not_before|retry_count|facebook_image_publish_attempts)/i.test(error.message))return false;
    throw error;
  }
}
async function hasGallerySchema(db:D1Database){
  try{await db.prepare("SELECT gallery_keys_json FROM facebook_image_posts LIMIT 0").all();return true;}
  catch(error){if(error instanceof Error&&/no such column:\s*gallery_keys_json/i.test(error.message))return false;throw error;}
}
function selectColumns(publisher:boolean,trash:boolean,consent:boolean,retry=false,gallery=false) {
  const base=columns.split(",").map(name=>"p."+name).join(",");
  return base+","+(gallery?"p.gallery_keys_json":"NULL")+" AS gallery_keys_json,"+(publisher?"a.state":"NULL")+" AS attempt_state,"+
    (publisher?"a.error_code":"NULL")+" AS error_code,"+
    (retry?"a.outcome_kind":"NULL")+" AS outcome_kind,"+
    (retry?"a.retry_not_before":"NULL")+" AS retry_not_before,"+
    (retry?"a.retry_count":"0")+" AS retry_count,"+
    (publisher?"a.started_at":"NULL")+" AS attempt_started_at,"+
    (publisher?"a.completed_at":"NULL")+" AS attempt_completed_at,"+
    (trash?"p.deleted_at":"NULL")+" AS deleted_at,"+
    (trash?"p.deleted_by":"NULL")+" AS deleted_by,"+
    (consent?"p.direct_publish_consent":"0")+" AS direct_publish_consent,"+
    (consent?"p.direct_consent_at":"NULL")+" AS direct_consent_at,"+
    (consent?"p.direct_consent_by":"NULL")+" AS direct_consent_by";
}
function publisherJoin(publisher:boolean) {
  return publisher?" LEFT JOIN facebook_image_publish_attempts a ON a.post_id=p.id":"";
}
export async function getFacebookImagePost(id:string,db=facebookImageDb()) {
  await requireFacebookImageSchema(db);
  const publisher=await hasPublisherSchema(db),trash=await hasTrashSchema(db),consent=await hasDirectConsentSchema(db);
  const retry=publisher&&await hasRetrySchema(db);
  const row=await db.prepare(`SELECT ${selectColumns(publisher,trash,consent,retry,await hasGallerySchema(db))}
    FROM facebook_image_posts p${publisherJoin(publisher)} WHERE p.id=?`).bind(id).first<Row>();
  return row?post(row):null;
}
export async function listFacebookImagePosts(
  month:string,status:string,page=1,db=facebookImageDb(),source="all",
) {
  await requireFacebookImageSchema(db);
  if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))throw new Error("Neplatný mesiac.");
  if(!["all","draft","scheduled","published","sending","review"].includes(status))
    throw new Error("Neplatný filter.");
  if(!["all","manual","notion","article"].includes(source))throw new Error("Neplatný zdroj.");
  const publisher=await hasPublisherSchema(db),trash=await hasTrashSchema(db),consent=await hasDirectConsentSchema(db);
  const retry=publisher&&await hasRetrySchema(db);
  // Disabling the feature returns durable pending retry claims to manual review.
  const activeRetry=retry&&facebookSafeRetryEnabled(env as unknown as {FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED?:string});
  const start=new Date(month+"-01T00:00:00Z"),end=new Date(start);
  end.setUTCMonth(end.getUTCMonth()+1);
  const from=new Date(start.getTime()-8*86400000).toISOString();
  const to=new Date(end.getTime()+8*86400000).toISOString();
  const where:string[]=[],values:string[]=[];
  if(trash)where.push("p.deleted_at IS NULL");
  if(["draft","scheduled","published"].includes(status)){
    where.push("p.status=?");values.push(status);
  }
  if(status==="sending"||status==="review"){
    where.push(publisher?status==="review"&&activeRetry
      ?"(a.state='UNCERTAIN' AND (a.outcome_kind IN ('UNKNOWN','AMBIGUOUS') "+
      "OR (a.outcome_kind='PROVEN_REJECTED' AND a.retry_not_before IS NULL)))"
      :"a.state=?":"1=0");
    if(publisher&&(status==="sending"||!activeRetry))
      values.push(status==="sending"?"SENDING":"UNCERTAIN");
  }
  if(source==="notion")where.push("p.notion_page_id IS NOT NULL AND p.article_id IS NULL");
  else if(source==="manual")where.push("p.notion_page_id IS NULL AND p.article_id IS NULL");
  else if(source==="article")where.push("p.article_id IS NOT NULL");
  const clause=where.length?where.join(" AND "):"1=1";
  const join=publisherJoin(publisher),select=selectColumns(publisher,trash,consent,retry,await hasGallerySchema(db));
  const totalRow=await db.prepare("SELECT COUNT(*) AS n FROM facebook_image_posts p"+join+
    " WHERE "+clause).bind(...values).first<{n:number}>();
  const total=totalRow?.n??0,pages=Math.max(1,Math.ceil(total/50));
  const current=Math.min(Math.max(1,Math.trunc(page)||1),pages);
  const items=await db.prepare("SELECT "+select+" FROM facebook_image_posts p"+join+
    " WHERE "+clause+" ORDER BY p.updated_at DESC,p.id ASC LIMIT 50 OFFSET ?")
    .bind(...values,(current-1)*50).all<Row>();
  const calendar=await db.prepare("SELECT "+select+" FROM facebook_image_posts p"+join+
    " WHERE "+clause+" AND p.scheduled_at>=? AND p.scheduled_at<? ORDER BY p.scheduled_at,p.id")
    .bind(...values,from,to).all<Row>();
  const active=trash?"p.deleted_at IS NULL":"1=1";
  const sum=(expr:string)=>"COALESCE(SUM(CASE WHEN "+expr+" THEN 1 ELSE 0 END),0)";
  const aggregate=await db.prepare("SELECT "+
    sum(active+" AND p.status='draft'")+" AS draft,"+
    sum(active+" AND p.status='scheduled'")+" AS scheduled,"+
    sum(active+" AND p.status='published'")+" AS published,"+
    sum(active+(publisher?" AND a.state='SENDING'":" AND 1=0"))+" AS sending,"+
    sum(active+(publisher?
      " AND a.state='UNCERTAIN'"+(activeRetry?
        " AND (a.outcome_kind IN ('UNKNOWN','AMBIGUOUS') OR "+
        "(a.outcome_kind='PROVEN_REJECTED' AND a.retry_not_before IS NULL))":"")
      :" AND 1=0"))+" AS review,"+
    sum(trash?"p.deleted_at IS NOT NULL":"1=0")+" AS trash "+
    "FROM facebook_image_posts p"+join).first<Record<string,number>>();
  return {items:items.results.map(post),calendar:calendar.results.map(post),
    page:current,pages,total,counts:aggregate??{draft:0,scheduled:0,published:0,sending:0,review:0,trash:0},
    trashAvailable:trash};
}
async function verifyImage(input:FacebookImageInput) {
  if (!input.imageKey) return;
  const bucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
  if (!bucket) throw new Error("Úložisko médií nie je dostupné.");
  for(const key of input.galleryKeys??[]){
    const photo=await bucket.head(key);
    if(!photo||!["image/jpeg","image/png","image/webp"].includes(photo.httpMetadata?.contentType??""))
      throw new Error("Fotografia galérie sa v úložisku nenašla.");
  }
  const object=await bucket.head(input.imageKey);
  const expectedVideoMime=facebookVideoMime(input.imageKey);
  const actualMime=object?.httpMetadata?.contentType??"";
  if (!object||(expectedVideoMime?actualMime!==expectedVideoMime:
    !["image/jpeg","image/png","image/webp"].includes(actualMime)))
    throw new Error(expectedVideoMime ? "Uložené video sa v úložisku nenašlo." : "Uložený obrázok sa v úložisku nenašiel.");
}
/** Text-only quick edit for manual, unapproved DRAFT image posts.
 * Preserves scheduling, publication state, approvals, image keys and Notion
 * authority. A publish attempt or direct consent always blocks the edit. */
export async function updateFacebookImageDraftInlineText(
  id: string, raw: unknown, expectedVersion: number, actor: string,
  db = facebookImageDb(),
) {
  await requireFacebookImageSchema(db);
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) ||
      !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
      !raw || typeof raw !== "object" || Array.isArray(raw)) throw new FacebookImageConflict();
  const values = raw as Record<string, unknown>;
  if (Object.keys(values).length !== 2 ||
      typeof values.title !== "string" || typeof values.caption !== "string" ||
      values.title.length > 200 || values.caption.length > 15000) {
    throw new Error("Rýchlo možno zmeniť iba titulok a text príspevku.");
  }
  const title = values.title.trim() || "Facebook obrázok";
  const caption = values.caption.trim();
  const publisher = await hasPublisherSchema(db);
  const consent = await hasDirectConsentSchema(db);
  const trash = await hasTrashSchema(db);
  const now = new Date().toISOString();
  const row = await db.prepare(`UPDATE facebook_image_posts
    SET title=?,caption=?,version=version+1,updated_at=?,updated_by=?
    WHERE id=? AND version=? AND status='draft'
      AND article_id IS NULL AND notion_page_id IS NULL
      AND approval_status='UNREVIEWED'
      ${trash ? "AND deleted_at IS NULL" : ""}
      ${consent ? "AND (direct_publish_consent IS NULL OR direct_publish_consent=0)" : ""}
      ${publisher ? "AND NOT EXISTS (SELECT 1 FROM facebook_image_publish_attempts a WHERE a.post_id=facebook_image_posts.id)" : ""}
    RETURNING id`)
    .bind(title, caption, now, actor, id, expectedVersion).first<{id:string}>();
  if (!row) throw new FacebookImageConflict();
  return getFacebookImagePost(row.id, db);
}

export async function saveFacebookImagePost(
  id:string|null,raw:unknown,actor:string,db=facebookImageDb(),
  articleId:number|null=null,articleOptions?:{imageMode:"photo"|"graphic";includeLink:boolean},
) {
  await requireFacebookImageSchema(db);
  const input=normalizeFacebookImageInput(raw);await verifyImage(input);
  const gallery=await hasGallerySchema(db),keys=input.galleryKeys??[];
  if(keys.length&&!gallery)throw new Error("Galérie vyžadujú schválenú D1 migráciu.");
  if(keys.length&&articleId)throw new Error("Galéria je dostupná pre samostatný FB príspevok.");
  // A legacy client cannot silently replace a saved gallery.
  const galleryAssignment=gallery?",gallery_keys_json=?":"";
  const galleryReturning=columns+(gallery?",gallery_keys_json":"");
  const policy=facebookImageScheduleV2Policy(env as unknown as Parameters<typeof facebookImageScheduleV2Policy>[0]);
  // The authenticated admin scheduling action itself is authorization in V2.
  if(policy.enabled&&input.scheduledAt&&input.imageKey)input.status="scheduled";
  const now=new Date().toISOString();
  // Article publishing must have a separate explicit approval.
  const approved=!articleId&&policy.enabled&&input.status==="scheduled"&&Boolean(input.imageKey);
  const approvalStatus=approved?"APPROVED":"UNREVIEWED";
  const approvedAt=approved?now:null,approvedBy=approved?actor:null;
  const publisher=await hasPublisherSchema(db),consent=await hasDirectConsentSchema(db);
  const safeRetry=facebookSafeRetryEnabled(env as unknown as {FACEBOOK_IMAGE_SAFE_RETRY_V2_ENABLED?:string});
  if(safeRetry)await requireFacebookSafeRetrySchema(db);
  if(id){
    const expected=(raw as {expectedVersion?:unknown}).expectedVersion;
    if (!Number.isSafeInteger(expected) || Number(expected)<1)throw new FacebookImageConflict();
    const row=await db.prepare(`UPDATE facebook_image_posts SET title=?,image_url=?,image_key=?,caption=?,scheduled_at=?,status=?,approval_status=?,approved_at=?,approved_by=?,article_image_mode=?,article_include_link=?${galleryAssignment},${consent?"direct_publish_consent=0,direct_consent_at=NULL,direct_consent_by=NULL,":""}version=version+1,updated_at=?,updated_by=? WHERE id=? AND version=? AND status IN ('draft','scheduled') ${articleId?"AND article_id=?":"AND article_id IS NULL"} ${keys.length?"AND notion_page_id IS NULL AND (sync_hash IS NULL OR sync_hash NOT LIKE 'facebook-admin-export-lock:%')":""} ${gallery&&input.galleryKeys===undefined?"AND gallery_keys_json='[]'":""} ${await hasTrashSchema(db)?"AND deleted_at IS NULL ":""}${publisher?(safeRetry?
      "AND (NOT EXISTS (SELECT 1 FROM facebook_image_publish_attempts a WHERE a.post_id=facebook_image_posts.id) "+
      "OR EXISTS (SELECT 1 FROM facebook_image_publish_attempts a WHERE a.post_id=facebook_image_posts.id "+
        "AND a.state='UNCERTAIN' AND a.outcome_kind IN ('PROVEN_REJECTED','SUPERSEDED') "+
        "AND a.snapshot_version<=facebook_image_posts.version))":
      "AND NOT EXISTS (SELECT 1 FROM facebook_image_publish_attempts a WHERE a.post_id=facebook_image_posts.id)"):""} RETURNING ${galleryReturning}`)
      .bind(input.title,input.imageUrl,input.imageKey,input.caption,input.scheduledAt,input.status,
        approvalStatus,approvedAt,approvedBy,articleOptions?.imageMode??"photo",articleOptions?.includeLink===false?0:1,
        ...(gallery?[JSON.stringify(keys)]:[]),now,actor,id,expected,...(articleId?[articleId]:[])).first<Row>();
    if(!row)throw new FacebookImageConflict();return post(row);
  }
  const row=await db.prepare(`INSERT INTO facebook_image_posts(id,title,image_url,image_key,caption,scheduled_at,status,approval_status,approved_at,approved_by,article_id,article_image_mode,article_include_link,version,created_at,updated_at,created_by,updated_by${gallery?",gallery_keys_json":""}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?${gallery?",?":""}) RETURNING ${galleryReturning}`)
    .bind(crypto.randomUUID(),input.title,input.imageUrl,input.imageKey,input.caption,input.scheduledAt,
      input.status,approvalStatus,approvedAt,approvedBy,articleId,articleOptions?.imageMode??"photo",
      articleOptions?.includeLink===false?0:1,now,now,actor,actor,...(gallery?[JSON.stringify(keys)]:[])).first<Row>();
  if(!row)throw new Error("Príspevok sa nepodarilo uložiť.");return post(row);
}

/** Edit content only; the publisher's first claim and this versioned UPDATE are mutually exclusive. */
export async function updateScheduledFacebookArticleContent(
  id:string, articleId:number, raw:{title:string;caption:string;imageKey:string;expectedVersion:number},
  actor:string, db=facebookImageDb(),
) {
  const input=normalizeFacebookImageInput({...raw,status:"draft",date:"",time:"",
    imageUrl:"/media/"+raw.imageKey});
  await verifyImage(input);
  const now=new Date().toISOString();
  const updated=await db.prepare(`UPDATE facebook_image_posts
    SET title=?,caption=?,image_url=?,article_image_mode=CASE WHEN image_key=? THEN article_image_mode ELSE 'graphic' END,
      image_key=?,version=version+1,updated_at=?,updated_by=?
    WHERE id=? AND article_id=? AND version=? AND status='scheduled' AND scheduled_at>?
      AND deleted_at IS NULL AND published_at IS NULL AND (facebook_post_id IS NULL OR facebook_post_id='')
      AND NOT EXISTS (SELECT 1 FROM facebook_image_publish_attempts a WHERE a.post_id=facebook_image_posts.id)
    RETURNING id`).bind(input.title,input.caption,input.imageUrl,input.imageKey,input.imageKey,now,actor,
      id,articleId,raw.expectedVersion,now).first<{id:string}>();
  if(!updated)throw new FacebookImageConflict();
  const post=await getFacebookImagePost(updated.id,db);
  if(!post)throw Error("Príspevok sa po uložení nepodarilo overiť.");
  return post;
}
