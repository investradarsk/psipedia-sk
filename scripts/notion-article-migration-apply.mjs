/** Offline/injected one-time apply adapter. No production transport or credentials. */
import {createHash,timingSafeEqual} from "node:crypto";
import {articleSeoFromNotion} from "../lib/notion-article-seo-properties.ts";

const sourceId = "ae042534-c878-427e-bc76-ef587a8c61cf";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const nowMs = x => iso.test(x ?? "") && Number.isFinite(Date.parse(x));
const positive = x => Number.isSafeInteger(x) && x > 0;
const fields = Object.freeze({
  excerpt: ["Perex", "excerpt", 700],
  seoTitle: ["SEO title", "seo_title", 180],
  metaDescription: ["Meta description", "meta_description", 320],
  focusKeyword: ["Hlavné kľúčové slovo", "focus_keyword", 160],
  ogTitle: ["OG title", "og_title", 180],
  ogDescription: ["OG popis", "og_description", 320],
});
const fixedCols = [...Object.values(fields).map(f => f[1])];
const protectedCols = ["slug","status","published_at","title","portal_section","portal_subpage","image_url","image_key","noindex","canonical_url"];
const guard = `
  AND NOT EXISTS (SELECT 1 FROM admin_record_tombstones t WHERE t.kind='articles' AND t.record_id=a.id)
  AND NOT EXISTS (SELECT 1 FROM article_notion_editorial_outbox o WHERE o.article_id=a.id OR lower(o.notion_page_id)=lower(m.notion_page_id))
  AND NOT EXISTS (SELECT 1 FROM notion_webhook_inbox q WHERE lower(q.page_id)=lower(m.notion_page_id)
      AND q.status IN ('PENDING','PROCESSING','REVIEW'))
  AND (SELECT count(*) FROM article_notion_sync r WHERE lower(r.notion_page_id)=lower(m.notion_page_id))=1
  AND (SELECT count(*) FROM article_notion_sync r WHERE r.article_id=a.id)=1`;
const readSql = `SELECT a.id, a.updated_at, a.updated_by,
  ${[...fixedCols,...protectedCols].map(c=>"a."+c).join(",")},
  m.notion_page_id,m.updated_at AS receipt_updated_at,m.last_synced_at,m.notion_last_edited_time,m.content_hash
  FROM managed_articles a JOIN article_notion_sync m ON m.article_id=a.id
  WHERE a.id=? AND m.notion_page_id=? ${guard}`;
const exactEq=(a,b)=>a===b;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const err=code=>{throw Error(code);};
function textProperty(p,k) {
  const prop=p?.properties?.[k];
  if(prop?.type!=="rich_text"||prop.has_more===true||!Array.isArray(prop.rich_text)||prop.rich_text.length>=25||
    prop.rich_text.some(t=>t?.type!=="text"||typeof t.plain_text!=="string"))
    return undefined;
  return prop.rich_text.map(t=>t.plain_text).join("");
}
function assertPlanShape(req){
  if(!req||!positive(req.id)||!uuid.test(req.pageId??"")||req.pageId!==req.pageId.toLowerCase()||
    !Array.isArray(req.fields)||!req.fields.length||req.fields.some(f=>!Object.hasOwn(fields,f))||
    new Set(req.fields).size!==req.fields.length||
    (req.fillsOnly!==undefined&&typeof req.fillsOnly!=="boolean"))err("ARTICLE_APPLY_REQUEST_INVALID");
  return {id:req.id,pageId:req.pageId,fields:[...req.fields].sort(),fillsOnly:req.fillsOnly===true};
}
function assertPorts(ports,needsWrite=false){
  if(!ports||["readD1","readNotionPage","queryNotionByPsipediaId","convertSeo"].some(p=>typeof ports[p]!=="function")||
    (needsWrite&&typeof ports.writeD1!=="function"))err("ARTICLE_APPLY_PORT_REQUIRED");
}
const declared=(p,id,pageId)=>p?.object==="page"&&p.id===pageId&&p.parent?.type==="data_source_id"&&
  p.parent.data_source_id===sourceId&&p.archived===false&&p.in_trash===false&&
  textProperty(p,"Psipedia ID")===String(id)&&nowMs(p.last_edited_time);
async function readPair(req,ports){
  const hit=await ports.queryNotionByPsipediaId(sourceId,String(req.id));
  const owner=hit?.results?.[0];
  if(hit?.object!=="list"||hit.has_more!==false||hit.next_cursor!==null||hit.results?.length!==1||
    !declared(owner,req.id,req.pageId))err("ARTICLE_APPLY_NOTION_IDENTITY_UNVERIFIED");
  const rows=await ports.readD1(readSql,[req.id,req.pageId]);
  const d=rows?.length===1?rows[0]:null;
  if(!d||d.id!==req.id||d.notion_page_id!==req.pageId||!nowMs(d.updated_at)||!nowMs(d.receipt_updated_at)||
     !nowMs(d.last_synced_at)||typeof d.content_hash!=="string"||!d.content_hash||
     (d.notion_last_edited_time!==null&&!nowMs(d.notion_last_edited_time))||
     !["published","draft"].includes(d.status)||(req.fillsOnly&&d.status!=="published")||!protectedCols.every(c=>Object.hasOwn(d,c)))
    err("ARTICLE_APPLY_D1_IDENTITY_OR_QUEUE_UNVERIFIED");
  const p=await ports.readNotionPage(req.pageId);
  if(!declared(p,req.id,req.pageId)||p.last_edited_time!==owner.last_edited_time||
    textProperty(p,"Slug")!==d.slug||textProperty(owner,"Slug")!==d.slug)
    err("ARTICLE_APPLY_SOURCE_REVISION_OR_SLUG_CHANGED");
  if(d.notion_last_edited_time!==null&&Date.parse(p.last_edited_time)<Date.parse(d.notion_last_edited_time))
    err("ARTICLE_APPLY_SOURCE_BEHIND_RECEIPT");
  const sourceState=p.properties?.Stav?.type==="select"?p.properties.Stav.select?.name:null;
  const approved=p.properties?.["Odoslať na Psipedia"]?.type==="checkbox"&&p.properties["Odoslať na Psipedia"].checkbox===true;
  // Match the existing article edit/publication authority. No writes to
  // withdrawn drafts and no attempt to create, publish, or reschedule here.
  if(d.status==="published"
    ? !["Publikované","Ready","Na kontrolu"].includes(sourceState)
    : !approved||!["Ready","Draft"].includes(sourceState))
    err("ARTICLE_APPLY_SOURCE_LIFECYCLE_NOT_APPROVED");
  return {d,p,owner};
}
function project(req,{d,p,owner},ports){
  const next={};
  for(const field of req.fields){
    const [remote,col,cap]=fields[field];
    const raw=textProperty(p,remote);
    if(raw===undefined||raw!==textProperty(owner,remote)||raw.trim().length>cap||
      !(typeof d[col]==="string"||d[col]===null))err("ARTICLE_APPLY_FIELD_UNVERIFIED");
    // Match canonical separate Perex signed import, not legacy fallback.
    next[field]=raw.trim();
  }
  const seo=req.fields.filter(f=>f!=="excerpt");
  if(seo.length){
    const map={title:d.seo_title,description:d.meta_description,focusKeyword:d.focus_keyword,ogTitle:d.og_title,ogDescription:d.og_description};
    const converted=ports.convertSeo(p,{seo:map},null,new Set(seo));
    if(!converted||!seo.every(f=>converted[f]===next[f]))err("ARTICLE_APPLY_CANONICAL_SEO_MISMATCH");
  }
  return next;
}
function makePlan(req,{d,p},next){
  const changes=req.fields.filter(f=>{
    const old=d[fields[f][1]]??"";
    if(req.fillsOnly&&(old.trim()!==""||next[f]===""))return false;
    return old!==next[f];
  });
  // Selected empty properties deliberately clear only when caller explicitly
  // includes that specific field in a confirmed plan. Unknown is never empty.
  const evidence={contract:"article-migration-text-v1",req,sourceRevision:p.last_edited_time,
    targetRevision:d.updated_at,receipt:[d.receipt_updated_at,d.last_synced_at,d.notion_last_edited_time,d.content_hash],
    protected:protectedCols.map(c=>d[c]),before:req.fields.map(f=>d[fields[f][1]]),next};
  return {d,p,next,changes,digest:createHash("sha256").update(JSON.stringify(evidence)).digest("hex")};
}
/** Returns no private field values. Apply rebuilds from fresh source + target. */
export async function planArticleMigrationText(input,ports){
  const req=assertPlanShape(input);assertPorts(ports);
  const pair=await readPair(req,ports);
  const plan=makePlan(req,pair,project(req,pair,ports));
  return {digest:plan.digest,fields:plan.changes,skipped:req.fields.length-plan.changes.length};
}
export async function applyArticleMigrationText(input,expectedDigest,ports){
  const req=assertPlanShape(input);assertPorts(ports,true);
  if(!/^[a-f0-9]{64}$/.test(expectedDigest??""))err("ARTICLE_APPLY_EXACT_PLAN_REQUIRED");
  const pair=await readPair(req,ports);
  const {d,p,next,changes,digest}=makePlan(req,pair,project(req,pair,ports));
  if(!timingSafeEqual(Buffer.from(expectedDigest,"hex"),Buffer.from(digest,"hex")))err("ARTICLE_APPLY_PLAN_CHANGED");
  if(!changes.length)return {outcome:"unchanged",verified:0};
  const latest=await ports.readNotionPage(req.pageId);
  if(!declared(latest,req.id,req.pageId)||latest.last_edited_time!==p.last_edited_time||
    !same(latest.properties,p.properties))err("ARTICLE_APPLY_SOURCE_CHANGED_BEFORE_WRITE");
  const revision=new Date(Math.max(Date.now(),Date.parse(d.updated_at)+1)).toISOString();
  const values=changes.map(f=>fields[f][1]);
  // All SQL identifiers above and below come only from the fixed allowlist.
  // Single atomic statement: current article revision, canonical status/slug,
  // same receipt, exact old values, no deletion, and both queues idle.
  const sql=`UPDATE managed_articles AS target SET ${values.map(c=>c+"=?").join(",")},updated_at=?,updated_by=?
    WHERE target.id=? AND target.updated_at=? AND target.status=? AND target.slug=? COLLATE BINARY
      AND ${[...protectedCols,...values].map(c=>"target."+c+" IS ? COLLATE BINARY").join(" AND ")}
      AND EXISTS (
      SELECT 1 FROM managed_articles a JOIN article_notion_sync m ON m.article_id=a.id WHERE a.id=target.id
      AND m.notion_page_id=? AND m.updated_at=? AND m.last_synced_at=? AND m.notion_last_edited_time IS ?
      AND m.content_hash=? COLLATE BINARY ${guard})
    RETURNING id, updated_at`;
  const binding=[...changes.map(f=>next[f]),revision,"notion-sync@psipedia.sk",req.id,d.updated_at,d.status,d.slug,
    ...protectedCols.map(c=>d[c]),...values.map(c=>d[c]),req.pageId,d.receipt_updated_at,d.last_synced_at,d.notion_last_edited_time,d.content_hash];
  let result;
  try {result=await ports.writeD1(sql,binding);}
  catch {err("ARTICLE_APPLY_WRITE_OUTCOME_UNKNOWN_STOP");}
  if(!Array.isArray(result))err("ARTICLE_APPLY_WRITE_OUTCOME_UNKNOWN_STOP");
  if(!result.length)err("ARTICLE_APPLY_CAS_REJECTED");
  if(result.length!==1||result[0].id!==req.id||result[0].updated_at!==revision)err("ARTICLE_APPLY_WRITE_OUTCOME_UNKNOWN_STOP");
  // No retry/writeback on any error or later source change.
  let independent;
  try {independent=await readPair(req,ports);} catch {err("ARTICLE_APPLY_READBACK_UNVERIFIED_STOP");}
  if(independent.d.updated_at!==revision||independent.p.last_edited_time!==p.last_edited_time||
    !same(independent.p.properties,p.properties)||
    !protectedCols.every(c=>exactEq(d[c],independent.d[c]))||
    !["receipt_updated_at","last_synced_at","notion_last_edited_time","content_hash"].every(c=>exactEq(d[c],independent.d[c]))||
    !changes.every(f=>independent.d[fields[f][1]]===next[f])||
    !req.fields.filter(f=>!changes.includes(f)).every(f=>independent.d[fields[f][1]]===d[fields[f][1]]))
    err("ARTICLE_APPLY_READBACK_UNVERIFIED_STOP");
  return {outcome:"verified",verified:changes.length};
}

/**
 * Wire to an existing authorized D1 binding and Notion reader only. The caller
 * still owns one-time workflow authorization + backup and must stop on errors.
 * Never expose this as a user-supplied SQL endpoint or re-dispatch webhook.
 */
export function bindArticleMigrationText({database,requestNotion}={}){
  if(typeof database?.prepare!=="function"||typeof requestNotion!=="function")err("ARTICLE_APPLY_BINDING_REQUIRED");
  const checked=async (sql,bind)=>{
    const result=await database.prepare(sql).bind(...bind).all();
    if(result?.success!==true||!Array.isArray(result.results))err("ARTICLE_APPLY_D1_RESULT_UNVERIFIED");
    return result.results;
  };
  const ports={
    convertSeo:articleSeoFromNotion,
    readD1:checked,writeD1:checked,
    readNotionPage:pageId=>requestNotion("/pages/"+pageId,{method:"GET"}),
    queryNotionByPsipediaId:(id,declared)=>requestNotion("/data_sources/"+id+"/query",{
      method:"POST",body:{page_size:2,filter:{property:"Psipedia ID",rich_text:{equals:declared}}},
    }),
  };
  return Object.freeze({
    plan:input=>planArticleMigrationText(input,ports),
    apply:(input,digest)=>applyArticleMigrationText(input,digest,ports),
  });
}
