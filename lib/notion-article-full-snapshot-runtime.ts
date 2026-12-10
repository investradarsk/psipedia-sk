import { articleFullSnapshot, transferFullArticle, assertCompleteArticleSnapshot, type ArticleFullSnapshot, type ArticleSnapshotJob } from "./article-full-snapshot.ts";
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
async function replaceBodyAndProperties(bindings:FullArticleBindings,pageId:string,snapshot:ArticleFullSnapshot,properties:NotionSnapshotProperties){
  const roots=await listChildren(bindings,pageId);
  const old=roots.filter(b=>b.type==="toggle"&&label(b)===ACTIVE);
  // New Admin articles and migration may have no managed region yet.
  // Only reserved roots are replaced; unrelated legacy notes are untouched.
  for(const b of roots.filter(b=>b.type==="toggle"&&label(b)===STAGING))await removeBlock(bindings,b.id);
  const [staging]=await append(bindings,pageId,[toggle(STAGING)]);
  await appendTree(bindings,staging.id,encodeSnapshotBody(snapshot,SITE_URL));
  await notionRequest(bindings,"/pages/"+encodeURIComponent(pageId),{method:"PATCH",body:JSON.stringify({properties})});
  await notionRequest(bindings,"/blocks/"+encodeURIComponent(staging.id),{method:"PATCH",body:JSON.stringify({toggle:{rich_text:text(ACTIVE)}})});
  for(const b of old)await removeBlock(bindings,b.id);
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
async function receipt(db:D1Database,mapping:Mapping){
  const now=new Date().toISOString();
  await db.prepare("UPDATE article_notion_sync SET last_synced_at=?,updated_at=? WHERE article_id=? AND notion_page_id=?").bind(now,now,mapping.article_id,mapping.notion_page_id).run();
}

/** Queue owns serialization, retries and echo suppression. Never compare
 * previous content, approval state, or historical field values. */
export async function runArticleFullSnapshot(db:D1Database,bindings:FullArticleBindings,job:ArticleSnapshotJob):Promise<void>{
  const taxonomy=await options(db);
  let mapping=job.source==="admin"?await mappingByArticle(db,job.articleId):await mappingByPage(db,job.notionPageId);
  let sourcePage:Page|undefined;
  await transferFullArticle(job,{
    readAdmin:async id=>{
      const article=await getManagedArticleById(id);
      if(!article)throw Error("ARTICLE_SNAPSHOT_SOURCE_MISSING");
      return articleFullSnapshot(article);
    },
    readNotion:async id=>{
      const page=await ownedPage(bindings,id);
      assertPageIdentity(page,mapping);
      sourcePage=page;
      const scalars=decodeNotionArticleScalars(page.properties??{},taxonomy);
      const body=await readBody(bindings,page.id);
      const snapshot:ArticleFullSnapshot={...scalars,...body,
        imageKey:storedMediaKey(scalars.imageUrl),ogImageKey:storedMediaKey(scalars.ogImageUrl),
        relatedBreedIds:await breedIds(db,bindings,await relationIds(bindings,page,"Prepojené plemená")),
        topicIds:topicIds(page,taxonomy),
      };
      assertCompleteArticleSnapshot(snapshot);
      return snapshot;
    },
    replaceNotion:async(id,snapshot)=>{
      const properties=encodeNotionArticleScalars(snapshot,taxonomy);
      properties["Prepojené plemená"]={relation:await breedPages(db,bindings,snapshot.relatedBreedIds)};
      properties["Témy článku"]={multi_select:topicNames(snapshot.topicIds,taxonomy)};
      properties["Psipedia ID"]={rich_text:text(String(id))};
      mapping=mapping??await ensureNotionPage(db,bindings,id,properties);
      const page=await ownedPage(bindings,mapping.notion_page_id);
      assertPageIdentity(page,mapping);
      await replaceBodyAndProperties(bindings,page.id,snapshot,properties);
      await receipt(db,mapping);
    },
    replaceAdmin:async(id,snapshot)=>{
      if(!sourcePage)throw Error("ARTICLE_SNAPSHOT_SOURCE_MISSING");
      let savedSlug:string;
      if(mapping){
        const saved=await replaceManagedArticleFullSnapshot(mapping.article_id,snapshot);
        if(!saved)throw Error("ARTICLE_SNAPSHOT_DESTINATION_MISSING");
        savedSlug=saved.slug;
      }else{
        const saved=await createManagedArticleFullSnapshot(snapshot,id);
        mapping={article_id:saved.id,notion_page_id:id};
        savedSlug=saved.slug;
      }
      // A new template has an empty slug; Admin derives a valid URL once.
      // Write the generated identity/address back, not a second content sync.
      const metadata:NotionSnapshotProperties={};
      if(!pageIdentity(sourcePage))metadata["Psipedia ID"]={rich_text:text(String(mapping.article_id))};
      if(!snapshot.slug.trim())metadata.Slug={rich_text:text(savedSlug)};
      if(Object.keys(metadata).length)await notionRequest(bindings,"/pages/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({properties:metadata})});
      await receipt(db,mapping);
    },
  });
}
