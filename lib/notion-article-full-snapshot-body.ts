import type { ArticleBlock } from "./article-blocks";
import type { ArticleFullSnapshot } from "./article-full-snapshot";
import type { EditorialRichTextDocument, EditorialRichTextInline, EditorialRichTextMark } from "./editorial-content";

type Json = Record<string, unknown>;
export type SnapshotNotionBlock = { id?: string; type: string; has_children?: boolean; children?: SnapshotNotionBlock[]; [key: string]: unknown };
type BodyKeys = "intro" | "introRichText" | "takeaway" | "takeawayRichText" | "sections" | "blocks" | "sources" | "accent" | "imageDisplay" | "imageFocusX" | "imageFocusY";
export type SnapshotBody = Pick<ArticleFullSnapshot, BodyKeys>;
const PREFIX = "Psipedia | ";
const BODY = PREFIX + "Obsah článku";
const INTRO = PREFIX + "Úvod";
const TAKEAWAY = PREFIX + "To najdôležitejšie";
const LEGACY = PREFIX + "Doplnkové údaje";
const BLOCK = PREFIX + "Blok | ";
const TYPES = new Set(["text","h2","h3","image","gallery","bullet-list","numbered-list","tip","warning","quote","table","source","related","breed-banner","psipedia-promo","cta","embed"]);
const obj = (v: unknown): Json => v && typeof v === "object" && !Array.isArray(v) ? v as Json : {};
const payload = (b: SnapshotNotionBlock) => obj(b[b.type]);
function exact(value:unknown):string {return JSON.stringify(value,(_key,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v); }
function chunks(s: string) {
  const chars = Array.from(s);
  const items = [];
  for (let i=0;i<chars.length;i+=900) items.push({type:"text",text:{content:chars.slice(i,i+900).join("")}});
  if(items.length>100) throw Error("ARTICLE_NOTION_TEXT_LIMIT");
  return items;
}
function richText(b: SnapshotNotionBlock): Json[] {
  const value = payload(b).rich_text;
  if (!Array.isArray(value)) throw Error("ARTICLE_NOTION_BODY_TEXT_MISSING");
  return value.map(obj);
}
function plain(r: Json[]): string {
  return r.map(n => {
    if (typeof n.plain_text === "string") return n.plain_text;
    const t = obj(n.text).content;
    if (n.type === "text" && typeof t === "string") return t;
    throw Error("ARTICLE_NOTION_BODY_TEXT_INVALID");
  }).join("");
}
function title(b: SnapshotNotionBlock) { return plain(richText(b)); }
function block(type: string, value: Json): SnapshotNotionBlock { return {object:"block",type,[type]:value}; }
function toggle(name: string, children: SnapshotNotionBlock[]): SnapshotNotionBlock {
  if(children.length>100) throw Error("ARTICLE_NOTION_CHILD_LIMIT");
  return block("toggle",{rich_text:chunks(name),children});
}
function code(v: unknown) {
  return block("code",{language:"json",rich_text:chunks(JSON.stringify(v))});
}
function parseCode(b: SnapshotNotionBlock): unknown {
  if(b.type!=="code" || payload(b).language!=="json") throw Error("ARTICLE_NOTION_STRUCTURED_BLOCK_INVALID");
  return JSON.parse(title(b));
}
function children(b: SnapshotNotionBlock): SnapshotNotionBlock[] {
  const value = b.children ?? payload(b).children;
  if(Array.isArray(value)) return value as SnapshotNotionBlock[];
  if(b.has_children===false) return [];
  throw Error("ARTICLE_NOTION_CHILD_READ_INCOMPLETE");
}
function encodeInline(nodes: EditorialRichTextInline[], siteUrl: string): Json[] | null {
  const out: Json[]=[];
  for(const n of nodes){
    if(n.type==="hardBreak"){out.push(...chunks("\n"));continue;}
    const annotations: Json={};let link: string|undefined;
    for(const mark of n.marks??[]){
      if(mark.type==="bold"||mark.type==="italic"||mark.type==="underline")annotations[mark.type]=true;
      else if(mark.type==="strike")annotations.strikethrough=true;
      else if(mark.type==="link"){
        try { const u=new URL(mark.href,siteUrl);if(!["http:","https:"].includes(u.protocol))return null;link=u.href; }
        catch{return null;}
        // Preserve the internal-relative form via structured fallback.
        if(mark.href.startsWith("/"))return null;
      }else return null; // arbitrary CSS / fonts / super- and subscripts
    }
    for(const item of chunks(n.text)){
      out.push({...item,text:{...item.text,...(link?{link:{url:link}}:{})},annotations});
    }
  }
  return out.length<=100?out:null;
}
function decodeInline(r: Json[]): EditorialRichTextInline[] {
  return r.flatMap((n): EditorialRichTextInline[] => {
    if(n.type!=="text")throw Error("ARTICLE_NOTION_INLINE_UNSUPPORTED");
    const a=obj(n.annotations),marks:EditorialRichTextMark[]=[];
    if(a.code===true || (a.color && a.color!=="default"))throw Error("ARTICLE_NOTION_NATIVE_STYLE_UNSUPPORTED");
    if(a.bold===true)marks.push({type:"bold"});
    if(a.italic===true)marks.push({type:"italic"});
    if(a.underline===true)marks.push({type:"underline"});
    if(a.strikethrough===true)marks.push({type:"strike"});
    const href=n.href??obj(obj(n.text).link).url;
    if(typeof href==="string"&&href)marks.push({type:"link",href});
    return plain([n]).split("\n").flatMap((text,i):EditorialRichTextInline[]=>[
      ...(i?[{type:"hardBreak"} as const]:[]),
      ...(text?[{type:"text" as const,text,...(marks.length?{marks}: {})}]:[]),
    ]);
  });
}
function docForNative(b: SnapshotNotionBlock, tone?: "tip"|"warning"): EditorialRichTextDocument {
  const content=decodeInline(richText(b));
  const node = b.type==="heading_2"||b.type==="heading_3"
    ? {type:"heading" as const,level:b.type==="heading_2"?2 as const:3 as const,content}
    : b.type==="quote"?{type:"blockquote" as const,content}
    : b.type==="callout"?{type:"callout" as const,tone:tone??"tip",content}
    : {type:"paragraph" as const,content};
  return {version:2,type:"doc",content:[node]};
}
function encodeDocument(doc: EditorialRichTextDocument|null, text: string, siteUrl: string): SnapshotNotionBlock[] {
  if(!doc)return [code({text,doc:null})];
  if(doc.version!==2 || doc.content.some(n=>n.type!=="paragraph" || n.textAlign || n.indent || n.lineHeight))return [code({text,doc})];
  const result:SnapshotNotionBlock[]=[];
  for(const n of doc.content){
    if(n.type!=="paragraph")return [code({text,doc})];
    const rich=encodeInline(n.content,siteUrl);
    if(!rich)return [code({text,doc})];
    result.push(block("paragraph",{rich_text:rich}));
  }
  // The native representation owns both the plain and rich text. If they
  // are not equivalent, use the single exact structured representation.
  if(result.map(title).join("\n\n")!==text||exact(readDocument(toggle("test",result)).doc)!==exact(doc))return [code({text,doc})];
  return result;
}
function readDocument(b: SnapshotNotionBlock): {text:string;doc:EditorialRichTextDocument|null} {
  const values=children(b);
  if(values.length===1&&values[0].type==="code"){
    const value=obj(parseCode(values[0]));
    if(typeof value.text!=="string"||!Object.hasOwn(value,"doc"))throw Error("ARTICLE_NOTION_DOCUMENT_INVALID");
    return {text:value.text,doc:value.doc as EditorialRichTextDocument|null};
  }
  if(values.some(v=>v.type!=="paragraph"||v.has_children))throw Error("ARTICLE_NOTION_DOCUMENT_INVALID");
  return {text:values.map(title).join("\n\n"),doc:{version:2,type:"doc",content:values.flatMap(v=>docForNative(v).content)}};
}
function encodeArticleBlock(b: ArticleBlock, siteUrl: string): SnapshotNotionBlock {
  // Native blocks inside stable-ID wrappers are directly editable. For
  // non-native/custom layout data use one JSON block, never a stale duplicate
  // of editable prose. A new unwrapped native block is also accepted.
  let native: SnapshotNotionBlock[]|null=null;
  if(b.type==="h2"||b.type==="h3"){
    if(!b.richText)native=[block(b.type==="h2"?"heading_2":"heading_3",{rich_text:chunks(b.text)})];
  }else if(b.type==="text"&&(!b.alignment||b.alignment==="left")){
    const doc=b.richText;
    if(!doc)native=[block("paragraph",{rich_text:chunks(b.content)})];
    else if(doc.version===2&&doc.content.length===1&&doc.content[0].type==="paragraph"){
      const p=doc.content[0];
      if(!p.textAlign&&!p.lineHeight&&!p.indent){
        const rich=encodeInline(p.content,siteUrl);
        if(rich&&plain(rich)===b.content)native=[block("paragraph",{rich_text:rich})];
      }
    }
  }else if(b.type==="bullet-list"||b.type==="numbered-list"){
    if(b.items.length<=100)native=b.items.map(item=>block(b.type==="bullet-list"?"bulleted_list_item":"numbered_list_item",{rich_text:chunks(item)}));
  }
  if(native){
    const candidate=toggle(BLOCK+b.type+" | "+b.id,native);
    // Native conversion must not silently add/drop formatting, IDs, options or metadata.
    if(exact(readArticleBlock(candidate))!==exact(b))native=null;
  }
  return toggle(BLOCK+b.type+" | "+b.id,native??[code(b)]);
}
function readNative(b: SnapshotNotionBlock, id: string): ArticleBlock {
  if(b.has_children)throw Error("ARTICLE_NOTION_NESTED_BLOCK_UNSUPPORTED");
  const type=b.type;
  if(type==="paragraph")return {id,type:"text",content:title(b),richText:docForNative(b),alignment:"left"};
  if(type==="heading_2"||type==="heading_3")return {id,type:type==="heading_2"?"h2":"h3",text:title(b)};
  if(type==="quote")return {id,type:"quote",content:title(b),richText:docForNative(b)};
  if(type==="callout"){
    const icon=obj(payload(b).icon).emoji;
    const tone=icon==="⚠️"?"warning":"tip";
    return {id,type:tone,content:title(b),richText:docForNative(b,tone)};
  }
  if(type==="bulleted_list_item"||type==="numbered_list_item")return {id,type:type==="bulleted_list_item"?"bullet-list":"numbered-list",items:[title(b)]};
  if(type==="image"||type==="embed"||type==="video"){
    const p=payload(b),url=type==="embed"?p.url:obj(p.external).url;
    if(typeof url!=="string"||!url.startsWith("https://"))throw Error("ARTICLE_NOTION_NATIVE_MEDIA_UNSUPPORTED");
    const caption=Array.isArray(p.caption)?plain(p.caption.map(obj)):"";
    return type==="image"?{id,type:"image",url,alt:caption,caption,imageKey:null}:{id,type:"embed",url,caption};
  }
  throw Error("ARTICLE_NOTION_NATIVE_BLOCK_UNSUPPORTED:"+type);
}
function readArticleBlock(b: SnapshotNotionBlock): ArticleBlock {
  if(b.type!=="toggle"||!title(b).startsWith(BLOCK)){
    if(!b.id)throw Error("ARTICLE_NOTION_NATIVE_BLOCK_ID_MISSING");
    return readNative(b,"notion-"+b.id);
  }
  const header=title(b).slice(BLOCK.length),split=header.indexOf(" | ");
  const type=header.slice(0,split),id=header.slice(split+3);
  if(split<0||!TYPES.has(type)||!id)throw Error("ARTICLE_NOTION_BLOCK_ID_INVALID");
  const values=children(b);
  if(values.length===1&&values[0].type==="code"){
    const v=obj(parseCode(values[0]));
    if(v.id!==id||v.type!==type)throw Error("ARTICLE_NOTION_BLOCK_ID_INVALID");
    return v as unknown as ArticleBlock;
  }
  if(type==="bullet-list"||type==="numbered-list"){
    const nativeType=type==="bullet-list"?"bulleted_list_item":"numbered_list_item";
    if(values.some(v=>v.type!==nativeType||v.has_children))throw Error("ARTICLE_NOTION_LIST_INVALID");
    return {id,type,items:values.map(title)};
  }
  if(values.length!==1)throw Error("ARTICLE_NOTION_BLOCK_SHAPE_INVALID");
  const result=readNative(values[0],id);
  if(result.type!==type)throw Error("ARTICLE_NOTION_BLOCK_SHAPE_INVALID");
  return result;
}
export function encodeSnapshotBody(snapshot: SnapshotBody, siteUrl: string): SnapshotNotionBlock[] {
  return [
    toggle(INTRO,encodeDocument(snapshot.introRichText,snapshot.intro,siteUrl)),
    toggle(TAKEAWAY,encodeDocument(snapshot.takeawayRichText,snapshot.takeaway,siteUrl)),
    // 250 Admin blocks are supported; body children are appended in API batches.
    block("toggle",{rich_text:chunks(BODY),children:snapshot.blocks.map(b=>encodeArticleBlock(b,siteUrl))}),
    toggle(LEGACY,[code({sections:snapshot.sections,sources:snapshot.sources,accent:snapshot.accent,imageDisplay:snapshot.imageDisplay,imageFocusX:snapshot.imageFocusX,imageFocusY:snapshot.imageFocusY})]),
  ];
}
export function decodeSnapshotBody(roots: SnapshotNotionBlock[]): SnapshotBody {
  const find=(name:string)=>{
    const matches=roots.filter(b=>b.type==="toggle"&&title(b)===name);
    if(matches.length!==1)throw Error("ARTICLE_NOTION_BODY_CONTAINER_MISSING:"+name);
    return matches[0];
  };
  const intro=readDocument(find(INTRO)),takeaway=readDocument(find(TAKEAWAY));
  const blocks=children(find(BODY)).map(readArticleBlock);
  if(new Set(blocks.map(b=>b.id)).size!==blocks.length)throw Error("ARTICLE_NOTION_BLOCK_ID_DUPLICATE");
  const auxiliary=children(find(LEGACY));
  if(auxiliary.length!==1)throw Error("ARTICLE_NOTION_AUXILIARY_INVALID");
  const data=obj(parseCode(auxiliary[0]));
  if(!Array.isArray(data.sections)||!Array.isArray(data.sources)||typeof data.accent!=="string"||!["auto","cover","contain"].includes(String(data.imageDisplay))||!Object.hasOwn(data,"imageFocusX")||!Object.hasOwn(data,"imageFocusY"))throw Error("ARTICLE_NOTION_AUXILIARY_INVALID");
  for(const key of ["imageFocusX","imageFocusY"])if(data[key]!==null&&(typeof data[key]!=="number"||!Number.isFinite(data[key])))throw Error("ARTICLE_NOTION_AUXILIARY_INVALID");
  return {intro:intro.text,introRichText:intro.doc,takeaway:takeaway.text,takeawayRichText:takeaway.doc,
    blocks,sections:data.sections as SnapshotBody["sections"],sources:data.sources as SnapshotBody["sources"],accent:data.accent,imageDisplay:data.imageDisplay as SnapshotBody["imageDisplay"],imageFocusX:data.imageFocusX as number|null,imageFocusY:data.imageFocusY as number|null};
}
export function isSnapshotBodyRoot(b:SnapshotNotionBlock):boolean{
  return b.type==="toggle"&&[INTRO,TAKEAWAY,BODY,LEGACY].includes(title(b));
}
