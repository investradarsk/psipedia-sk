import { articleRevisionDigest, articleRevisionPayload, chooseArticleRevision, type VerifiedArticleRevision } from "./article-full-snapshot-revision.ts";
import { articleFullSnapshot, assertCompleteArticleSnapshot, type ArticleFullSnapshot, type ArticleSnapshotJob } from "./article-full-snapshot.ts";
import { encodeNotionArticleScalars, decodeNotionArticleScalars, type NotionSnapshotProperties, type ArticleNotionScalarOptions } from "./notion-article-full-snapshot-properties.ts";
import { encodeSnapshotBody, decodeSnapshotBody, type SnapshotNotionBlock } from "./notion-article-full-snapshot-body.ts";
import { getManagedArticleById, replaceManagedArticleFullSnapshot, createManagedArticleFullSnapshot } from "@/lib/article-store";
import { notionRequest, type NotionSyncBindings } from "@/lib/notion-sync-shared";
import { notionPageBelongsToDataSource } from "@/lib/notion-sync-page-ownership";
import { SITE_URL } from "@/config/public-site";

export type FullArticleBindings = NotionSyncBindings & {
  NOTION_ARTICLES_DATA_SOURCE_ID?: string;
  NOTION_BREEDS_WORK_DATA_SOURCE_ID?: string;
};
type Json = Record<string, unknown>;
type Page = {id:string;parent?:{type?:string;data_source_id?:string};archived?:boolean;in_trash?:boolean;properties?:NotionSnapshotProperties;last_edited_time?:string};
type Mapping = {article_id:number;notion_page_id:string};
type List<T> = {results?:T[];has_more?:boolean;next_cursor?:string|null};
type RemoteBlock = SnapshotNotionBlock & {id:string};
type RuntimeOptions = ArticleNotionScalarOptions & {topics:readonly {id:number;label:string}[]};

const ACTIVE="Psipedia | článok v1";
const STAGING="Psipedia | pripravovaný prenos v1";
// Notion UUIDs are validated with this canonical shape (8-4-4-4-12).
const validId=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const obj=(value:unknown):Json=>value&&typeof value==="object"&&!Array.isArray(value)?value as Json:{};
const normalizedId=(id:string)=>id.replaceAll("-","").toLowerCase();
const text=(value:string)=>[{type:"text",text:{content:value}}];
function label(b:SnapshotNotionBlock){
  const value=obj(b[b.type]).rich_text;
  if(!Array.isArray(value))return "";
  return value.map(x=>typeof x.plain_text==="string"?x.plain_text:typeof x.text?.content==="string"?x.text.content:"").join("");
}
function toggle(value:string){return {object:"block",type:"toggle",toggle:{rich_text:text(value)}};}
async function options(db:D1Database):Promise<RuntimeOptions>{
  const [authors,topics,sections]=await Promise.all([
    db.prepare("SELECT id,display_name FROM editorial_author_profiles ORDER BY id").all<{id:number;display_name:string}>(),
    db.prepare("SELECT id,label FROM article_topics ORDER BY id").all<{id:number;label:string}>(),
    db.prepare("SELECT slug,subpages_json FROM portal_section_settings").all<{slug:string;subpages_json:string}>(),
  ]);
  if(!authors.success||!topics.success||!sections.success)throw Error("ARTICLE_SNAPSHOT_TAXONOMY_READ_FAILED");
  const subpages:Record<string,Record<string,string>>={};
  for(const section of sections.results){
    const areas=JSON.parse(section.subpages_json);
    if(!Array.isArray(areas))throw Error("ARTICLE_SNAPSHOT_SUBPAGES_INVALID");
    subpages[section.slug]={};
    for(const area of areas){
      if(area&&typeof area.slug==="string"&&typeof area.label==="string"&&!area.href)subpages[section.slug][area.slug]=area.label;
    }
  }
  return {siteUrl:SITE_URL,authors:authors.results.map(a=>({id:a.id,name:a.display_name})),topics:topics.results,subpages};
}
async function mappingByArticle(db:D1Database,id:number){
  const mapping=await db.prepare("SELECT article_id,notion_page_id FROM article_notion_sync WHERE article_id=?").bind(id).first<Mapping>();
  if(mapping&&!validId(mapping.notion_page_id))throw Error("ARTICLE_SNAPSHOT_LINK_INVALID");
  return mapping;
}
async function mappingByPage(db:D1Database,id:string){
  const mapping=await db.prepare("SELECT article_id,notion_page_id FROM article_notion_sync WHERE notion_page_id=?").bind(id).first<Mapping>();
  if(mapping&&(!Number.isSafeInteger(mapping.article_id)||mapping.article_id<=0))throw Error("ARTICLE_SNAPSHOT_LINK_INVALID");
  return mapping;
}
function pageIdentity(page:Page):string{
  const value=page.properties?.["Psipedia ID"]?.rich_text;
  if(!Array.isArray(value))throw Error("ARTICLE_SNAPSHOT_PAGE_IDENTITY");
  return value.map(x=>x.plain_text??x.text?.content??"").join("");
}
async function ownedPage(bindings:FullArticleBindings,id:string){
  const page=await notionRequest<Page>(bindings,"/pages/"+encodeURIComponent(id));
  if(!bindings.NOTION_ARTICLES_DATA_SOURCE_ID||page.id!==id||!notionPageBelongsToDataSource(page,bindings.NOTION_ARTICLES_DATA_SOURCE_ID))
    throw Error("ARTICLE_SNAPSHOT_PAGE_OWNERSHIP");
  return page;
}
function assertPageIdentity(page:Page,mapping:Mapping|null){
  const id=pageIdentity(page);
  // A mapped page can be blank only while the first creation receipt is
  // pending. An unrelated non-empty identity must never be overwritten.
  if(id&&(!mapping||id!==String(mapping.article_id)))throw Error("ARTICLE_SNAPSHOT_PAGE_IDENTITY");
}
async function ensureNotionPage(db:D1Database,bindings:FullArticleBindings,articleId:number,properties:NotionSnapshotProperties):Promise<Mapping>{
  const source=bindings.NOTION_ARTICLES_DATA_SOURCE_ID;
  if(!source)throw Error("ARTICLE_SNAPSHOT_SOURCE_MISSING");
  const existing=await mappingByArticle(db,articleId);
  if(existing)return existing;
  // Stable ID only, including recovery after a response was lost. Never
  // adopt a page because a mutable slug or title happens to match.
  const query=await notionRequest<List<Page>>(bindings,"/data_sources/"+encodeURIComponent(source)+"/query",{method:"POST",body:JSON.stringify({filter:{property:"Psipedia ID",rich_text:{equals:String(articleId)}},page_size:2})});
  if(!Array.isArray(query.results)||query.has_more||query.results.length>1)throw Error("ARTICLE_SNAPSHOT_LINK_AMBIGUOUS");
  let page=query.results[0];
  if(!page){
    page=await notionRequest<Page>(bindings,"/pages",{method:"POST",body:JSON.stringify({parent:{type:"data_source_id",data_source_id:source},properties:{...properties,"Psipedia ID":{rich_text:text(String(articleId))}}})},{retryTransient:false});
  }
  if(!validId(page.id)||!notionPageBelongsToDataSource(page,source)||pageIdentity(page)!==String(articleId))throw Error("ARTICLE_SNAPSHOT_PAGE_IDENTITY");
  const now=new Date().toISOString();
  await db.prepare("INSERT INTO article_notion_sync(notion_page_id,article_id,content_hash,last_synced_at,created_at,updated_at) VALUES (?,?,'full-snapshot-v1',?,?,?)").bind(page.id,articleId,now,now,now).run();
  return {article_id:articleId,notion_page_id:page.id};
}
async function listChildren(bindings:FullArticleBindings,id:string):Promise<RemoteBlock[]>{
  const result:RemoteBlock[]=[];let cursor:string|null=null;
  do{
    const query=new URLSearchParams({page_size:"100"});
    if(cursor)query.set("start_cursor",cursor);
    const page:List<RemoteBlock>=await notionRequest(bindings,"/blocks/"+encodeURIComponent(id)+"/children?"+query);
    if(!Array.isArray(page.results)||typeof page.has_more!=="boolean"||
      (page.has_more&&(!page.next_cursor||page.next_cursor===cursor)))throw Error("ARTICLE_SNAPSHOT_CHILD_READ_INCOMPLETE");
    result.push(...page.results);
    cursor=page.has_more?page.next_cursor!:null;
  }while(cursor);
  return result;
}
async function hydrate(bindings:FullArticleBindings,b:RemoteBlock,depth=0):Promise<RemoteBlock>{
  if(depth>4)throw Error("ARTICLE_SNAPSHOT_BLOCK_DEPTH");
  if(b.has_children===false)return {...b,children:[]};
  if(b.has_children!==true)throw Error("ARTICLE_SNAPSHOT_CHILD_READ_INCOMPLETE");
  const children=await listChildren(bindings,b.id);
  // Sequential requests respect Notion rate limits.
  const expanded:RemoteBlock[]=[];
  for(const child of children)expanded.push(await hydrate(bindings,child,depth+1));
  return {...b,children:expanded};
}
async function readBody(bindings:FullArticleBindings,pageId:string){
  const roots=(await listChildren(bindings,pageId)).filter(b=>b.type==="toggle"&&label(b)===ACTIVE);
  if(roots.length!==1)throw Error("ARTICLE_SNAPSHOT_BODY_NOT_READY");
  const root=await hydrate(bindings,roots[0]);
  return decodeSnapshotBody(root.children??[]);
}
function ownChildren(b:SnapshotNotionBlock):SnapshotNotionBlock[]{
  const value=obj(b[b.type]).children;
  return Array.isArray(value)?value as SnapshotNotionBlock[]:[];
}
function shallow(b:SnapshotNotionBlock):SnapshotNotionBlock{
  const body={...obj(b[b.type])};delete body.children;
  return {object:"block",type:b.type,[b.type]:body};
}
async function append(bindings:FullArticleBindings,parent:string,children:SnapshotNotionBlock[]):Promise<RemoteBlock[]>{
  const payload=JSON.stringify({children});
  if(children.length>100||new TextEncoder().encode(payload).length>450_000)throw Error("ARTICLE_SNAPSHOT_NOTION_REQUEST_LIMIT");
  // A non-idempotent append must not automatically retry on ambiguous
  // transport failure. The durable job retries the entire replacement.
  const response=await notionRequest<List<RemoteBlock>>(bindings,"/blocks/"+encodeURIComponent(parent)+"/children",{method:"PATCH",body:payload},{retryTransient:false});
  if(!Array.isArray(response.results)||response.results.length!==children.length||response.results.some(b=>!validId(b.id)))throw Error("ARTICLE_SNAPSHOT_APPEND_INCOMPLETE");
  return response.results;
}
async function appendTree(bindings:FullArticleBindings,parent:string,children:SnapshotNotionBlock[]){
  // Append shallow nodes in bounded API batches. Where possible append a
  // wrapper with its native leaf children in one request. Long lists and
  // oversized JSON are never silently truncated.
  for(let offset=0;offset<children.length;){
    const batch:SnapshotNotionBlock[]=[];const originals:SnapshotNotionBlock[]=[];
    let blockCount=0;
    while(offset<children.length&&batch.length<30){
      const original=children[offset];const nested=ownChildren(original);
      const leafChildren=nested.every(child=>ownChildren(child).length===0);
      const candidate=leafChildren&&nested.length<=100?original:shallow(original);
      const next=[...batch,candidate];
      const nextCount=blockCount+1+ownChildren(candidate).length;
      if(nextCount>900||new TextEncoder().encode(JSON.stringify({children:next})).length>400_000){
        if(!batch.length){
          if(candidate===original&&nested.length){
            batch.push(shallow(original));originals.push(original);offset++;
            break;
          }
          throw Error("ARTICLE_SNAPSHOT_NOTION_BLOCK_LIMIT");
        }
        break;
      }
      batch.push(candidate);originals.push(original);blockCount=nextCount;offset++;
    }
    const created=await append(bindings,parent,batch);
    for(let i=0;i<created.length;i++){
      const remaining=ownChildren(originals[i]);
      if(remaining.length&&!ownChildren(batch[i]).length)await appendTree(bindings,created[i].id,remaining);
    }
  }
}
async function removeBlock(bindings:FullArticleBindings,id:string){
  await notionRequest(bindings,"/blocks/"+encodeURIComponent(id),{method:"DELETE"});
}
async function replaceBodyAndProperties(bindings:FullArticleBindings,pageId:string,snapshot:ArticleFullSnapshot,properties:NotionSnapshotProperties,checkDestination:()=>Promise<void>){
  const roots=await listChildren(bindings,pageId);
  const old=roots.filter(b=>b.type==="toggle"&&label(b)===ACTIVE);
  // New Admin articles and migration may have no managed region yet.
  // Only reserved roots are replaced; unrelated legacy notes are untouched.
  for(const b of roots.filter(b=>b.type==="toggle"&&label(b)===STAGING))await removeBlock(bindings,b.id);
  const [staging]=await append(bindings,pageId,[toggle(STAGING)]);
  await appendTree(bindings,staging.id,encodeSnapshotBody(snapshot,SITE_URL));
  await checkDestination(); // no destructive write until the destination preimage is still current
  await notionRequest(bindings,"/pages/"+encodeURIComponent(pageId),{method:"PATCH",body:JSON.stringify({properties})});
  await notionRequest(bindings,"/blocks/"+encodeURIComponent(staging.id),{method:"PATCH",body:JSON.stringify({toggle:{rich_text:text(ACTIVE)}})});
  // Retain the former body, including a potentially concurrent human edit.
  // The canonical root alone is read by the new editor; no old body is deleted.
  for(const b of old)await notionRequest(bindings,"/blocks/"+encodeURIComponent(b.id),{method:"PATCH",body:JSON.stringify({toggle:{rich_text:text("Psipedia | záloha "+b.id)}})});
}
function storedMediaKey(url:string|null):string|null{
  if(!url?.startsWith("/media/"))return null;
  const key=url.slice(7);
  if(!key||!/^[-A-Za-z0-9_./]+$/.test(key)||key.split("/").some(part=>!part||part===".."||part==="."))throw Error("ARTICLE_SNAPSHOT_MEDIA_KEY_INVALID");
  return key;
}
async function relationIds(bindings:FullArticleBindings,page:Page,name:string):Promise<string[]>{
  const property=page.properties?.[name];
  if(!property||property.type!=="relation"||!Array.isArray(property.relation))throw Error("ARTICLE_SNAPSHOT_RELATION_MISSING:"+name);
  let entries=property.relation;
  if(property.has_more===true){
    if(typeof property.id!=="string")throw Error("ARTICLE_SNAPSHOT_RELATION_ID_MISSING");
    entries=[];let cursor:string|null=null;
    do{
      const query=new URLSearchParams({page_size:"100"});
      if(cursor)query.set("start_cursor",cursor);
      const response:List<{type?:string;relation?:{id:string}}>=await notionRequest(bindings,"/pages/"+encodeURIComponent(page.id)+"/properties/"+encodeURIComponent(decodeURIComponent(property.id))+"?"+query);
      if(!Array.isArray(response.results)||typeof response.has_more!=="boolean"||
         (response.has_more&&(!response.next_cursor||response.next_cursor===cursor)))throw Error("ARTICLE_SNAPSHOT_RELATION_READ_INCOMPLETE");
      for(const row of response.results){
        if(row.type!=="relation"||!row.relation)throw Error("ARTICLE_SNAPSHOT_RELATION_READ_INCOMPLETE");
        entries.push(row.relation);
      }
      cursor=response.has_more?response.next_cursor!:null;
    }while(cursor);
  }
  const ids=entries.map(value=>obj(value).id);
  if(ids.some(id=>typeof id!=="string"||!validId(id)))throw Error("ARTICLE_SNAPSHOT_RELATION_INVALID");
  return [...new Set(ids as string[])];
}
async function breedIds(db:D1Database,bindings:FullArticleBindings,pageIds:string[]){
  if(!pageIds.length)return [];
  if(!bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID)throw Error("ARTICLE_SNAPSHOT_BREED_SOURCE_MISSING");
  const result:number[]=[];
  for(const id of pageIds){
    const row=await db.prepare("SELECT breed_id FROM breed_notion_workcopy_links WHERE lower(replace(work_notion_page_id,'-',''))=? AND status='ACTIVE' AND lower(replace(work_data_source_id,'-',''))=?").bind(normalizedId(id),normalizedId(bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID)).first<{breed_id:number}>();
    if(!row?.breed_id)throw Error("ARTICLE_SNAPSHOT_BREED_LINK_MISSING");
    result.push(row.breed_id);
  }
  return [...new Set(result)];
}
async function breedPages(db:D1Database,bindings:FullArticleBindings,ids:number[]){
  if(!ids.length)return [];
  if(!bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID)throw Error("ARTICLE_SNAPSHOT_BREED_SOURCE_MISSING");
  const result:{id:string}[]=[];
  for(const id of ids){
    const row=await db.prepare("SELECT work_notion_page_id FROM breed_notion_workcopy_links WHERE breed_id=? AND status='ACTIVE' AND lower(replace(work_data_source_id,'-',''))=?").bind(id,normalizedId(bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID)).first<{work_notion_page_id:string}>();
    if(!row||!validId(row.work_notion_page_id))throw Error("ARTICLE_SNAPSHOT_BREED_LINK_MISSING");
    result.push({id:row.work_notion_page_id});
  }
  return result;
}
function topicIds(page:Page,taxonomy:RuntimeOptions){
  const p=page.properties?.["Témy článku"];
  if(!p||p.type!=="multi_select"||!Array.isArray(p.multi_select))throw Error("ARTICLE_SNAPSHOT_TOPICS_MISSING");
  return [...new Set(p.multi_select.map(item=>{
    const names=taxonomy.topics.filter(t=>t.label===obj(item).name);
    if(names.length!==1)throw Error("ARTICLE_SNAPSHOT_TOPIC_UNKNOWN");
    return names[0].id;
  }))];
}
function topicNames(ids:number[],taxonomy:RuntimeOptions){
  return ids.map(id=>{
    const found=taxonomy.topics.find(t=>t.id===id);
    if(!found)throw Error("ARTICLE_SNAPSHOT_TOPIC_UNKNOWN");
    return {name:found.label};
  });
}
async function readNotionSnapshot(db:D1Database,bindings:FullArticleBindings,page:Page,taxonomy:RuntimeOptions):Promise<ArticleFullSnapshot>{
  const scalars=decodeNotionArticleScalars(page.properties??{},taxonomy);
  const body=await readBody(bindings,page.id);
  const snapshot:ArticleFullSnapshot={...scalars,...body,
    imageKey:storedMediaKey(scalars.imageUrl),ogImageKey:storedMediaKey(scalars.ogImageUrl),
    relatedBreedIds:await breedIds(db,bindings,await relationIds(bindings,page,"Prepojené plemená")),
    topicIds:topicIds(page,taxonomy),
  };
  assertCompleteArticleSnapshot(snapshot);
  return snapshot;
}
async function verified(db:D1Database,mapping:Mapping):Promise<VerifiedArticleRevision|null>{
  return db.prepare("SELECT admin_digest,notion_digest FROM article_full_snapshot_verified WHERE article_id=? AND notion_page_id=?").bind(mapping.article_id,mapping.notion_page_id).first<VerifiedArticleRevision>();
}
async function preserve(db:D1Database,mapping:Mapping,direction:"admin"|"notion"|"concurrent"|"unseeded",admin:ArticleFullSnapshot,notion:ArticleFullSnapshot,ad:string,nd:string){
  const result=await db.prepare("INSERT OR IGNORE INTO article_full_snapshot_revisions(article_id,notion_page_id,direction,admin_digest,notion_digest,admin_snapshot_json,notion_snapshot_json,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(mapping.article_id,mapping.notion_page_id,direction,ad,nd,articleRevisionPayload(admin),articleRevisionPayload(notion),new Date().toISOString()).run();
  if(!result.success)throw Error("ARTICLE_SNAPSHOT_BACKUP_FAILED");
}
async function receipt(db:D1Database,bindings:FullArticleBindings,mapping:Mapping,ad:string,nd:string){
  if(ad!==nd)throw Error("ARTICLE_SNAPSHOT_READBACK_MISMATCH");
  const now=new Date().toISOString();
  // Both full snapshots have been read back and matched. Metadata alone
  // is never a successful transfer or a fresh editorial revision.
  await db.batch([
    db.prepare("INSERT INTO article_full_snapshot_verified(article_id,notion_page_id,admin_digest,notion_digest,verified_at) VALUES(?,?,?,?,?) ON CONFLICT(article_id) DO UPDATE SET notion_page_id=excluded.notion_page_id,admin_digest=excluded.admin_digest,notion_digest=excluded.notion_digest,verified_at=excluded.verified_at").bind(mapping.article_id,mapping.notion_page_id,ad,nd,now),
    db.prepare("UPDATE article_notion_sync SET last_synced_at=?,updated_at=? WHERE article_id=? AND notion_page_id=?").bind(now,now,mapping.article_id,mapping.notion_page_id),
  ]);
  await notionRequest(bindings,"/pages/"+encodeURIComponent(mapping.notion_page_id),{method:"PATCH",body:JSON.stringify({properties:{"Sync stav":{select:{name:"Synchronizované"}},"Sync chyba":{rich_text:[]},"Posledný sync":{date:{start:now}}}})});
}
async function setWaiting(bindings:FullArticleBindings,pageId:string,error?:string){
  await notionRequest(bindings,"/pages/"+encodeURIComponent(pageId),{method:"PATCH",body:JSON.stringify({properties:{"Sync stav":{select:{name:error?"Chyba":"Čaká na sync"}},"Sync chyba":{rich_text:error?text(error):[]}}})});
}
async function adminSnapshot(id:number){
  const article=await getManagedArticleById(id);
  if(!article)throw Error("ARTICLE_SNAPSHOT_SOURCE_MISSING");
  return {article,snapshot:articleFullSnapshot(article)};
}
async function readPair(db:D1Database,bindings:FullArticleBindings,mapping:Mapping,taxonomy:RuntimeOptions){
  const a=await adminSnapshot(mapping.article_id);
  const page=await ownedPage(bindings,mapping.notion_page_id);
  assertPageIdentity(page,mapping);
  const n=await readNotionSnapshot(db,bindings,page,taxonomy);
  return {...a,notion:n,adminDigest:await articleRevisionDigest(a.snapshot),notionDigest:await articleRevisionDigest(n)};
}
async function outboundProperties(db:D1Database,bindings:FullArticleBindings,id:number,snapshot:ArticleFullSnapshot,taxonomy:RuntimeOptions){
  const properties=encodeNotionArticleScalars(snapshot,taxonomy);
  properties["Prepojené plemená"]={relation:await breedPages(db,bindings,snapshot.relatedBreedIds)};
  properties["Témy článku"]={multi_select:topicNames(snapshot.topicIds,taxonomy)};
  properties["Psipedia ID"]={rich_text:text(String(id))};
  return properties;
}

/** Read-only observation of the two editor contents; writes only an internal
 * baseline row, never article fields, Notion properties or success receipts.
 * Existing legacy Notion pages require the legacy read adapter before this
 * can be used. Do not initialize a baseline after transfers have started.
 */
export async function observeArticleCutoverBaseline(db:D1Database,bindings:FullArticleBindings,articleId:number){
  const mapping=await mappingByArticle(db,articleId);
  if(!mapping)throw Error("ARTICLE_SNAPSHOT_LINK_MISSING");
  const pair=await readPair(db,bindings,mapping,await options(db));
  const result=await db.prepare("INSERT INTO article_full_snapshot_verified(article_id,notion_page_id,admin_digest,notion_digest,verified_at) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM article_full_snapshot_control WHERE id=1 AND enabled=1) ON CONFLICT(article_id) DO NOTHING").bind(mapping.article_id,mapping.notion_page_id,pair.adminDigest,pair.notionDigest,new Date().toISOString()).run();
  if(!result.success)throw Error("ARTICLE_SNAPSHOT_BASELINE_FAILED");
  return {articleId,observed:result.meta?.changes===1,equal:pair.adminDigest===pair.notionDigest};
}

/** All jobs are wakeups: their arrival order is not authority. Transfer the
 * one editor whose entire canonical snapshot changed since the verified
 * agreement; if both changed, preserve both. No status or pilot exceptions.
 */
export async function runArticleFullSnapshot(db:D1Database,bindings:FullArticleBindings,job:ArticleSnapshotJob):Promise<void>{
  const taxonomy=await options(db);
  let mapping=job.source==="admin"?await mappingByArticle(db,job.articleId):await mappingByPage(db,job.notionPageId);
  if(!mapping){
    if(job.source==="admin"){
      const a=await adminSnapshot(job.articleId);
      const properties=await outboundProperties(db,bindings,job.articleId,a.snapshot,taxonomy);
      mapping=await ensureNotionPage(db,bindings,job.articleId,properties);
      const page=await ownedPage(bindings,mapping.notion_page_id);
      assertPageIdentity(page,mapping);
      // A recovered page might already have content. Never silently replace it.
      if((await listChildren(bindings,page.id)).some(b=>b.type==="toggle"&&label(b)===ACTIVE))throw Error("ARTICLE_SNAPSHOT_BASELINE_REQUIRED");
      const initial=JSON.stringify(page.properties);
      await replaceBodyAndProperties(bindings,page.id,a.snapshot,properties,async()=>{
        const latest=await ownedPage(bindings,page.id);
        // Compare only editable properties here; staging may change page timestamps.
        if(JSON.stringify(latest.properties)!==initial)throw Error("ARTICLE_SNAPSHOT_DESTINATION_CHANGED");
      });
    }else{
      const page=await ownedPage(bindings,job.notionPageId);
      assertPageIdentity(page,null);
      const snapshot=await readNotionSnapshot(db,bindings,page,taxonomy);
      const saved=await createManagedArticleFullSnapshot(snapshot,page.id);
      mapping={article_id:saved.id,notion_page_id:page.id};
      const metadata:NotionSnapshotProperties={"Psipedia ID":{rich_text:text(String(saved.id))}};
      if(!snapshot.slug.trim())metadata.Slug={rich_text:text(saved.slug)};
      await notionRequest(bindings,"/pages/"+encodeURIComponent(page.id),{method:"PATCH",body:JSON.stringify({properties:metadata})});
    }
    const result=await readPair(db,bindings,mapping,taxonomy);
    if(result.adminDigest!==result.notionDigest){
      await preserve(db,mapping,"unseeded",result.snapshot,result.notion,result.adminDigest,result.notionDigest);
      await setWaiting(bindings,mapping.notion_page_id,"ARTICLE_SNAPSHOT_READBACK_MISMATCH");
      throw Error("ARTICLE_SNAPSHOT_READBACK_MISMATCH");
    }
    await receipt(db,bindings,mapping,result.adminDigest,result.notionDigest);
    return;
  }
  const pair=await readPair(db,bindings,mapping,taxonomy);
  const baseline=await verified(db,mapping);
  const direction=chooseArticleRevision(baseline,pair.adminDigest,pair.notionDigest);
  if(direction==="unchanged"){
    // At cutover the individually observed editor revisions may differ.
    // An unchanged divergent pair is a true no-op, not a successful sync.
    if(pair.adminDigest===pair.notionDigest&&(!baseline||baseline.admin_digest!==pair.adminDigest||baseline.notion_digest!==pair.notionDigest))
      await receipt(db,bindings,mapping,pair.adminDigest,pair.notionDigest);
    return;
  }
  await preserve(db,mapping,direction,pair.snapshot,pair.notion,pair.adminDigest,pair.notionDigest);
  if(direction==="concurrent"||direction==="unseeded"){
    const code=direction==="concurrent"?"ARTICLE_SNAPSHOT_CONCURRENT_EDITS":"ARTICLE_SNAPSHOT_BASELINE_REQUIRED";
    await setWaiting(bindings,mapping.notion_page_id,code);
    throw Error(code);
  }
  const linked=mapping;
  await setWaiting(bindings,linked.notion_page_id);
  if(direction==="admin"){
    const properties=await outboundProperties(db,bindings,linked.article_id,pair.snapshot,taxonomy);
    await replaceBodyAndProperties(bindings,linked.notion_page_id,pair.snapshot,properties,async()=>{
      const latest=await readPair(db,bindings,linked,taxonomy);
      if(latest.adminDigest!==pair.adminDigest||latest.notionDigest!==pair.notionDigest)throw Error("ARTICLE_SNAPSHOT_DESTINATION_CHANGED");
    });
  }else{
    const latest=await readPair(db,bindings,linked,taxonomy);
    if(latest.adminDigest!==pair.adminDigest||latest.notionDigest!==pair.notionDigest)throw Error("ARTICLE_SNAPSHOT_DESTINATION_CHANGED");
    const saved=await replaceManagedArticleFullSnapshot(linked.article_id,pair.notion,latest.article);
    if(!saved)throw Error("ARTICLE_SNAPSHOT_DESTINATION_MISSING");
  }
  const result=await readPair(db,bindings,linked,taxonomy);
  const expected=direction==="admin"?pair.adminDigest:pair.notionDigest;
  if(result.adminDigest!==expected||result.notionDigest!==expected){
    await preserve(db,linked,"concurrent",result.snapshot,result.notion,result.adminDigest,result.notionDigest);
    await setWaiting(bindings,linked.notion_page_id,"ARTICLE_SNAPSHOT_READBACK_MISMATCH");
    throw Error("ARTICLE_SNAPSHOT_READBACK_MISMATCH");
  }
  await receipt(db,bindings,linked,result.adminDigest,result.notionDigest);
}
