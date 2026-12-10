import type { VerifiedEditorialBody, VerifiedEditorialMedia } from "./article-editorial-projection.ts";
import { notionArticleMainImageSource } from "./notion-article-image-source.ts";
import {
  isInternalArticleInstructionText, isNotionOnlySocialDraftHeading,
  isPhotoAttributionHeading, isPrivateEditorialArticleHeading,
} from "./public-editorial-guard.ts";

type Row = Record<string, unknown>;
function record(value: unknown): Row | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}
function only(value: Row, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}
function text(value: unknown): value is string {
  return typeof value === "string" && value === value.normalize("NFC").trim() && !/[\r\n\t]/.test(value);
}
function plainNotion(value: unknown, limit: number): string | undefined {
  if (!Array.isArray(value) || value.length >= limit) return;
  let result = "";
  for (const raw of value) {
    const item = record(raw), content = record(item?.text), marks = record(item?.annotations);
    if (!item || item.type !== "text" || !content || typeof content.content !== "string" ||
        content.content !== item.plain_text || !(item.href == null && content.link == null) ||
        (item.annotations !== undefined && (!marks || Object.entries(marks).some(([name, value]) =>
          name === "color" ? value !== "default" : !["bold","italic","strikethrough","underline","code"].includes(name) || value !== false)))) return;
    result += content.content;
  }
  return text(result) ? result : undefined;
}
type BodyRun = { text: string; bold: boolean; italic: boolean; href: string | null };

function addRun(runs: BodyRun[], value: BodyRun) {
  const prior = runs.at(-1);
  if (prior && prior.bold === value.bold && prior.italic === value.italic && prior.href === value.href) {
    prior.text += value.text;
  } else runs.push(value);
}
function richEvidence(runs: BodyRun[]): BodyRun[] | null {
  return runs.some(run => run.bold || run.italic || run.href !== null) ? runs : null;
}
function canonicalHref(value: unknown): value is string {
  return https(value) && value.length <= 2000 && new URL(value).toString() === value;
}
function adminParagraphEvidence(value: unknown, expected: string): BodyRun[] | null | undefined {
  if (value == null) return null;
  const doc = record(value);
  if (!doc || !only(doc, ["type","version","content"]) || doc.type !== "doc" ||
      (doc.version !== 1 && doc.version !== 2) || !Array.isArray(doc.content) || doc.content.length !== 1) return;
  const p = record(doc.content[0]);
  if (!p || !only(p, ["type","content"]) || p.type !== "paragraph" ||
      !Array.isArray(p.content) || !p.content.length || p.content.length >= 100) return;
  const runs: BodyRun[] = [];
  for (const raw of p.content) {
    const node = record(raw);
    if (!node || !only(node, ["type","text","marks"]) || node.type !== "text" || typeof node.text !== "string" ||
        !node.text || /[\r\n\t]/.test(node.text) || (node.marks !== undefined && !Array.isArray(node.marks))) return;
    const run: BodyRun = { text:node.text, bold:false, italic:false, href:null };
    for (const rawMark of (node.marks ?? []) as unknown[]) {
      const mark = record(rawMark);
      if (!mark) return;
      if (mark.type === "bold" && !run.bold && only(mark, ["type"])) run.bold = true;
      else if (mark.type === "italic" && !run.italic && only(mark, ["type"])) run.italic = true;
      else if (mark.type === "link" && run.href === null && only(mark, ["type","href"]) && canonicalHref(mark.href)) run.href = mark.href;
      else return;
    }
    addRun(runs, run);
  }
  return runs.map(run => run.text).join("") === expected ? richEvidence(runs) : undefined;
}
function notionParagraphEvidence(value: unknown): { plain: string; rich: BodyRun[] | null } | undefined {
  if (!Array.isArray(value) || !value.length || value.length >= 100) return;
  const runs: BodyRun[] = [];
  for (const raw of value) {
    const item = record(raw), content = record(item?.text), marks = record(item?.annotations);
    if (!item || item.type !== "text" || !content || typeof content.content !== "string" ||
        !content.content || content.content !== item.plain_text || /[\r\n\t]/.test(content.content)) return;
    if (item.annotations !== undefined && (!marks || Object.entries(marks).some(([name, value]) => {
      if (name === "color") return value !== "default";
      if (name === "bold" || name === "italic") return typeof value !== "boolean";
      return !["strikethrough","underline","code"].includes(name) || value !== false;
    }))) return;
    const link = record(content.link);
    const href = content.link == null ? null : link && only(link, ["url"]) && canonicalHref(link.url) ? link.url : undefined;
    if (href === undefined || item.href !== undefined && item.href !== href) return;
    addRun(runs, { text:content.content, bold:marks?.bold === true, italic:marks?.italic === true, href });
  }
  return { plain:runs.map(run => run.text).join(""), rich:richEvidence(runs) };
}
function supportedBodyText(value: unknown): value is string {
  return text(value) && !!value && value.length <= 20_000 && !isInternalArticleInstructionText(value) &&
    // Plain editor strings may be parsed as legacy Markdown by the Admin renderer.
    !/[\[\]*_<>\\`]/.test(value) && value === value.replace(/\s+/g," ") &&
    !/^(?:#{2,3}|[-•]|\d+[.)])\s/.test(value);
}
function ordinaryHeading(value: string) {
  return !isPrivateEditorialArticleHeading(value) && !isPhotoAttributionHeading(value) &&
    !isNotionOnlySocialDraftHeading(value, ["Facebook","Instagram"]) &&
    !/^(?:seo|článok [—-] draft|obsah článku|osnova článku|psipedia – koniec úvodu)$/iu.test(value);
}

/** Narrow proof: native paragraphs can preserve bold, italic and canonical
 * HTTPS links. The existing importer flattens heading/list marks, nested
 * lists, templates and manifests, so these still require review. */
export function projectAdminShadowBody(article: Row): VerifiedEditorialBody | undefined {
  if (!supportedBodyText(article.intro) || !Array.isArray(article.blocks) || article.blocks.length > 250) return;
  const introRichText = adminParagraphEvidence(article.introRichText, article.intro);
  if (introRichText === undefined) return;
  const blocks: Row[] = [];
  for (const raw of article.blocks) {
    const block = record(raw);
    if (!block) return;
    if (block.type === "text" && only(block, ["id","type","content","richText","alignment"]) &&
        (block.alignment === undefined || block.alignment === "left") && supportedBodyText(block.content)) {
      const rich = adminParagraphEvidence(block.richText, block.content);
      if (rich === undefined) return;
      blocks.push({ type:"text", content:block.content, ...(rich ? { richText:rich } : {}) });
    } else if ((block.type === "h2" || block.type === "h3") && only(block, ["id","type","text"]) &&
        supportedBodyText(block.text) && block.text.length <= 300 && ordinaryHeading(block.text)) {
      blocks.push({ type:block.type, text:block.text });
    } else if ((block.type === "bullet-list" || block.type === "numbered-list") && only(block, ["id","type","items"]) &&
        Array.isArray(block.items) && block.items.length > 0 && block.items.length <= 100 &&
        block.items.every(item => supportedBodyText(item) && item.length <= 2000) && blocks.at(-1)?.type !== block.type) {
      // The importer coalesces adjacent list blocks of the same kind.
      blocks.push({ type:block.type, items:[...block.items] });
    } else return;
  }
  return { intro:article.intro, introRichText, blocks };
}

/** `complete` is set only by the caller that exhausted pagination; pass the
 * entire provider block stream, not just the blocks the importer kept. */
export function projectNotionShadowBody(input: {
  blocks: readonly unknown[];
  complete: boolean;
  // A Notion check mark is editor-only for the importer. A writeback
  // caller may opt in only if it preserves native checklist blocks unchanged.
  includeChecklistText?: boolean;
}): VerifiedEditorialBody | undefined {
  if (input.complete !== true || input.blocks.length === 0) return;
  let intro: string | undefined;
  let introRichText: BodyRun[] | null = null;
  const blocks: Row[] = [], ids = new Set<string>();
  for (const raw of input.blocks) {
    const node = record(raw);
    if (!node || node.has_children !== false || node.archived === true || node.in_trash === true ||
        typeof node.id !== "string" || !node.id || ids.has(node.id) || node.children !== undefined) return;
    ids.add(node.id);
    const checklist = input.includeChecklistText === true && node.type === "to_do";
    if (node.type !== "paragraph" && node.type !== "heading_2" && node.type !== "heading_3" &&
        node.type !== "bulleted_list_item" && node.type !== "numbered_list_item" && !checklist) return;
    const body = record(node[node.type as string]);
    if (!body || !only(body, checklist ? ["rich_text","color","checked"] : ["rich_text","color","is_toggleable"]) ||
        (checklist && typeof body.checked !== "boolean") ||
        !(body.color === undefined || body.color === "default") ||
        !(body.is_toggleable === undefined || body.is_toggleable === false)) return;
    const paragraph = notionParagraphEvidence(body.rich_text);
    if (!paragraph || !supportedBodyText(paragraph.plain) || (node.type !== "paragraph" && paragraph.rich)) return;
    const { plain:value, rich } = paragraph;
    if (intro === undefined) {
      if (node.type !== "paragraph") return;
      intro = value;
      introRichText = rich;
    } else if (node.type === "paragraph") {
      blocks.push({ type:"text", content:value, ...(rich ? { richText:rich } : {}) });
    } else if (node.type === "bulleted_list_item" || node.type === "numbered_list_item" || checklist) {
      if (value.length > 2000) return;
      const type = node.type === "numbered_list_item" ? "numbered-list" : "bullet-list";
      const prior = blocks.at(-1);
      if (prior?.type === type) {
        const items = prior.items as string[];
        if (items.length >= 100) return;
        items.push(value);
      } else blocks.push({ type, items:[value] });
    } else if (value.length <= 300 && ordinaryHeading(value)) blocks.push({ type:node.type === "heading_2" ? "h2" : "h3", text:value });
    else return;
  }
  return intro === undefined || blocks.length > 250 ? undefined : { intro, introRichText, blocks };
}

function https(value: unknown): value is string {
  if (!text(value) || !value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}
function field(props: Row, name: string, type: string) {
  const prop = record(props[name]);
  return prop?.type === type && prop.has_more !== true ? prop : undefined;
}
function asNullable(value: unknown, limit: number) {
  if (value === null || value === "") return null;
  return text(value) && value.length <= limit ? value : undefined;
}

const canonicalHeroKey = /^articles\/\d{4}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:jpe?g|png|webp|avif|gif)$/;
export function canonicalArticleR2Key(value: unknown): string | undefined {
  return typeof value === "string" && value === value.trim() && canonicalHeroKey.test(value) ? value : undefined;
}
type CanonicalHeroObject = {
  key: string; version: string; etag: string; size: number; httpMetadata?: { contentType?: string };
};
export type CanonicalShadowHero = { siteOrigin: string; object: CanonicalHeroObject };

/** No redirects, transforms, aliases, controls, query strings, or arbitrary remote asset addresses. */
export function canonicalNotionShadowHeroKey(page: { properties?: Row }, siteOrigin: string) {
  const prop = page.properties ?? {};
  const files = field(prop, "Titulný obrázok", "files")?.files;
  const url = field(prop, "Hlavný obrázok URL", "url")?.url;
  const prefix = siteOrigin + "/media/";
  if (!Array.isArray(files) || files.length !== 0 || typeof url !== "string" || !url.startsWith(prefix)) return;
  const key = url.slice(prefix.length);
  return canonicalArticleR2Key(key);
}

export function canonicalShadowHeroIdentity(key: unknown, object: CanonicalHeroObject | null | undefined) {
  if (typeof key !== "string" || !canonicalHeroKey.test(key) ||
      object?.key !== key || !Number.isSafeInteger(object.size) || object.size <= 0 ||
      !object.version?.trim() || !object.etag?.trim()) return;
  const suffix = key.slice(key.lastIndexOf(".") + 1);
  if (object.httpMetadata?.contentType !== "image/" + (suffix === "jpg" ? "jpeg" : suffix)) return;
  // This is a pointer to the exact R2 object version, not equality of two
  // unrelated URLs or equality of reencoded/transformed image bytes.
  return "r2-article-v1:" + JSON.stringify([key, object.version, object.etag]);
}

export function projectNotionShadowHero(page: { properties?: Row }, canonical?: CanonicalShadowHero): VerifiedEditorialMedia | undefined {
  const props = page.properties;
  if (!props) return;
  const url = field(props, "Hlavný obrázok URL", "url")?.url;
  const files = field(props, "Titulný obrázok", "files")?.files;
  if (!Array.isArray(files) || files.length > 1) return;
  let identity: string | null = null;
  if (url !== null) {
    if (!canonical) return;
    const verified = canonicalShadowHeroIdentity(canonicalNotionShadowHeroKey(page, canonical.siteOrigin), canonical.object);
    if (!verified) return;
    identity = verified;
  } else if (files.length === 1) {
    const file = record(files[0]);
    if (file?.type !== "file" || typeof file.id !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(file.id) ||
        !https(record(file.file)?.url)) return;
    try {
      const provider = notionArticleMainImageSource(page);
      if (provider.kind !== "file" || provider.identity !== "notion-file:" + file.id) return;
      identity = provider.identity;
    } catch { return; }
  }
  const alt = asNullable(plainNotion(field(props,"Alt text obrázka","rich_text")?.rich_text, 25),250);
  const caption = asNullable(plainNotion(field(props,"Popis fotografie","rich_text")?.rich_text, 25),600);
  const credit = asNullable(plainNotion(field(props,"Kredit fotografie","rich_text")?.rich_text, 25),240);
  const creditUrl = field(props, "Zdroj obrázka", "url")?.url;
  if (alt === undefined || caption === undefined || credit === undefined || !(creditUrl === null || https(creditUrl))) return;
  return { identity, alt, caption, credit, creditUrl: https(creditUrl) ? creditUrl : null };
}

export type ShadowHeroProvenance = {
  /** The source ID from the trusted provider observation and R2 HEAD of the exact key. */
  sourceIdentity: string;
  object: { key: string; customMetadata?: Record<string, string> };
};

export async function projectAdminShadowHero(article: Row, evidence?: ShadowHeroProvenance, canonical?: CanonicalShadowHero): Promise<VerifiedEditorialMedia | undefined> {
  const alt = asNullable(article.imageAlt,250), caption = asNullable(article.imageCaption,600);
  const credit = asNullable(article.imageCredit,240), creditUrl = article.imageCreditUrl;
  if (alt === undefined || caption === undefined || credit === undefined || !(creditUrl === null || https(creditUrl))) return;
  // Admin-only crop and separate social images are not part of this proof.
  let identity: string | null = null;
  if (!(article.image === null && article.imageKey === null)) {
    const key = article.imageKey;
    if (typeof key !== "string" || article.image !== "/media/" + key) return;
    if (/^articles\/\d{4}\/[a-f0-9-]{36}\.[a-z0-9]+$/i.test(key) &&
        evidence?.object.key === key && evidence.object.customMetadata?.source === "notion-sync" &&
        /^notion-file:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(evidence.sourceIdentity)) {
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(evidence.sourceIdentity));
      const hash = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,"0")).join("");
      if (evidence.object.customMetadata.notionSourceHash === hash) identity = evidence.sourceIdentity;
    }
    if (identity === null) {
      const verified = canonicalShadowHeroIdentity(key, canonical?.object);
      if (!verified) return;
      identity = verified;
    }
  }
  return { identity, alt, caption, credit, creditUrl: https(creditUrl) ? creditUrl : null };
}
