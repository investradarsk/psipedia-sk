import type { EditorialHeroDisplay } from "./article-editorial-fixture-display.ts";
import type { EditorialAuthorPair } from "./article-editorial-fixture-author.ts";
/**
 * Conservative article editor -> Notion adapter. It NEVER silently truncates,
 * drops, or reinterprets a block; incompatible structural edits fail closed.
 * Notion cannot atomically replace a page's ordered child-block collection.
 */
import { ARTICLE_NOTION_SEO_PROPERTIES as SEO, type ArticleNotionSeoKey } from "./notion-article-seo-properties";
import type { ArticleBlock } from "@/lib/article-blocks";
import type { EditorialRichTextDocument, EditorialRichTextInline } from "@/lib/editorial-content";

type RecordValue = Record<string, unknown>;
export type RemoteArticleBlock = { id: string; type: string; [key: string]: unknown };
export type EditorialArticle = {
  id: number; status: string; title: string; slug: string; intro: string;
  introRichText?: EditorialRichTextDocument | null; blocks: ArticleBlock[];
  seoTitle: string; metaDescription: string; focusKeyword: string;
  socialCaption?: string;
  noindex?: boolean;
  takeaway?: string;
  topicNames?: string[];
  ogTitle?: string; ogDescription?: string; image?: string | null; canonicalUrl?: string | null; ogImageUrl?: string | null; fixtureAuthor?: EditorialAuthorPair; fixtureBreedPages?: readonly string[]; fixtureDisplay?: EditorialHeroDisplay;
  imageCaption?: string | null; contentUpdatedAt?: string | null; showUpdated?: boolean;
  imageAlt?: string | null; imageCredit?: string | null; imageCreditUrl?: string | null;
};
export type NotionEditorialOperation = {
  id: string;
  type: string;
  before: string;
  after: string;
  payload: RecordValue;
};
export type EditorialStructure = {
  prefix: {id:string;fingerprint:string}[];
  remove: {id:string;fingerprint:string}[];
  suffix: {id:string;fingerprint:string}[];
  insert: {shape:string;payload:RecordValue}[];
  appendStarted?:boolean;
  insertedIds?:string[];
  deleteStartedIds?:string[];
};
export type NotionEditorialPlan = {
  structure?:EditorialStructure;
  manifest?:{id:string;original:RemoteArticleBlock;before:string;after:string};
  manifestCreate?:{after:string;anchor?:string;started?:boolean;ids?:string[]};
  otherBlocks?:string;
  // Immutable page and selected-block baseline. Missing or malformed recovery
  // evidence is a conflict, never permission to force a historic journal.
  pageGuard: string;
  scope?:{properties:string[];body:boolean};
  untouchedProperties?:string;
  untouchedBlocks?:string;
  fullBlockOrder: string[];
  blockSnapshots: Array<{ id: string; type: string; before: string }>;
  properties: RecordValue;
  propertyBefore: Record<string, string>;
  propertyAfter: Record<string, string>;
  blocks: NotionEditorialOperation[];
};
export class EditorialSyncConflict extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = "EditorialSyncConflict"; this.code = code; }
}
function fail(code: string): never { throw new EditorialSyncConflict(code); }
function object(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};
}
function text(value: unknown) { return typeof value === "string" ? value : ""; }
function requireRemoteHttps(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.toString();
  } catch { /* invalid URL */ }
  return fail("UNSUPPORTED_EDITORIAL_URL");
}
/** Legacy first-party editorial hyperlinks are already accepted by the Admin.
 * Preserve their exact scheme in both serialization and readback so that an
 * existing HTTP link does not prevent an otherwise lossless article save.
 * This exception is for inline links only, never media or URL properties. */
function requireEditorialLink(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol === "http:" && !url.username && !url.password && !url.port &&
      (url.hostname === "psipedia.sk" || url.hostname === "www.psipedia.sk")) {
      return url.toString();
    }
  } catch { /* use the existing validation/error path */ }
  return requireRemoteHttps(value);
}
function notionText(textValue: string) {
  const chunks: string[] = [];
  for (let i = 0; i < textValue.length; i += 1900) chunks.push(textValue.slice(i, i + 1900));
  if (chunks.length > 100) fail("NOTION_TEXT_LIMIT");
  return chunks.map((chunk) => ({ type: "text", text: { content: chunk }, annotations: { bold: false, italic: false } }));
}
/** Lists use lightweight Markdown strings in D1. Encode the supported
 * subset as real Notion marks. Keep any more complex or unsafe-to-link
 * syntax verbatim as text rather than rejecting or dropping the item. */
function listItemRichText(item: string): RecordValue[] {
  const pattern = /\[([^\]\n]+)\]\(([^()\s]+)\)|\*\*([^*\n]+)\*\*|_([^_\n]+)_/g;
  const nodes: EditorialRichTextInline[] = [];
  let cursor = 0;
  for (const match of item.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push({ type: "text", text: item.slice(cursor, start) });
    if (match[1] !== undefined) {
      let href: string;
      try { href = requireEditorialLink(match[2]); }
      catch { return notionText(item); }
      // The importer emits canonical URLs, so preserve unusual spellings
      // literally rather than silently changing the canonical list value.
      if (href !== match[2]) return notionText(item);
      nodes.push({ type: "text", text: match[1], marks: [{ type: "link", href }] });
    } else {
      nodes.push({ type: "text", text: match[3] ?? match[4],
        marks: [{ type: match[3] !== undefined ? "bold" : "italic" }] });
    }
    cursor = start + match[0].length;
  }
  if (cursor < item.length) nodes.push({ type: "text", text: item.slice(cursor) });
  // Notion limits the number of rich text runs. Plain text preserves the
  // original Markdown when the native representation would exceed it.
  try { return richNodes(nodes); }
  catch { return notionText(item); }
}
function remoteRichText(value: unknown) {
  if (!Array.isArray(value)) fail("INVALID_REMOTE_RICH_TEXT");
  const nodes: RecordValue[] = [];
  for (const raw of value) {
    const node = object(raw);
    if (node.type !== "text" || !object(node.text).content && typeof node.plain_text !== "string") {
      fail("UNSUPPORTED_NOTION_INLINE");
    }
    const annotations = object(node.annotations);
    if (annotations.strikethrough === true ||
      annotations.code === true || (annotations.color && annotations.color !== "default")) {
      fail("UNSUPPORTED_NOTION_MARK");
    }
    const url = text(node.href) || text(object(object(node.text).link).url);
    const content = text(object(node.text).content) || text(node.plain_text);
    nodes.push(...richNodes([{ type: "text", text: content, marks: [
      ...(annotations.bold === true ? [{ type: "bold" as const }] : []),
      ...(annotations.italic === true ? [{ type: "italic" as const }] : []),
      ...(annotations.underline === true ? [{ type: "underline" as const }] : []),
      ...(url ? [{ type: "link" as const, href: url }] : []),
    ] }]));
  }
  return nodes;
}
function richNodes(nodes: EditorialRichTextInline[]): RecordValue[] {
  const output: RecordValue[] = [];
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      if (!output.length) output.push({ type: "text", text: { content: "\n" } });
      else (object(output[output.length - 1].text)).content =
        text(object(output[output.length - 1].text).content) + "\n";
      continue;
    }
    const annotations:{bold:boolean;italic:boolean;underline?:boolean} = { bold: false, italic: false };
    let url = "";
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") annotations.bold = true;
      if (mark.type === "italic") annotations.italic = true;
      if (mark.type === "underline") annotations.underline = true;
      if (mark.type === "link") url = requireEditorialLink(mark.href);
      // Notion's fixed color vocabulary cannot represent arbitrary hex codes
      // or arbitrary highlights losslessly. Fail closed.
      if (mark.type === "color" || mark.type === "highlight" || mark.type === "strike" || mark.type === "subscript" || mark.type === "superscript" || mark.type === "fontSize" || mark.type === "fontFamily") {
        fail("UNSUPPORTED_NOTION_EDITORIAL_STYLE");
      }
    }
    if (!node.text) continue;
    for (const part of notionText(node.text)) {
      output.push({
        ...part,
        ...(url ? { text: { ...object(part.text), link: { url } } } : {}),
        annotations,
      });
    }
  }
  if (output.length > 100) fail("NOTION_RICH_TEXT_LIMIT");
  return output;
}
function rejectUnsupportedParagraphLayout(block: object) {
  if ("textAlign" in block || "lineHeight" in block || "indent" in block) fail("UNSUPPORTED_NOTION_EDITORIAL_STYLE");
}
function documentNodes(doc: EditorialRichTextDocument | null | undefined, plain: string, expected: string) {
  if (!doc) return notionText(plain);
  // The canonical editor normalizes an empty paragraph to an empty doc.
  // Do not reject the entire save because a user left a blank text block.
  if(doc.type==="doc"&&doc.content.length===0&&!plain.trim())return [];
  if (doc.type !== "doc" || doc.content.length !== 1 || doc.content[0]?.type !== expected) {
    return fail("UNSUPPORTED_RICH_TEXT_STRUCTURE");
  }
  rejectUnsupportedParagraphLayout(doc.content[0]);
  const nodes = (doc.content[0] as { content?: EditorialRichTextInline[] }).content;
  if (!nodes) fail("UNSUPPORTED_RICH_TEXT_STRUCTURE");
  return richNodes(nodes);
}
export function notionEditorialBlockShape(block: RemoteArticleBlock): string {
  return JSON.stringify(shape(block));
}
function shape(block: RemoteArticleBlock): RecordValue {
  const body = object(block[block.type]);
  if (block.has_children && block.type !== "table") fail("UNSUPPORTED_NOTION_CHILDREN");
  if (block.type === "image" || block.type === "embed" || block.type === "video") {
    if (block.type === "image" && body.type !== "external") fail("UNSUPPORTED_NOTION_IMAGE_SOURCE");
    const src = block.type === "embed" ? text(body.url) : text(object(body.external).url);
    return { type: block.type, url: src, caption: remoteRichText(body.caption ?? []) };
  }
  if (block.type === "table") return { type: "table", rows: block.children ?? null, width: body.table_width };
  return { type: block.type, rich_text: remoteRichText(body.rich_text ?? []),
    ...(block.type === "callout" ? { icon: object(body.icon).emoji ?? "" } : {}),
    ...(block.type === "to_do" ? { checked: body.checked, color: body.color ?? "default" } : {}) };
}
function targetBlocks(article: EditorialArticle, siteUrl: string) {
  const all: RecordValue[] = [];
  const intro=article.introRichText;
  if(intro?.type==="doc"&&intro.content.length>1){
    if(intro.content.some(node=>node.type!=="paragraph"))fail("UNSUPPORTED_RICH_TEXT_STRUCTURE");
    for(const node of intro.content){
      if(node.type!=="paragraph")fail("UNSUPPORTED_RICH_TEXT_STRUCTURE");
      rejectUnsupportedParagraphLayout(node);
      all.push({type:"paragraph",rich_text:richNodes(node.content)});
    }
    // An explicit Notion-only boundary preserves the difference between
    // a multi-paragraph introduction and the first ordinary body paragraph.
    all.push({type:"heading_3",rich_text:notionText("Psipedia – koniec úvodu")});
  }else all.push({type:"paragraph",rich_text:documentNodes(intro,article.intro,"paragraph")});
  for (const block of article.blocks ?? []) {
    if (block.type === "text") all.push({ type: "paragraph", rich_text: documentNodes(block.richText, block.content, "paragraph") });
    else if (block.type === "h2" || block.type === "h3") {
      if (block.richText) fail("UNSUPPORTED_NOTION_EDITORIAL_STYLE");
      all.push({ type: block.type === "h2" ? "heading_2" : "heading_3", rich_text: notionText(block.text) });
    }
    else if (block.type === "quote") {
      if (block.attribution) fail("UNSUPPORTED_QUOTE_ATTRIBUTION");
      all.push({ type: "quote", rich_text: documentNodes(block.richText, block.content, "blockquote") });
    } else if (block.type === "tip" || block.type === "warning")
      all.push({ type: "callout", rich_text: documentNodes(block.richText, block.content, "callout"),
        icon: block.type === "warning" ? "⚠️" : "💡" });
    else if (block.type === "bullet-list" || block.type === "numbered-list") {
      for (const item of block.items) {
        all.push({ type: block.type === "bullet-list" ? "bulleted_list_item" : "numbered_list_item", rich_text: listItemRichText(item) });
      }
    } else if (block.type === "image") {
      if (block.widthPercent || block.alignment) fail("UNSUPPORTED_NOTION_EDITORIAL_STYLE");
      const url = block.url.startsWith("/media/") ? siteUrl + block.url : block.url;
      if (block.alt && block.caption && block.alt !== block.caption) fail("IMAGE_ALT_CAPTION_MISMATCH");
      all.push({ type: "image", url: requireRemoteHttps(url), caption: notionText(block.caption || block.alt || "") });
    } else if (block.type === "embed") {
      if (block.title && block.caption && block.title !== block.caption) fail("EMBED_CAPTION_MISMATCH");
      all.push({ type: "embed", url: requireRemoteHttps(block.url),
        caption: notionText(block.caption || block.title || "") });
    } else if (block.type === "table") {
      all.push({ type: "table", rows: { headers: block.headers, rows: block.rows } });
    } else fail("UNSUPPORTED_ADMIN_BLOCK_" + block.type.toUpperCase().replaceAll("-","_"));
  }
  return all;
}
/** First copy uses the same native block serializer and verification. */
export function articleFirstCopyBody(article:EditorialArticle,siteUrl:string){
  const desired=targetBlocks(article,siteUrl);
  if(desired.length>95)fail("NOTION_ARTICLE_FIRST_COPY_BLOCK_LIMIT");
  return desired.map(value=>({shape:JSON.stringify(value),payload:structuralPayload(value)}));
}
export function verifyArticleFirstCopyBody(expected:ReturnType<typeof articleFirstCopyBody>,actual:RemoteArticleBlock[]){
  if(expected.length!==actual.length||new Set(actual.map(block=>block.id)).size!==actual.length||actual.some((block,index)=>structuralShape(block)!==expected[index].shape))fail("NOTION_ARTICLE_FIRST_COPY_BODY_CONFLICT");
}
/** Structural fingerprints include the entire block payload and child rows,
 * excluding volatile top-level provider metadata. */
function structuralFingerprint(block:RemoteArticleBlock):string{
  return JSON.stringify([block.type,block.has_children===true,block[block.type],Array.isArray(block.children)?(block.children as RemoteArticleBlock[]).map(structuralFingerprint):null]);
}
function structuralSnapshot(block:RemoteArticleBlock){return {id:block.id,fingerprint:structuralFingerprint(block)};}
function structuralShape(block:RemoteArticleBlock):string{
  if(!["paragraph","heading_2","heading_3","quote","callout","bulleted_list_item","numbered_list_item","image","embed","table"].includes(block.type))fail("UNSUPPORTED_NOTION_BLOCK_STRUCTURE");
  if(block.type!=="table")return notionEditorialBlockShape(block);
  const body=object(block.table),rows=Array.isArray(block.children)?block.children as RemoteArticleBlock[]:[];
  if(!rows.length||body.has_column_header!==true||body.has_row_header===true)fail("UNSUPPORTED_TABLE_STRUCTURE");
  const cells=rows.map(row=>{
    const values=object(row.table_row).cells;
    if(row.type!=="table_row"||!Array.isArray(values)||values.length!==body.table_width)fail("UNSUPPORTED_TABLE_STRUCTURE");
    return values.map(cell=>{
      const rich=remoteRichText(cell);
      if(rich.some(node=>object(node.annotations).bold||object(node.annotations).italic||object(node.annotations).underline||object(object(node.text).link).url))fail("UNSUPPORTED_TABLE_MARK");
      return rich.map(node=>text(object(node.text).content)).join("");
    });
  });
  return JSON.stringify({type:"table",rows:{headers:cells[0],rows:cells.slice(1)}});
}
function structuralPayload(target:RecordValue):RecordValue{
  const type=String(target.type);
  let value:RecordValue;
  if(type==="table"){
    const rows=object(target.rows),headers=rows.headers,body=rows.rows;
    if(!Array.isArray(headers)||!headers.length||!Array.isArray(body)||body.length+1>100||body.some(row=>!Array.isArray(row)||row.length!==headers.length))fail("UNSUPPORTED_TABLE_STRUCTURE");
    value={table_width:headers.length,has_column_header:true,has_row_header:false,children:[headers,...body].map(row=>({object:"block",type:"table_row",table_row:{cells:(row as unknown[]).map(cell=>notionText(String(cell)))}}))};
  }else if(type==="image")value={type:"external",external:{url:target.url},caption:target.caption};
  else if(type==="embed")value={url:target.url,caption:target.caption};
  else value={rich_text:target.rich_text,...(type==="callout"?{icon:{type:"emoji",emoji:target.icon}}:{})};
  return {object:"block",type,[type]:value};
}
/** Replace only the changed contiguous middle, leaving private notes and
 * unchanged blocks with their original identities. */
export function buildEditorialStructure(article:EditorialArticle,selected:RemoteArticleBlock[],full:RemoteArticleBlock[],siteUrl:string):EditorialStructure|undefined{
  const desired=targetBlocks(article,siteUrl),old=selected.map(structuralShape),next=desired.map(value=>JSON.stringify(value));
  let start=0;while(start<old.length&&start<next.length&&old[start]===next[start])start++;
  if(start===old.length&&start===next.length)return undefined;
  let tail=0;while(tail<old.length-start&&tail<next.length-start&&old[old.length-1-tail]===next[next.length-1-tail])tail++;
  const offset=full.findIndex(block=>block.id===selected[0]?.id);
  if(offset<0||!selected.length||selected.some((block,i)=>full[offset+i]?.id!==block.id))fail("NOTION_EDITORIAL_BODY_NOT_CONTIGUOUS");
  const remove=selected.slice(start,selected.length-tail),insert=desired.slice(start,desired.length-tail).map(value=>({shape:JSON.stringify(value),payload:structuralPayload(value)}));
  const prefix=full.slice(0,offset+start).map(structuralSnapshot),suffix=full.slice(offset+selected.length-tail).map(structuralSnapshot);
  if(insert.length>100||(!remove.length&&!prefix.length&&insert.length))fail("NOTION_EDITORIAL_STRUCTURE_LIMIT");
  return {prefix,remove:remove.map(structuralSnapshot),suffix,insert};
}
/** Start an append-only journal after an exact existing block. */
export function buildEditorialAppend(
  full: readonly RemoteArticleBlock[], anchorId: string,
  additions: readonly { shape: string; payload: RecordValue }[],
): EditorialStructure | undefined {
  const anchors = full.flatMap((block, i) => block.id === anchorId ? [i] : []);
  if (anchors.length !== 1 || !additions.length || additions.length > 100 ||
      full.some(block => !block.id) || new Set(full.map(block => block.id)).size !== full.length) return;
  const cut = anchors[0]! + 1;
  return { prefix: full.slice(0, cut).map(structuralSnapshot), remove: [],
    suffix: full.slice(cut).map(structuralSnapshot), insert: [...additions] };
}

/** Only a known original suffix or a verified insertion may survive a retry.
 * No guessed IDs, unrelated block changes, reorder or duplicate IDs. */
export function observeEditorialStructure(plan:EditorialStructure,blocks:RemoteArticleBlock[]){
  const ids=blocks.map(block=>block.id);
  if(new Set(ids).size!==ids.length)fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  const inserted=plan.insertedIds??[];
  if(inserted.length&&inserted.length!==plan.insert.length)fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  const same=(actual:RemoteArticleBlock|undefined,wanted:{id:string;fingerprint:string})=>actual?.id===wanted.id&&structuralFingerprint(actual)===wanted.fingerprint;
  if(blocks.length<plan.prefix.length+plan.suffix.length||!plan.prefix.every((x,i)=>same(blocks[i],x))||!plan.suffix.every((x,i)=>same(blocks[blocks.length-plan.suffix.length+i],x)))fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  const middle=blocks.slice(plan.prefix.length,blocks.length-plan.suffix.length);
  const remaining=middle.filter(block=>plan.remove.some(x=>x.id===block.id));
  const absent=plan.remove.slice(0,plan.remove.length-remaining.length);
  if(absent.some(item=>!plan.deleteStartedIds?.includes(item.id)))fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  const expected=plan.remove.slice(plan.remove.length-remaining.length);
  if(!expected.every((x,i)=>same(remaining[i],x))||!remaining.every((b,i)=>middle[i]?.id===b.id))fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  const fresh=middle.slice(remaining.length);
  if(!inserted.length){
    if(fresh.length||remaining.length!==plan.remove.length&&plan.insert.length)fail("NOTION_EDITORIAL_APPEND_UNCERTAIN");
  }else if(fresh.length!==inserted.length||fresh.some((b,i)=>b.id!==inserted[i]||structuralShape(b)!==plan.insert[i].shape))fail("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
  return {remaining:remaining.map(b=>b.id),complete:remaining.length===0&&inserted.length===plan.insert.length};
}
export function editorialInsertionIds(plan:EditorialStructure,result:RemoteArticleBlock[]){
  if(!Array.isArray(result)||result.length!==plan.insert.length)fail("NOTION_EDITORIAL_APPEND_UNCERTAIN");
  const ids=result.map(x=>x?.id);
  const original=new Set([...plan.prefix,...plan.remove,...plan.suffix].map(x=>x.id));
  if(ids.some(id=>typeof id!=="string"||!id||original.has(id))||new Set(ids).size!==ids.length)fail("NOTION_EDITORIAL_APPEND_UNCERTAIN");
  return ids;
}
type EditorialPropertyType = "title" | "rich_text" | "url" | "multi_select" | "files" | "date" | "checkbox" | "number" | "relation" | "select";
function isEditorialIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function notionEditorialPropertyText(rawValue: unknown, type: EditorialPropertyType) {
  const raw = object(rawValue);
  // A Notion schema change must never be misread as an empty editor field.
  // Validate the returned property shape on both initial planning and retries.
  if (raw.has_more===true||(Array.isArray(raw[type])&&(raw[type] as unknown[]).length>=25))fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
  if (typeof raw.type === "string" && raw.type !== type) {
    fail("NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT");
  }
  if(type==="files"){
    if(!Array.isArray(raw.files))fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return JSON.stringify(raw.files.map(item=>{
      const file=object(item),kind=file.type;
      if(kind!=="file"&&kind!=="external")fail("NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT");
      const location=object(file[kind]);
      if(typeof location.url!=="string")fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
      const url=new URL(requireRemoteHttps(location.url));
      return [kind,file.name??null,kind==="file"?(file.id??url.origin+url.pathname):location.url];
    }));
  }
  if(type==="multi_select"){
    if(!Array.isArray(raw.multi_select))fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    const names=raw.multi_select.map(item=>object(item).name);
    if(names.some(name=>typeof name!=="string"||!name.trim())||new Set(names).size!==names.length)fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return JSON.stringify((names as string[]).sort());
  }
  if (type === "relation") {
    if (!Array.isArray(raw.relation)) fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    const ids = raw.relation.map(item => object(item).id);
    if (ids.some(id => typeof id !== "string" ||
      !/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id)))
      fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    const normalized = (ids as string[]).map(id => id.toLowerCase().replaceAll("-","")).sort();
    if (new Set(normalized).size !== normalized.length) fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return JSON.stringify(normalized);
  }
  if (type === "select") {
    if (raw.select === null) return "";
    const selected = object(raw.select);
    if (typeof selected.name !== "string" || !selected.name) fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return String(selected.name);
  }
  if (type === "number") {
    if (raw.number === null) return "";
    if (typeof raw.number !== "number" || !Number.isFinite(raw.number))
      fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return String(raw.number);
  }
  if (type === "checkbox") {
    if (typeof raw.checkbox !== "boolean") fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return String(raw.checkbox);
  }
  if (type === "date") {
    if (raw.date === null) return "";
    const observed = object(raw.date);
    if (!isEditorialIsoDay(observed.start) || observed.end != null || observed.time_zone != null) {
      // The Admin field is day-only. Never use a truncated time/range as a preimage.
      fail("NOTION_ARTICLE_EDITORIAL_DATE_REVIEW_REQUIRED");
    }
    return String(observed.start);
  }
  if (type === "url") {
    if (raw.url !== null && typeof raw.url !== "string") {
      fail("NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT");
    }
    return text(raw.url);
  }
  if (!Array.isArray(raw[type])) fail("NOTION_EDITORIAL_PROPERTY_TYPE_CONFLICT");
  return raw[type].map((record: unknown) => {
    const node=object(record),content=object(node.text).content;
    if(node.type!==undefined&&node.type!=="text"||typeof node.plain_text!=="string"&&typeof content!=="string")fail("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    return typeof node.plain_text==="string"?node.plain_text:String(content);
  }).join("");
}
export function buildNotionEditorialPlan(args: {
  article: EditorialArticle;
  remoteBlocks: RemoteArticleBlock[];
  pageProperties: Record<string, unknown>;
  siteUrl: string;
  perex?: string;
  /** The article SEO field-delta writer owns these properties on normal saves. */
  seoFields?: readonly ArticleNotionSeoKey[];
  allowNonDraft?:boolean;
  preserveUnchangedChecklist?: boolean;
  scope?:{properties:string[];body:boolean};
}): NotionEditorialPlan {
  const { article, remoteBlocks, pageProperties } = args;
  if (article.status !== "draft" && !(args.allowNonDraft&&(article.status==="published"||article.status==="scheduled"))) fail("NOT_A_DRAFT");
  const desired = args.scope?.body===false?[]:targetBlocks(article, args.siteUrl);
  if (args.scope?.body!==false&&desired.length !== remoteBlocks.length) fail("UNSUPPORTED_BLOCK_INSERT_DELETE");
  const operations: NotionEditorialOperation[] = [];
  const blockSnapshots: NotionEditorialPlan["blockSnapshots"] = [];
  for (let i = 0; i < desired.length; i++) {
    const block = remoteBlocks[i];
    const before = shape(block);
    blockSnapshots.push({ id: block.id, type: block.type, before: JSON.stringify(before) });
    const after = desired[i];
    if (args.preserveUnchangedChecklist && before.type === "to_do" && after.type === "bulleted_list_item") {
      // Admin sees checklist text as a list. A same-position, identical item
      // is read-only here: its native type, ID and checked state stay in Notion.
      if (typeof before.checked !== "boolean" || before.color !== "default" ||
          JSON.stringify(before.rich_text) !== JSON.stringify(after.rich_text))
        fail("UNSUPPORTED_CHECKLIST_CHANGE");
      continue;
    }
    if (before.type !== after.type) fail("UNSUPPORTED_BLOCK_REORDER_OR_TYPE");
    if (after.type === "table") {
      // Table row updates require separate child operations, and must not be
      // silently flattened or overwritten.
      const converted = {
        headers: object(after.rows).headers,
        rows: object(after.rows).rows,
      };
      const remoteRows = Array.isArray(before.rows) ? before.rows : [];
      const cells = remoteRows.map((row: unknown) => object(object(row)[text(object(row).type)]).cells);
      const normalized = {
        headers: cells.length ? (Array.isArray(cells[0]) ? cells[0].map((c: unknown) => text(object((c as unknown[])[0]).plain_text)) : []) : [],
        rows: cells.slice(1).map((r: unknown) => Array.isArray(r) ? r.map((c: unknown) => Array.isArray(c) ? c.map((n) => text(object(n).plain_text)).join("") : "") : []),
      };
      if (JSON.stringify(converted) !== JSON.stringify(normalized)) fail("UNSUPPORTED_TABLE_CHANGE");
      continue;
    }
    const left = JSON.stringify(before);
    const right = JSON.stringify(after);
    if (left !== right) {
      let payload: RecordValue;
      if (block.type === "image" || block.type === "embed") {
        payload = block.type === "embed"
          ? { embed: { url: after.url, caption: after.caption } }
          : { image: { type: "external", external: { url: after.url }, caption: after.caption } };
      } else {
        payload = { [block.type]: { rich_text: after.rich_text,
          ...(block.type === "callout" ? { icon: { type: "emoji", emoji: after.icon } } : {}) } };
      }
      operations.push({ id: block.id, type: block.type, before: left, after: right, payload });
    }
  }
  const properties: RecordValue = {};
  const propertyBefore: Record<string, string> = {};
  const propertyAfter: Record<string, string> = {};
  const fields: Array<[string, EditorialPropertyType, string]> = [
    ["Názov", "title", article.title],
    ["Hlavný obrázok URL", "url", article.image ? (article.image.startsWith("/") ? args.siteUrl + article.image : article.image) : ""],
    ["Alt text obrázka", "rich_text", article.imageAlt ?? ""],
    ["Zdroj obrázka", "url", article.imageCreditUrl ?? ""],
  ];
  if (args.scope?.properties.includes("Popis fotografie") && article.imageCaption !== undefined) {
    fields.push(["Popis fotografie", "rich_text", article.imageCaption ?? ""]);
  }
  if (args.scope?.properties.includes("Dátum poslednej aktualizácie") && article.contentUpdatedAt !== undefined) {
    const day = article.contentUpdatedAt?.slice(0, 10) ?? "";
    if (day && !isEditorialIsoDay(day)) fail("NOTION_ARTICLE_EDITORIAL_DATE_REVIEW_REQUIRED");
    fields.push(["Dátum poslednej aktualizácie", "date", day]);
  }
  if (args.scope?.properties.includes("Zobraziť aktualizáciu") && article.showUpdated !== undefined) {
    fields.push(["Zobraziť aktualizáciu", "checkbox", String(article.showUpdated)]);
  }
  // Only a deliberate scoped hero replacement/clear removes the old attachment.
  if(args.scope?.properties.includes("Titulný obrázok"))fields.push(["Titulný obrázok","files","[]"]);
  if (args.perex !== undefined) fields.push(["Perex", "rich_text", args.perex]);
  if(article.topicNames!==undefined){
    if(article.topicNames.length>=25||article.topicNames.some(name=>!name.trim()||name.includes(","))||new Set(article.topicNames).size!==article.topicNames.length)fail("NOTION_ARTICLE_TOPIC_LABEL_INVALID");
    fields.push(["Témy článku","multi_select",JSON.stringify([...article.topicNames].sort())]);
  }
  if (args.scope?.properties.includes("To najdôležitejšie") && typeof article.takeaway === "string")
    fields.push(["To najdôležitejšie", "rich_text", article.takeaway]);
  if (article.fixtureDisplay) for (const [prefix,config] of [["Náhľad",article.fixtureDisplay.thumbnail],
      ["Detail",article.fixtureDisplay.detail]] as const) {
    fields.push([prefix+" - režim","select",config?.mode??""], [prefix+" - X","number",config ? String(config.x):""],
      [prefix+" - Y","number",config ? String(config.y):""], [prefix+" - zoom","number",config ? String(config.zoom):""]);
  }
  if (article.fixtureBreedPages && args.scope?.properties.includes("Prepojené plemená"))
    fields.push(["Prepojené plemená", "relation", JSON.stringify([...article.fixtureBreedPages].sort())]);
  if (article.fixtureAuthor && args.scope?.properties.includes("Autor profil ID") &&
      args.scope.properties.includes("Redakčný autor")) {
    fields.push(["Autor profil ID", "number", article.fixtureAuthor.profileId?.toString() ?? ""],
      ["Redakčný autor", "rich_text", article.fixtureAuthor.byline]);
  }
  const permitSeo = (key: ArticleNotionSeoKey) =>
    args.seoFields === undefined || args.seoFields.includes(key);
  // Normally the independent SEO writer owns the checkbox. Explicit scope
  // is required here for the verified whole-article test lane.
  if (args.scope?.properties.includes(SEO.noindex.name) && args.seoFields?.includes("noindex") &&
      typeof article.noindex === "boolean")
    fields.push([SEO.noindex.name, SEO.noindex.type, String(article.noindex)]);
  if (args.scope?.properties.includes(SEO.ogImageUrl.name) && args.seoFields?.includes("ogImageUrl") &&
      (article.ogImageUrl === null || typeof article.ogImageUrl === "string")) {
    if (article.ogImageUrl !== null && new URL(requireRemoteHttps(article.ogImageUrl)).origin !== new URL(args.siteUrl).origin)
      fail("NOTION_ARTICLE_FIXTURE_OG_ORIGIN_MISMATCH");
    fields.push([SEO.ogImageUrl.name, SEO.ogImageUrl.type, article.ogImageUrl ?? ""]);
  }
  if (args.scope?.properties.includes(SEO.canonicalUrl.name) && args.seoFields?.includes("canonicalUrl") &&
      (article.canonicalUrl === null || typeof article.canonicalUrl === "string")) {
    if (article.canonicalUrl !== null && new URL(requireRemoteHttps(article.canonicalUrl)).origin !== new URL(args.siteUrl).origin)
      fail("NOTION_ARTICLE_FIXTURE_CANONICAL_ORIGIN_MISMATCH");
    fields.push([SEO.canonicalUrl.name, SEO.canonicalUrl.type, article.canonicalUrl ?? ""]);
  }
  if (permitSeo("seoTitle")) fields.push([SEO.seoTitle.name, SEO.seoTitle.type, article.seoTitle]);
  if (permitSeo("metaDescription")) fields.push([SEO.metaDescription.name, SEO.metaDescription.type, article.metaDescription]);
  if (permitSeo("focusKeyword")) fields.push([SEO.focusKeyword.name, SEO.focusKeyword.type, article.focusKeyword]);
  if ("Popis na sociálne siete" in pageProperties) fields.push(["Popis na sociálne siete", "rich_text", article.socialCaption ?? ""]);
  if ("Kredit fotografie" in pageProperties) fields.push(["Kredit fotografie", "rich_text", article.imageCredit ?? ""]);
  if (permitSeo("ogTitle") && SEO.ogTitle.name in pageProperties)
    fields.push([SEO.ogTitle.name, SEO.ogTitle.type, article.ogTitle ?? ""]);
  if (permitSeo("ogDescription") && SEO.ogDescription.name in pageProperties)
    fields.push([SEO.ogDescription.name, SEO.ogDescription.type, article.ogDescription ?? ""]);
  for (const [name, type, value] of fields) {
    if(args.scope&&!args.scope.properties.includes(name))continue;
    if (!(name in pageProperties)) {
      if(args.scope)fail("NOTION_ARTICLE_PROPERTY_MISSING");
      if (value && name !== "Hlavný obrázok URL") fail("MISSING_NOTION_PROPERTY_" + name);
      continue;
    }
    if (type === "url" && value) requireRemoteHttps(value);
    const raw = object(pageProperties[name]);
    const before = notionEditorialPropertyText(raw, type);
    propertyBefore[name] = before;
    propertyAfter[name] = value;
    if (before !== value) properties[name] = type === "date" ? { date: value ? { start: value } : null }
      : type === "relation" ? { relation:(JSON.parse(value) as string[]).map(id => ({ id:
        id.slice(0,8)+"-"+id.slice(8,12)+"-"+id.slice(12,16)+"-"+id.slice(16,20)+"-"+id.slice(20) })) }
      : type === "select" ? { select:value ? {name:value}:null }
      : type === "number" ? { number: value ? Number(value) : null }
      : type === "checkbox" ? { checkbox: value === "true" }
      : type === "files" ? {files:[]} : type === "multi_select" ? {multi_select:(JSON.parse(value) as string[]).map(name=>({name}))} : type === "url" ? { url: value || null } : {
      [type]: notionText(value),
    };
  }
  if(args.scope&&args.scope.properties.some(name=>!Object.hasOwn(propertyAfter,name)))fail("NOTION_ARTICLE_PROPERTY_MISSING");
  // The caller binds pageGuard/fullBlockOrder after it has read the entire
  // page. The planner itself has only the selected editorial child blocks.
  return { pageGuard: "", fullBlockOrder: [], blockSnapshots,
    properties, propertyBefore, propertyAfter, blocks: operations };
}
