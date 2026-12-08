/**
 * Narrow read-only body pairing. Inject the exact converter/normalizers from
 * lib/notion-article-sync.ts, lib/article-blocks.ts, lib/editorial-content.ts
 * and lib/public-editorial-guard.ts via a Worker-context tool or pinned bundle.
 * This module itself imports no services and performs no network calls.
 */
export const ARTICLE_BODY_READ_SQL=`SELECT a.id, a.slug, a.excerpt, a.intro, a.intro_rich_text_json, a.blocks_json,
  a.image_credit, a.image_credit_url, a.category, a.portal_section, a.portal_subpage, a.news_category,
  m.notion_page_id FROM managed_articles a JOIN article_notion_sync m ON m.article_id=a.id WHERE a.id=?`;
const remoteTypes=new Set(["paragraph","heading_1","heading_2","heading_3","bulleted_list_item",
  "numbered_list_item","to_do","quote","callout"]);
const localTypes=new Set(["text","h2","h3","bullet-list","numbered-list","tip","warning","quote"]);
const id=x=>typeof x==="string"&&(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)||/^[0-9a-f]{32}$/i.test(x))
  ?x.toLowerCase().replaceAll("-",""):null;
const textParts=(prop, key)=>prop?.has_more!==true&&Array.isArray(prop?.[key])&&prop[key].length<25&&
  prop[key].every(p=>p?.type==="text"&&typeof p.plain_text==="string");
const observation=(raw)=>raw===null?{state:"empty"}:{state:"value",value:raw};
const unknown=()=>({state:"unknown"});
const code=()=>Object.fromEntries(["excerpt","intro","introRichText","blocks"].map(k=>[k,unknown()]));
const funcs=["convert","normalizeBlocks","publicBlocks","normalizeRichText","legacyRichText","richPlainText","hasCompleteCredit"];
const linkText=(p,k)=>p?.properties?.[k]?.type==="rich_text"&&textParts(p.properties[k],"rich_text")
  ?p.properties[k].rich_text.map(x=>x.plain_text).join(""):null;
function plainExcerpt(x) {
  // richTextPlainText/normalizeText in notion-article-sync.ts; canonical write
  // uses dedicated Perex, NOT notionPageToManagedArticleInput's legacy fallback.
  return x.replace(/\s+/g," ").trim();
}
function parseArray(v) {
  if(typeof v!=="string")return null;
  try {const x=JSON.parse(v);return Array.isArray(x)?x:null;}catch{return null;}
}
function serial(x) {return JSON.parse(JSON.stringify(x));}
function semanticBlocks(blocks) {
  // IDs track editor instances, not public content; links/order/marks remain.
  return blocks.map(({id,...block})=>serial(block));
}
function bodySupportedRemote(blocks) {
  return Array.isArray(blocks)&&blocks.length<=250&&blocks.every(b=>id(b?.id)&&
    b.has_children===false&&remoteTypes.has(b.type)&&textParts(b[b.type],"rich_text"))&&
    new Set(blocks.map(b=>id(b.id))).size===blocks.length;
}
function bodySupportedLocal(blocks) {
  return Array.isArray(blocks)&&blocks.length<=250&&blocks.every(b=>{
    if(!b||!localTypes.has(b.type)||typeof b.id!=="string"||!b.id)return false;
    if(b.type==="h2"||b.type==="h3")return typeof b.text==="string";
    if(b.type==="bullet-list"||b.type==="numbered-list")return Array.isArray(b.items)&&
      b.items.length<=100&&b.items.every(x=>typeof x==="string");
    return typeof b.content==="string";
  });
}
/**
 * Returns private projectable cells, not a log payload. A caller passes these
 * into the redacting comparison core. Full bodies and stable image/relations
 * need a different projection; unknown is never equivalent to source clear.
 */
export function projectArticleBodyPair({page,blocks,d1,dataSourceId,bodyComplete}, canonical) {
  if(!canonical||funcs.some(k=>typeof canonical[k]!=="function"))throw Error("ARTICLE_CANONICAL_ADAPTER_REQUIRED");
  const notion=code(),admin=code();
  const pageId=id(page?.id), source=id(dataSourceId);
  if(!pageId||!source||id(page?.parent?.data_source_id)!==source||page?.parent?.type!=="data_source_id"||
    page?.archived!==false||page?.in_trash!==false||id(d1?.notion_page_id)!==pageId||
    !Number.isSafeInteger(d1.id)||d1.id<1||linkText(page,"Psipedia ID")!==String(d1.id))
    return {reason:"identity_unverified",notion,admin};
  const sourceExcerpt=linkText(page,"Perex");
  if(sourceExcerpt!==null) {
    const value=plainExcerpt(sourceExcerpt);
    notion.excerpt=observation(value||null);
  }
  if(typeof d1.excerpt==="string")admin.excerpt=observation(d1.excerpt||null);
  if(bodyComplete!==true||!bodySupportedRemote(blocks))return {reason:"body_scope_or_completeness",notion,admin};
  const stored=parseArray(d1.blocks_json);
  if(!bodySupportedLocal(stored)||typeof d1.intro!=="string"||
    !(d1.intro_rich_text_json===null||typeof d1.intro_rich_text_json==="string"))
    return {reason:"stored_body_scope_or_completeness",notion,admin};
  const credit=linkText(page,"Kredit fotografie"),creditUrl=page.properties?.["Zdroj obrázka"];
  // Missing/ill-typed photo credit may alter the private attribution filter.
  if(credit===null||creditUrl?.type!=="url"||!(creditUrl.url===null||typeof creditUrl.url==="string"))
    return {reason:"attribution_context_unverified",notion,admin};
  const existing={slug:d1.slug,category:d1.category,portalSection:d1.portal_section,
    portalSubpage:d1.portal_subpage,newsCategory:d1.news_category,
    imageCredit:credit||undefined,imageCreditUrl:creditUrl.url||undefined};
  try {
    const inbound=canonical.convert(page,blocks,existing,undefined,undefined,true);
    if(typeof inbound?.intro!=="string"||!bodySupportedLocal(inbound.blocks))
      return {reason:"canonical_body_scope",notion,admin};
    const rich=canonical.normalizeRichText(inbound.introRichText);
    if(inbound.introRichText!=null&&!rich)return {reason:"source_rich_text_unverified",notion,admin};
    const intro=inbound.intro.trim()||(rich?canonical.richPlainText(rich):"");
    const remoteRich=rich??canonical.legacyRichText(intro);
    const localRich=d1.intro_rich_text_json===null?canonical.legacyRichText(d1.intro)
      :canonical.normalizeRichText(JSON.parse(d1.intro_rich_text_json));
    if(!remoteRich||!localRich)return {reason:"stored_rich_text_unverified",notion,admin};
    const remoteBlocks=canonical.publicBlocks(canonical.normalizeBlocks(inbound.blocks),
      {hasImageCredit:canonical.hasCompleteCredit(inbound.imageCredit,inbound.imageCreditUrl)});
    const localBlocks=canonical.publicBlocks(canonical.normalizeBlocks(stored),
      {hasImageCredit:canonical.hasCompleteCredit(d1.image_credit,d1.image_credit_url)});
    if(!bodySupportedLocal(remoteBlocks)||!bodySupportedLocal(localBlocks))
      return {reason:"normalized_body_scope",notion,admin};
    notion.intro=observation(intro||null);
    admin.intro=observation(d1.intro||null);
    notion.introRichText=observation(serial(remoteRich));
    admin.introRichText=observation(serial(localRich));
    notion.blocks=observation(semanticBlocks(remoteBlocks));
    admin.blocks=observation(semanticBlocks(localBlocks));
    return {reason:null,notion,admin};
  } catch {
    // A converter/JSON failure is never reported as an empty article.
    return {reason:"canonical_body_error",notion,admin};
  }
}
