/** Clipboard import into the existing editorial JSON / article widget contract.
 * Never attach or render arbitrary clipboard HTML, fetch images, or copy widget IDs. */
import { Fragment, Slice } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { editorialToTiptap, tiptapToEditorial, type TiptapEditorialNode } from "@/lib/tiptap-editorial-bridge";
import { legacyRichTextToDocument, sanitizeEditorialColor, sanitizeEditorialFontSize, sanitizeEditorialFontFamily, sanitizeEditorialHref, normalizeEditorialParagraphStyle } from "@/lib/editorial-content";
import { articleBlocksToContinuousNodes } from "@/lib/article-continuous-document";
import { createArticleBlock } from "@/lib/article-blocks";

type InlineMark = NonNullable<TiptapEditorialNode["marks"]>[number];
type PasteOptions = { continuous?: boolean; allowHeadings?: boolean; allowQuotes?: boolean; forcePlain?: boolean };
const dropped = new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","SVG","MATH","NOSCRIPT","TEMPLATE","HEAD","META","LINK"]);
function color(value: string) {
  const match = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(value);
  return sanitizeEditorialColor(match && match.slice(1).every(n => Number(n) <= 255)
    ? "#" + match.slice(1).map(n => Number(n).toString(16).padStart(2,"0")).join("") : value);
}
function mergeMarks(old: InlineMark[], next: InlineMark[]) {
  const combined = new Map(old.map(mark => [mark.type,mark]));
  for (const mark of next) {
    if (mark.type === "subscript") combined.delete("superscript");
    if (mark.type === "superscript") combined.delete("subscript");
    combined.set(mark.type,mark);
  }
  return [...combined.values()];
}
function marksFor(el: HTMLElement): InlineMark[] {
  const tag = el.tagName, s = el.style, result: InlineMark[] = [];
  if (tag === "B" || tag === "STRONG" || s.fontWeight === "bold" || Number(s.fontWeight) >= 600) result.push({type:"bold"});
  if (tag === "I" || tag === "EM" || s.fontStyle === "italic") result.push({type:"italic"});
  if (tag === "U" || s.textDecoration.includes("underline")) result.push({type:"underline"});
  if (["S","STRIKE","DEL"].includes(tag) || s.textDecoration.includes("line-through")) result.push({type:"strike"});
  if (tag === "SUB" || s.verticalAlign === "sub") result.push({type:"subscript"});
  if (tag === "SUP" || s.verticalAlign === "super") result.push({type:"superscript"});
  const foreground = color(s.color), background = color(s.backgroundColor);
  if (foreground) result.push({type:"textStyle",attrs:{color:foreground}});
  if (background || tag === "MARK") result.push({type:"highlight",attrs:{color:background || "#ffff00"}});
  const sizeMatch = /^(\d+(?:\.\d+)?)(px|pt|rem)$/.exec(s.fontSize);
  const size = sizeMatch && sanitizeEditorialFontSize(Math.round(Number(sizeMatch[1]) * (sizeMatch[2] === "pt" ? 4/3 : sizeMatch[2] === "rem" ? 16 : 1)));
  if (size) result.push({type:"fontSize",attrs:{value:size}});
  const family = sanitizeEditorialFontFamily(s.fontFamily.split(",")[0].trim().replace(/['"]/g,""));
  if (family) result.push({type:"fontFamily",attrs:{value:family}});
  const href = tag === "A" ? sanitizeEditorialHref(el.getAttribute("href")) : "";
  if (href) result.push({type:"link",attrs:{href}});
  return result;
}
function inline(node: globalThis.Node, inherited: InlineMark[] = []): TiptapEditorialNode[] {
  if (node.nodeType === 3) {
    const text = node.textContent ?? "";
    return text ? [{type:"text",text,...(inherited.length ? {marks:inherited} : {})}] : [];
  }
  if (node.nodeType !== 1) return [];
  const el = node as HTMLElement;
  if (dropped.has(el.tagName) || el.style.display === "none" || el.style.visibility === "hidden") return [];
  if (el.tagName === "BR") return [{type:"hardBreak"}];
  if (el.tagName === "IMG") {
    const text = el.getAttribute("alt");
    return text ? [{type:"text",text}] : [];
  }
  const marks = mergeMarks(inherited,marksFor(el));
  return [...el.childNodes].flatMap(child => inline(child,marks));
}
function textOf(el: HTMLElement) {
  return inline(el).map(n => n.type === "hardBreak" ? "\n" : n.text ?? "").join("").trim();
}
function paragraph(el: HTMLElement, options: PasteOptions, inherited: InlineMark[] = []): TiptapEditorialNode {
  const title = /^H([1-6])$/.exec(el.tagName);
  const level = title && options.allowHeadings !== false ? Math.max(2,Math.min(4,Number(title[1]))) : null;
  const attrs = normalizeEditorialParagraphStyle({textAlign:el.style.textAlign,lineHeight:Number(el.style.lineHeight)});
  const content = inline(el,inherited);
  if (el.tagName === "BLOCKQUOTE" && options.allowQuotes !== false) return {type:"blockquote",content:[{type:"paragraph",content}]};
  return {type:level ? "heading" : "paragraph",...(level ? {attrs:{...attrs,level}} : Object.keys(attrs).length ? {attrs} : {}),content};
}
export function htmlToArticlePaste(html: string, options: PasteOptions = {}): TiptapEditorialNode[] {
  // Template content is inert; the clipboard DOM is never mounted.
  const template = document.createElement("template");
  template.innerHTML = html;
  const nodes: TiptapEditorialNode[] = [];
  const walk = (parent: HTMLElement | DocumentFragment, inherited: InlineMark[] = []) => {
    let pending: TiptapEditorialNode[] = [];
    const flush = () => {
      if (pending.some(n => n.type === "hardBreak" || n.text?.trim())) nodes.push({type:"paragraph",content:pending});
      pending = [];
    };
    for (const child of [...parent.childNodes]) {
      if (child.nodeType !== 1) { pending.push(...inline(child,inherited)); continue; }
      const el = child as HTMLElement, tag = el.tagName;
      if (dropped.has(tag) || el.style.display === "none" || el.style.visibility === "hidden") continue;
      if (tag === "TABLE") {
        flush();
        const rows = [...(el as HTMLTableElement).rows].map(row => [...row.cells].map(cell => textOf(cell)));
        const columns = Math.max(0,...rows.map(row => row.length));
        if (options.continuous && rows.length && rows.length <= 101 && columns > 0 && columns <= 12
          && ![...el.querySelectorAll("td,th")].some(cell => (cell as HTMLTableCellElement).colSpan !== 1 || (cell as HTMLTableCellElement).rowSpan !== 1)
          && rows.every((row,i) => row.every(cell => cell.length <= (i === 0 ? 500 : 2000)))) {
          const block = createArticleBlock("table");
          if (block.type === "table") nodes.push(...articleBlocksToContinuousNodes([{...block,headers:Array.from({length:columns},(_,i)=>rows[0][i] ?? ""),rows:rows.slice(1).map(row=>Array.from({length:columns},(_,i)=>row[i] ?? ""))}]));
        } else for (const row of rows) nodes.push({type:"paragraph",content:[{type:"text",text:row.join(" | ")}]});
        continue;
      }
      if (tag === "UL" || tag === "OL") {
        flush();
        const items = [...el.querySelectorAll("li")].map(li => {
          const content = [...li.childNodes].filter(n => n.nodeType !== 1 || !["UL","OL"].includes((n as HTMLElement).tagName)).flatMap(n => inline(n,mergeMarks(inherited,marksFor(li))));
          return {type:"listItem",content:[{type:"paragraph",content}]};
        }).filter(item => item.content[0].content.length);
        for (let i=0;i<items.length;i+=100) nodes.push({type:tag === "UL" ? "bulletList" : "orderedList",content:items.slice(i,i+100)});
        continue;
      }
      if (/^(P|H[1-6]|BLOCKQUOTE|PRE)$/.test(tag)) {
        flush(); nodes.push(paragraph(el,options,inherited)); continue;
      }
      if (["DIV","SECTION","ARTICLE","BODY","MAIN","HEADER","FOOTER","FIGURE","FIGCAPTION"].includes(tag)) {
        flush(); walk(el,mergeMarks(inherited,marksFor(el))); continue;
      }
      pending.push(...inline(el,inherited));
    }
    flush();
  };
  walk(template.content);
  return nodes;
}
function plainNodes(text: string, options: PasteOptions) {
  const normalized = text.replace(/\r\n?/g,"\n");
  if (/^(?:#{2,4}\s|[-*]\s|\d+\.\s)/m.test(normalized) || /\*\*[^*]+\*\*/.test(normalized)) {
    const nodes = editorialToTiptap(legacyRichTextToDocument(normalized)).content;
    return nodes.map(node => node.type === "heading" && options.allowHeadings === false ? {...node,type:"paragraph",attrs:undefined} : node.type === "blockquote" && options.allowQuotes === false ? node.content![0] : node);
  }
  return normalized.split("\n").map(line => ({type:"paragraph",content:line ? [{type:"text",text:line}] : []}));
}
export function pasteArticleClipboard(view: EditorView, event: ClipboardEvent, options: PasteOptions = {}): boolean {
  const clipboard = event.clipboardData;
  if (!clipboard) return false;
  const plain = clipboard.getData("text/plain"), html = clipboard.getData("text/html");
  if (!plain && !html) return false;
  const sourceField = view.state.selection.$from.depth ? view.state.selection.$from.node(1).attrs.sourceField : null;
  let beforeBoundary = false;
  if (options.continuous) view.state.doc.forEach((node,offset) => {
    if (node.type.name === "psipediaArticleWidget" && node.attrs.kind === "boundary" && view.state.selection.from <= offset) beforeBoundary = true;
  });
  const effective = {...options,continuous:options.continuous && !beforeBoundary && sourceField !== "intro"};
  const insert = (nodes: TiptapEditorialNode[]) => {
    if (!nodes.length) return false;
    const prose = nodes.filter(n=>n.type !== "psipediaArticleWidget");
    // Validate before dispatch so malformed pasted marks cannot invalidate saving.
    if (prose.length) tiptapToEditorial({type:"doc",content:prose});
    const parsed: ProseMirrorNode[] = nodes.map(node => view.state.schema.nodeFromJSON(sourceField === "intro" && node.type !== "psipediaArticleWidget" ? {...node,attrs:{...node.attrs,sourceField:"intro"}} : node));
    const fragment = Fragment.fromArray(parsed);
    const slice = parsed.some(n=>n.type.name === "psipediaArticleWidget") ? new Slice(fragment,0,0) : Slice.maxOpen(fragment);
    view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
    return true;
  };
  if (html && !options.forcePlain && html.length <= 500000) {
    try { if (insert(htmlToArticlePaste(html,effective))) return true; } catch { /* use plain fallback */ }
  }
  try {
    if (!options.forcePlain && insert(plainNodes(plain,effective))) return true;
  } catch { /* preserve raw text if markup is too complex */ }
  const {from,to} = view.state.selection;
  if (plain) view.dispatch(view.state.tr.insertText(plain.replace(/\r\n?/g,"\n"),from,to).scrollIntoView());
  return true;
}
