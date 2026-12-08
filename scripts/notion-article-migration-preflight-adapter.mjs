import {auditArticleMigration} from "./notion-article-migration-preflight.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const timestamp=x=>typeof x==="string"&&iso.test(x)&&Number.isFinite(Date.parse(x));
const unknown={state:"unknown"}, empty={state:"empty"}, val=value=>({state:"value",value});
const queries=Object.freeze({
  articles:"SELECT id, slug, status, published_at FROM managed_articles ORDER BY id LIMIT ?",
  registry:"SELECT notion_page_id, article_id FROM article_notion_sync ORDER BY notion_page_id LIMIT ?",
  counts:"SELECT (SELECT COUNT(*) FROM managed_articles) AS articles, (SELECT COUNT(*) FROM article_notion_sync) AS registry",
});
function rich(page,key) {
  const prop=page.properties?.[key], cells=prop?.rich_text;
  if(prop?.type!=="rich_text"||!Array.isArray(cells)||prop.has_more===true||cells.length>=25||
     cells.some(r=>r?.type!=="text"||typeof r.plain_text!=="string")) return unknown;
  const s=cells.map(r=>r.plain_text).join("");
  return s===""?empty:s===s.trim()?val(s):unknown;
}
function notionRow(p,source){
  if(p?.object!=="page"||typeof p.id!=="string"||!uuid.test(p.id)||
    typeof p.archived!=="boolean"||typeof p.in_trash!=="boolean"||p.parent?.type!=="data_source_id"||
    p.parent?.data_source_id?.toLowerCase?.()!==source) throw Error("NOTION_ARTICLE_UNVERIFIED_PAGE");
  const slug=rich(p,"Slug"), state=p.properties?.Stav, date=p.properties?.["Dátum publikácie"];
  // Ready is also used for scheduled rows by the canonical publication mirror.
  const published=state?.type==="select"&&state.select?.name==="Publikované";
  const publicationDate=!published||date?.type!=="date"?unknown:
    date.date===null?empty:
    timestamp(date.date?.start)&&date.date.end==null&&date.date.time_zone==null?val(date.date.start):unknown;
  return {id:p.id,parentDataSourceId:source,archived:p.archived,inTrash:p.in_trash,slug:slug.value,
    psipediaId:rich(p,"Psipedia ID"),fields:{slug,status:published?val("published"):unknown,publishedAt:publicationDate}};
}
function adminRow(r,now){
  const d=r?.published_at;
  const status=["draft","scheduled","published"].includes(r?.status)?r.status:null;
  // Same public boundary as lib/article-effective-status.ts; not stored status parity.
  const effective=status==="scheduled"&&timestamp(d)&&Date.parse(d)<=now?"published":status;
  return {id:r?.id,slug:r?.slug,fields:{slug:typeof r?.slug==="string"?val(r.slug):unknown,
    status:effective?val(effective):unknown,publishedAt:d===null?empty:timestamp(d)?val(d):unknown}};
}
async function scanNotion(request,source,limit) {
  const cursors=new Set(), pages=[];
  let cursor;
  do{
    // Notion officially uses POST for this read-only query endpoint.
    const response=await request("/data_sources/"+source+"/query",
      {method:"POST",body:{page_size:100,...(cursor?{start_cursor:cursor}:{})}});
    if(response?.object!=="list"||!Array.isArray(response.results)||
      response.results.length>100||typeof response.has_more!=="boolean")
      throw Error("NOTION_ARTICLE_INVALID_RESPONSE");
    for(const row of response.results) pages.push(notionRow(row,source));
    if(pages.length>limit) throw Error("NOTION_ARTICLE_LIMIT");
    if(!response.has_more) {
      if(response.next_cursor!==null) throw Error("NOTION_ARTICLE_INVALID_CURSOR");
      return pages;
    }
    cursor=response.next_cursor;
    if(!response.results.length||typeof cursor!=="string"||!cursor.length||cursors.has(cursor)||cursors.size>=limit)
      throw Error("NOTION_ARTICLE_INVALID_CURSOR");
    cursors.add(cursor);
  }while(true);
}
async function counts(readD1) {
  const r=await readD1(queries.counts,[]);
  if(!Array.isArray(r)||r.length!==1||!["articles","registry"].every(k=>Number.isSafeInteger(r[0]?.[k])&&r[0][k]>=0))
    throw Error("D1_ARTICLE_INVALID_COUNTS");
  return r[0];
}
/**
 * Transports are injected and already authorized. readD1 returns rows only,
 * throwing on partial updates/errors; adapter SQL and route are fixed. Number
 * stability is checked, not cross-system atomicity or production parity.
 */
export async function inspectArticleMigrationReadOnly({dataSourceId,requestNotion,readD1,asOf,limit=5000}) {
  if(typeof dataSourceId!=="string"||!uuid.test(dataSourceId)||typeof requestNotion!=="function"||
     typeof readD1!=="function"||!timestamp(asOf)||!Number.isSafeInteger(limit)||limit<1||limit>20000)
    throw Error("INVALID_ARTICLE_PREFLIGHT_CONFIG");
  const source=dataSourceId.toLowerCase(), t=Date.parse(asOf);
  const a=await counts(readD1);
  if(a.articles>limit||a.registry>limit) throw Error("D1_ARTICLE_LIMIT");
  const notion=await scanNotion(requestNotion,source,limit);
  const articles=await readD1(queries.articles,[limit+1]), registry=await readD1(queries.registry,[limit+1]);
  const b=await counts(readD1);
  if(!Array.isArray(articles)||!Array.isArray(registry)||articles.length!==a.articles||
    registry.length!==a.registry||b.articles!==a.articles||b.registry!==a.registry)
    throw Error("D1_ARTICLE_CHANGED_OR_TRUNCATED");
  return {scope:"article_identity_and_effective_publication_only",asOf:new Date(t).toISOString(),
    comparison:auditArticleMigration({notion,articles:articles.map(row=>adminRow(row,t)),
      registry,dataSourceId:source,inventoryComplete:true})};
}
