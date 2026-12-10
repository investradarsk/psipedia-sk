import type { PublicSourceAppendWitness } from "./notion-article-seo-receipt.ts";
import type { buildEditorialAppend, notionEditorialBlockShape } from "./notion-article-content-plan.ts";

export type EditorialPublicSource = {label:string;url:string};
type Row=Record<string,unknown>;
type SourceBlock={id:string;type:string;has_children?:boolean} & Row;
const row=(x:unknown)=>x && typeof x==="object"&&!Array.isArray(x)?x as Row:undefined;
const sourceHeadings=new Set(["Zdroje","Odborné zdroje","Zdroje a literatúra"]);
const internalHeadings=new Set(["Psipedia bloky","SEO","Pred publikovaním"]);

function exactSource(x:unknown):EditorialPublicSource|undefined{
  const v=row(x);
  if(!v || Object.keys(v).some(k=>k!=="label"&&k!=="url") ||
     typeof v.label!=="string" || !v.label || v.label.length>500 ||
     v.label!==v.label.trim().normalize("NFC") || /[\u0000-\u001f\u007f]/u.test(v.label) ||
     typeof v.url!=="string" || v.url.length>1500 || !v.url.startsWith("https://") || /[\s\\]/u.test(v.url)) return;
  try {
    const url=new URL(v.url);
    if(url.protocol!=="https:"||url.username||url.password||!url.hostname) return;
    return {label:v.label,url:v.url};
  } catch {return;}
}

export function exactEditorialPublicSources(value:unknown):EditorialPublicSource[]|undefined{
  if(!Array.isArray(value)||value.length>20) return;
  const results=value.map(exactSource);
  if(results.some(x=>!x))return;
  return results as EditorialPublicSource[];
}

export function readStoredEditorialPublicSources(raw:unknown) {
  if(typeof raw!=="string")return;
  try{return exactEditorialPublicSources(JSON.parse(raw));}catch{return;}
}

function linkedNode(x:unknown, linked:boolean) {
  const n=row(x), t=row(n?.text), marks=row(n?.annotations), link=row(t?.link);
  if(n?.type!=="text"||typeof n.plain_text!=="string"||n.plain_text!==t?.content||
      (n.annotations!==undefined&&(!marks||Object.entries(marks).some(([k,v])=>k==="color"?v!=="default":
        !["bold","italic","strikethrough","underline","code"].includes(k)||v!==false))))return;
  if(linked?typeof link?.url!=="string"||!(n.href==null||n.href===link.url):n.href!=null||t.link!=null) return;
  return {text:n.plain_text,url:linked?link?.url as string:undefined};
}
function contents(block:SourceBlock, linked:boolean){
  if(block.has_children===true||block.archived===true||block.in_trash===true)return;
  const rich=row(block[block.type])?.rich_text;
  if(!Array.isArray(rich)||!rich.length||rich.length>=25)return;
  const parts=rich.map(n=>linkedNode(n,linked));
  if(parts.some(n=>!n)||new Set(parts.map(n=>n?.url)).size!==1)return;
  return {text:parts.map(n=>n?.text).join(""),url:parts[0]?.url};
}

function sourceHeadingIndexes(blocks:readonly SourceBlock[]) {
  return blocks.flatMap((block,index)=>
    block.type==="heading_2"&&sourceHeadings.has(contents(block,false)?.text??"")?[index]:[]);
}

export function hasNotionEditorialPublicSourceHeading(blocks:readonly SourceBlock[]) {
  return sourceHeadingIndexes(blocks).length > 0;
}

export function readNotionEditorialPublicSources(blocks:readonly SourceBlock[]) {
  const headings=sourceHeadingIndexes(blocks);
  if(headings.length!==1)return;
  const start=headings[0]!;
  let stop=blocks.length;
  for(let i=start+1;i<blocks.length;i++){
    const block=blocks[i]!;
    if(block.type==="heading_2"&&internalHeadings.has(contents(block,false)?.text??"")){stop=i;break;}
  }
  const sources=blocks.slice(start+1,stop);
  if(sources.some(block=>block.type!=="bulleted_list_item"))return;
  const ids=sources.map(block=>block.id);
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length)return;
  const values=exactEditorialPublicSources(sources.map(block=>{
    const v=contents(block,true);
    return v?{label:v.text,url:v.url}:null;
  }));
  return values && {values,ids,headingId:blocks[start]!.id};
}

export function hasArticleSourceSection(raw:unknown):boolean{
  return Array.isArray(raw)&&raw.some(b=>{
    const x=row(b);return (x?.type==="h2"||x?.type==="h3")&&typeof x.text==="string"&&sourceHeadings.has(x.text.trim());
  });
}

export async function writeGuardedFixturePublicSources(database:Pick<D1Database,"prepare">, input:{
  id:number; revision:string; pageId:string; contentHash:string; editor:string;
  previous:string; desired:EditorialPublicSource[];
  lifecycle?: import("./article-editorial-receipt-cas.ts").EditorialLifecycleWitness;
}) {
  const {id,revision,pageId,contentHash,editor,previous}=input;
  const desired=exactEditorialPublicSources(input.desired);
  if(!desired||!readStoredEditorialPublicSources(previous))throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_UNVERIFIED");
  const updatedAt=new Date(Math.max(Date.now(),Date.parse(revision)+1)).toISOString();
  const result=await database.prepare(`
    UPDATE managed_articles SET sources_json=?7,updated_at=?1,updated_by=?2
    WHERE id=?3 AND updated_at=?4 AND status = ?9 AND published_at IS ?10 AND sources_json IS ?8
      AND EXISTS(SELECT 1 FROM article_notion_sync WHERE article_id=?3 AND notion_page_id=?5 AND content_hash=?6)
      AND NOT EXISTS(SELECT 1 FROM article_notion_editorial_outbox WHERE article_id=?3 OR notion_page_id=?5)
  `).bind(updatedAt,editor,id,revision,pageId,contentHash,JSON.stringify(desired),previous,input.lifecycle?.status ?? "draft",input.lifecycle?.publishedAt ?? null).run();
  if(!result.success||result.meta.changes!==1)throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_WRITE_CONFLICT");
  return updatedAt;
}

/** Journal existing source blocks only; insert/delete needs separate structural proof. */
export function planFixtureSourceBlocks(
  blocks:readonly SourceBlock[], desired:readonly EditorialPublicSource[], shape:(block:SourceBlock)=>string,
) {
  const section=readNotionEditorialPublicSources(blocks);
  if(!section||!exactEditorialPublicSources(desired)||section.ids.length!==desired.length)return;
  const ops=section.ids.flatMap((id,i)=>{
    const original=blocks.find(b=>b.id===id)!;
    const value=desired[i]!;
    if(section.values[i]?.label===value.label&&section.values[i]?.url===value.url)return [];
    const text={content:value.label,link:{url:value.url}};
    const payload={bulleted_list_item:{rich_text:[{type:"text",text}]}};
    const next={...original,bulleted_list_item:{rich_text:[{type:"text",text,plain_text:value.label,href:value.url}]}};
    return [{id,type:original.type,before:shape(original),after:shape(next),payload}];
  });
  return {scope:section.ids,ops};
}

/** Append only: existing citations must be identical and keep their positions. */
export function planFixtureSourceAppend(
  blocks: readonly SourceBlock[], raw: unknown,
  build: typeof buildEditorialAppend, shape: typeof notionEditorialBlockShape,
) {
  const section = readNotionEditorialPublicSources(blocks);
  const desired = exactEditorialPublicSources(raw);
  if (!section || !desired || desired.length <= section.values.length ||
      section.values.some((item, i) => item.label !== desired[i]?.label || item.url !== desired[i]?.url)) return;
  const anchor = section.ids.at(-1) ?? section.headingId;
  return build(blocks, anchor, desired.slice(section.values.length).map(({ label, url }) => {
    const type = "bulleted_list_item";
    const text = { content: label, link: { url } };
    const rich = { type: "text", text };
    return {
      shape: shape({ id: "", type, [type]: { rich_text: [{ ...rich, plain_text: label, href: url }] } }),
      payload: { object: "block", type, [type]: { rich_text: [rich] } },
    };
  }));
}

async function sourceDigest(values: readonly EditorialPublicSource[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function sourceAppendVersion(block: unknown) {
  const value = row(block)?.last_edited_time;
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** Attest the last block solely from a provider-returned ID and version plus complete readback. */
export async function witnessFixtureSourceAppend(input: {
  complete: boolean; articleId: number; pageId: string; blocks: readonly SourceBlock[];
  response: { id: string; version: string } | undefined; expected: EditorialPublicSource[];
}): Promise<PublicSourceAppendWitness | undefined> {
  const { complete, articleId, pageId, blocks, response } = input;
  const section = complete ? readNotionEditorialPublicSources(blocks) : undefined;
  const desired = exactEditorialPublicSources(input.expected);
  if (!section || !desired || !Number.isSafeInteger(articleId) || articleId < 1 || !uuid.test(pageId) ||
      !response || !uuid.test(response.id) || section.ids.at(-1) !== response.id ||
      JSON.stringify(section.values) !== JSON.stringify(desired) ||
      new Set(blocks.map(block => block.id)).size !== blocks.length ||
      sourceAppendVersion(blocks.find(block => block.id === response.id)) !== response.version) return;
  return { articleId, pageId, blockId: response.id, version: response.version, sourceDigest: await sourceDigest(desired) };
}

/** A read-only decision. A matching list alone never establishes ownership. */
export async function proveFixtureSourceRemoval(input: {
  complete: boolean; articleId: number; pageId: string; blocks: readonly SourceBlock[];
  receipt: PublicSourceAppendWitness | undefined; desired: unknown;
}) {
  const { receipt, articleId, pageId, blocks } = input;
  if (!input.complete || !receipt || articleId !== receipt.articleId || pageId !== receipt.pageId) return;
  const section = readNotionEditorialPublicSources(blocks);
  const desired = exactEditorialPublicSources(input.desired);
  if (!section || !desired || !section.values.length || section.ids.at(-1) !== receipt.blockId ||
      new Set(blocks.map(block => block.id)).size !== blocks.length ||
      sourceAppendVersion(blocks.find(block => block.id === receipt.blockId)) !== receipt.version ||
      JSON.stringify(section.values.slice(0, -1)) !== JSON.stringify(desired) ||
      await sourceDigest(section.values) !== receipt.sourceDigest) return;
  return { id: receipt.blockId, version: receipt.version };
}
