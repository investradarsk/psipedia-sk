/**
 * Pure, offline article comparison; no I/O, credentials, publishing or mutation.
 *
 * Adapters must independently hydrate active Notion pages and canonical D1 rows.
 * Each adapter emits { fields: { [key]: { state:"value", value } |
 * { state:"empty" } | {state:"unknown"} } }, after applying the real importer's
 * semantics. Missing/incomplete cells are unknown, not empty.
 *
 * Notion: { id, parentDataSourceId, archived?, inTrash?, psipediaId:
 * {state:"value", value:id} or {state:"empty"} or {state:"unknown"}, slug, fields }
 * D1: { id (positive integer), slug, fields }
 * Registry: SQL rows { notion_page_id, article_id }.
 * Do not pass an unverified Notion workflow status as canonical publication status:
 * Ready / Na kontrolu do not prove any D1 publication state. Similarly use stable,
 * verified media identity, never temporary signed URLs as import target URLs.
 */
export const ARTICLE_AUDIT_FIELDS = Object.freeze({
  content: Object.freeze(["title","slug","excerpt","intro","introRichText","blocks","socialCaption","contentUpdatedAt","showUpdated"]),
  placement: Object.freeze(["category","portalSection","portalSubpage","newsCategory"]),
  seo: Object.freeze(["seoTitle","metaDescription","focusKeyword","canonicalUrl","noindex","ogTitle","ogDescription"]),
  media: Object.freeze(["coverAssetIdentity","ogAssetIdentity","imageAlt","imageCaption","imageCredit","imageCreditUrl"]),
  relations: Object.freeze(["relatedBreedIds"]),
  lifecycle: Object.freeze(["status","publishedAt"]),
});
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const COMPACT = /^[a-f0-9]{32}$/i;
const normalId = (id) => typeof id==="string"&&(UUID.test(id)||COMPACT.test(id))
  ? id.replaceAll("-","").toLowerCase() : null;
const numericId = (id) => {
  if(typeof id==="string" && /^[1-9]\d*$/.test(id)) id=Number(id);
  return Number.isSafeInteger(id)&&id>0?id:null;
};
const canonicalSlug = (slug) => typeof slug==="string"&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)?slug:null;
const own = (o,k) => Object.hasOwn(o,k);
const mandatory = new Set(["title","slug","category","portalSection","status","noindex","showUpdated"]);
function index(rows,key) {
  const result=new Map();
  for(const row of rows) {
    const k=key(row);
    if(k===null) continue;
    if(!result.has(k)) result.set(k,[]);
    result.get(k).push(row);
  }
  return result;
}
function canonical(value) {
  if(value===null||typeof value==="string"||typeof value==="boolean"||Number.isFinite(value)) return JSON.stringify(value);
  if(Array.isArray(value)) return "["+Array.from(value,canonical).join(",")+"]";
  if(value&&typeof value==="object"&&Object.getPrototypeOf(value)===Object.prototype) {
    return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
  }
  throw Error("UNCANONICAL_ARTICLE_CELL");
}
function readCell(row,key){
  const cell=row.fields&&own(row.fields,key)?row.fields[key]:null;
  if(cell?.state==="empty") return {state:mandatory.has(key)?"unknown":"empty"};
  if(cell?.state!=="value"||!own(cell,"value")||cell.value===null) return {state:"unknown"};
  const v=cell.value;
  if(["title","category","portalSection"].includes(key)&&(typeof v!=="string"||!v.trim())) return {state:"unknown"};
  if(key==="slug"&&canonicalSlug(v)!==canonicalSlug(row.slug)) return {state:"unknown"};
  if(key==="slug"&&!canonicalSlug(v)) return {state:"unknown"};
  if(key==="status"&&!["draft","scheduled","published"].includes(v)) return {state:"unknown"};
  if(key==="publishedAt" && (typeof v!=="string"||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||
    !Number.isFinite(Date.parse(v)))) return {state:"unknown"};
  if(["coverAssetIdentity","ogAssetIdentity"].includes(key)&&
    (typeof v!=="string"||!v.trim()||/^https?:\/\//i.test(v))) return {state:"unknown"};
  if(["noindex","showUpdated"].includes(key)&&typeof v!=="boolean") return {state:"unknown"};
  try{return {state:"value",canon:canonical(key==="publishedAt"?new Date(v).toISOString():v)};}
  catch{return {state:"unknown"};}
}
export function auditArticleMigration({
  notion, articles, registry, dataSourceId, inventoryComplete=false,
}) {
  const source=normalId(dataSourceId);
  if(!source||![notion,articles,registry].every(Array.isArray)) throw Error("INVALID_ARTICLE_INVENTORY");
  const groups=Object.fromEntries(Object.entries(ARTICLE_AUDIT_FIELDS).map(([k,fields])=>[k,{
    mappedFields:fields.length,expected:0,compared:0,matched:0,different:0,unknown:0,unknownNotion:0,unknownAdmin:0,sourceClears:0,agreementPercent:null,
  }]));
  const issues={};
  const add= (key,n=1) => {issues[key]=(issues[key]??0)+n;};
  const active=notion.filter(p=>!p?.archived&&!p?.inTrash);
  const scope=active.filter(p=>normalId(p?.parentDataSourceId)===source&&normalId(p?.id));
  for (const p of active) {
    if(!normalId(p?.id)||normalId(p?.parentDataSourceId)!==source) add("unverifiedNotionPage");
  }
  const nByPage=index(scope,p=>normalId(p.id));
  const nById=index(scope,p=>p.psipediaId?.state==="value"?numericId(p.psipediaId.value):null);
  const nBySlug=index(scope,p=>canonicalSlug(p.slug));
  const aById=index(articles,a=>numericId(a?.id));
  const aBySlug=index(articles,a=>canonicalSlug(a?.slug));
  const rByPage=index(registry,r=>normalId(r?.notion_page_id));
  const rById=index(registry,r=>numericId(r?.article_id));
  for(const a of articles) if(!numericId(a?.id)) add("invalidAdminId");
  for(const r of registry) {
    if(!normalId(r?.notion_page_id)) add(typeof r?.notion_page_id==="string"&&r.notion_page_id.startsWith("first-copy:")
      ?"registryFirstCopyPending":"invalidRegistryPage");
    const targetId=numericId(r?.article_id);
    if(!targetId) add("invalidRegistryArticleId");
    else if(!aById.has(targetId)) add("orphanRegistryArticleId");
  }
  const dup = (m) => [...m.values()].filter(rs=>rs.length>1).length;
  for(const [key,map] of Object.entries({
    duplicateNotionPageIds:nByPage, duplicateNotionDeclaredIds:nById, duplicateNotionSlugs:nBySlug,
    duplicateAdminArticleIds:aById, duplicateAdminSlugs:aBySlug,
    duplicateRegistryPageIds:rByPage, duplicateRegistryArticleIds:rById,
  })) issues[key]=dup(map);
  let paired=0, missingAdminConfirmed=0, unresolvedNotion=0;
  const topicIds=new Set();
  for (const p of scope) {
    const page=normalId(p.id);
    const declared=numericId(p.psipediaId?.value);
    const blank=p.psipediaId?.state==="empty";
    const slug=canonicalSlug(p.slug);
    if(nByPage.get(page).length!==1) {unresolvedNotion++;continue;}
    if(!blank&&(p.psipediaId?.state!=="value"||declared===null)) {
      add("unknownOrInvalidPsipediaId");unresolvedNotion++;continue;
    }
    const links=rByPage.get(page)??[];
    if(!links.length){
      if(!blank){add("declaredIdWithoutRegistry");unresolvedNotion++;continue;}
      // A missing projection is not a create signal; neither is a matching slug.
      if(!slug||(nBySlug.get(slug)?.length??0)!==1||aBySlug.has(slug)){
        add("unmappedSlugConflictOrUnknown");unresolvedNotion++;continue;
      }
      missingAdminConfirmed++;
      continue;
    }
    const id=numericId(links[0]?.article_id);
    if(links.length!==1||id===null||(rById.get(id)?.length??0)!==1||
       blank||declared!==id||(nById.get(id)?.length??0)!==1) {
      add("ownershipConflict");unresolvedNotion++;continue;
    }
    const target=aById.get(id)??[];
    if(target.length!==1) {
      add(target.length?"ambiguousAdminRow":"mappedAdminRowNotFound");
      unresolvedNotion++;continue;
    }
    paired++;
    topicIds.add(id);
    for(const [group,keys] of Object.entries(ARTICLE_AUDIT_FIELDS)){
      const stats=groups[group];
      for(const key of keys){
        stats.expected++;
        const n=readCell(p,key),d=readCell(target[0],key);
        if(n.state==="unknown"||d.state==="unknown") {
          stats.unknown++;
          if(n.state==="unknown") stats.unknownNotion++;
          if(d.state==="unknown") stats.unknownAdmin++;
          continue;
        }
        stats.compared++;
        if(n.state===d.state&&n.canon===d.canon) stats.matched++;
        else {stats.different++;if(n.state==="empty") stats.sourceClears++;}
      }
    }
  }
  let adminOnly=0, unresolvedAdmin=0;
  for(const [id,rows] of aById){
    if(topicIds.has(id)) continue;
    const links=rById.get(id)??[];
    // Existing link absent from active source is not proof of an Admin-only record.
    if(rows.length!==1||links.length>0||nById.has(id)||!canonicalSlug(rows[0]?.slug)||nBySlug.has(rows[0].slug)){
      unresolvedAdmin+=rows.length;continue;
    }
    adminOnly++;
  }
  const tally={expected:0,compared:0,matched:0,different:0,unknown:0,unknownNotion:0,unknownAdmin:0,sourceClears:0};
  for(const group of Object.values(groups)){
    group.agreementPercent=group.compared?100*group.matched/group.compared:null;
    for(const k of Object.keys(tally)) tally[k]+=group[k];
  }
  const noIdentityAmbiguity=Object.values(issues).every(n=>n===0)&&unresolvedAdmin===0&&unresolvedNotion===0;
  return {inventoryComplete:inventoryComplete===true,
    activeNotion:active.length,admin:articles.length,paired,missingAdminCandidates:missingAdminConfirmed,
    adminOnlyCandidates:adminOnly,unresolvedNotion,unresolvedAdmin,issues,groups,
    totals:{...tally,agreementPercent:tally.compared?100*tally.matched/tally.compared:null},
    verifiedMappedParity:inventoryComplete===true&&active.length>0&&noIdentityAmbiguity&&
      paired===active.length&&tally.expected>0&&tally.unknown===0&&tally.different===0,
  };
}
