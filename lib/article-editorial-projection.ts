import { projectArticleCanonicalOverride } from "./seo-canonical-url.ts";
import { legacyRichTextToDocument, normalizeEditorialRichText } from "./editorial-content.ts";
import {
  ARTICLE_EDITORIAL_GROUPS, type ArticleEditorialGroup, type EditorialDigest, type EditorialObservation,
} from "./article-editorial-sync-plan.ts";

type Values = Partial<Record<ArticleEditorialGroup, unknown>>;
type RecordValue = Record<string, unknown>;

/** These cells are genuinely editable and have the same meaning on both sides. */
const notionCells = {
  title: ["Názov", "title"], excerpt: ["Perex", "rich_text"],
  socialCaption: ["Popis na sociálne siete", "rich_text"],
  seoTitle: ["SEO title", "rich_text"], metaDescription: ["Meta description", "rich_text"],
  focusKeyword: ["Hlavné kľúčové slovo", "rich_text"],
  ogTitle: ["OG title", "rich_text"], ogDescription: ["OG popis", "rich_text"],
  noindex: ["Noindex", "checkbox"],
} as const;

const seoCells = {
  seoTitle: "title", metaDescription: "description", focusKeyword: "focusKeyword",
  ogTitle: "ogTitle", ogDescription: "ogDescription", noindex: "noindex",
} as const;

function record(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
    ? value as RecordValue : undefined;
}

function cleanText(value: unknown): string | null | undefined {
  if (typeof value !== "string") return value === null ? null : undefined;
  return value.normalize("NFC").replace(/\r\n?/g, "\n").trim() || null;
}

function plainNotionCell(properties: RecordValue, name: string, type: "title" | "rich_text" | "checkbox", exactText = false) {
  const prop = Object.hasOwn(properties, name) ? record(properties[name]) : undefined;
  if (!prop || prop.type !== type || prop.has_more === true) return undefined;
  if (type === "checkbox") return typeof prop.checkbox === "boolean" ? prop.checkbox : undefined;
  const items = prop[type];
  if (!Array.isArray(items) || items.length >= 25) return undefined;
  let value = "";
  for (const raw of items) {
    const item = record(raw), text = record(item?.text), marks = record(item?.annotations);
    if (!item || item.type !== "text" || typeof item.plain_text !== "string" ||
        item.href || text?.link || (marks && Object.entries(marks).some(
          ([name, mark]) => name === "color" ? mark !== "default" : mark === true,
        ))) return undefined;
    if (exactText && (!text || text.content !== item.plain_text ||
        (item.annotations !== undefined && (!marks || Object.entries(marks).some(([name, value]) =>
          name === "color" ? value !== "default" : !["bold", "italic", "strikethrough", "underline", "code"].includes(name) || value !== false))))) {
      return undefined;
    }
    value += item.plain_text;
  }
  const cleaned = cleanText(value);
  return exactText && value !== (cleaned ?? "") ? undefined : cleaned;
}

const takeawayNotionName = "To najdôležitejšie";

function takeawayDocumentText(value: unknown): string | undefined {
  const doc = record(value);
  if (!doc || Object.keys(doc).some(k => k !== "type" && k !== "version" && k !== "content") ||
      doc.type !== "doc" || (doc.version !== 1 && doc.version !== 2) ||
      !Array.isArray(doc.content) || doc.content.length > 1) return;
  if (!doc.content.length) return "";
  const paragraph = record(doc.content[0]);
  if (!paragraph || Object.keys(paragraph).some(k => k !== "type" && k !== "content") ||
      paragraph.type !== "paragraph" || !Array.isArray(paragraph.content) || !paragraph.content.length) return;
  let plain = "";
  for (const raw of paragraph.content) {
    const node = record(raw);
    if (!node || Object.keys(node).some(k => k !== "type" && k !== "text" && k !== "marks") ||
        node.type !== "text" || typeof node.text !== "string" || !node.text ||
        !(node.marks === undefined || Array.isArray(node.marks) && node.marks.length === 0)) return;
    plain += node.text;
  }
  return plain;
}

/** Only an empty document or exact unstyled plain paragraph can be represented
 * in both the current Admin rich field and the Notion property. Do not equate
 * a Markdown interpretation, normalized-away marks, or an unsupported node. */
export function projectAdminPlainTakeaway(text: unknown, rich: unknown): string | null | undefined {
  if (typeof text !== "string" || rich === undefined || /[\r\n\t\0]/.test(text) ||
      text !== text.trim().normalize("NFC")) return undefined;
  const legacyDocument = legacyRichTextToDocument(text);
  if (takeawayDocumentText(legacyDocument) !== text || takeawayDocumentText(normalizeEditorialRichText(legacyDocument)) !== text)
    return undefined;
  const document = rich === null ? legacyDocument : rich;
  if (takeawayDocumentText(document) !== text || takeawayDocumentText(normalizeEditorialRichText(document)) !== text)
    return undefined;
  return text || null;
}

function canonicalTopicLabels(values: unknown[]): string[] | undefined {
  if (values.length >= 25) return undefined;
  const labels: string[] = [], keys = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string" || !value || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value) ||
        value !== value.trim().replace(/\s+/g, " ").normalize("NFC")) return undefined;
    const key = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (keys.has(key)) return undefined;
    keys.add(key); labels.push(value);
  }
  return labels.sort();
}

function notionTopics(value: unknown): string[] | undefined {
  const prop = record(value);
  if (!prop || prop.type !== "multi_select" || prop.has_more === true || !Array.isArray(prop.multi_select)) return undefined;
  return canonicalTopicLabels(prop.multi_select.map(raw => record(raw)?.name));
}

function adminTopics(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = new Set<number>(), labels: unknown[] = [];
  for (const raw of value) {
    const topic = record(raw);
    if (!topic || topic.isActive !== true || typeof topic.id !== "number" ||
        !Number.isSafeInteger(topic.id) || topic.id <= 0 || ids.has(topic.id)) return undefined;
    ids.add(topic.id); labels.push(topic.label);
  }
  return canonicalTopicLabels(labels);
}

function dateOnly(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const day = new Date(value + "T00:00:00Z");
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value ? value : undefined;
}

/** Must be resolved from verified body parsing / source media identity, never a fallback. */
export type VerifiedEditorialBody = { intro: string; introRichText: unknown; blocks: readonly unknown[] };
export type VerifiedEditorialMedia = { identity: string | null; alt: string | null; caption: string | null; credit: string | null; creditUrl: string | null };
export type VerifiedEditorialOgImage = { key: string; identity: string; url: string };
type VerifiedProjections = { body?: VerifiedEditorialBody; hero?: VerifiedEditorialMedia; ogImage?: VerifiedEditorialOgImage | null };

function verifiedParts(target: Values, options: VerifiedProjections) {
  // Only a caller that independently verified the R2 object may supply this
  // group; the Notion URL and derived hero fallback are not proof.
  if (options.ogImage === null) target.ogImage = null;
  else if (options.ogImage?.identity.startsWith("r2-article-v1:"))
    target.ogImage = options.ogImage.identity;
  if (options.body) {
    const { intro, introRichText, blocks } = options.body;
    const canonicalBlocks = blocks.map(block => {
      const row = record(block);
      if (!row || typeof row.type !== "string") return undefined;
      // The exact same editorial node has different provider/renderer IDs.
      const { id: _id, ...content } = row;
      return content;
    });
    if (canonicalBlocks.every(block => block !== undefined)) {
      target.body = { intro: cleanText(intro), introRichText, blocks: canonicalBlocks };
    }
  }
  if (options.hero) {
    const media = options.hero;
    const { identity } = media;
    if (identity === null || typeof identity === "string" && identity.trim().length > 0) {
      // An owned R2 URL and its Notion attachment URL can describe the same
      // image; a caller must prove a shared identity before passing this value.
      target.hero = {
        identity, alt: cleanText(media.alt), caption: cleanText(media.caption),
        credit: cleanText(media.credit), creditUrl: cleanText(media.creditUrl),
      };
    }
  }
}

function put(target: Values, field: ArticleEditorialGroup, value: unknown) {
  if (value !== undefined) target[field] = value;
}

export function projectNotionArticleEditorialValues(
  properties: RecordValue, verified: VerifiedProjections = {},
): Values {
  const result: Values = {};
  for (const [group, [name, type]] of Object.entries(notionCells)) {
    put(result, group as ArticleEditorialGroup, plainNotionCell(properties, name, type));
  }
  put(result, "topics", notionTopics(properties["Témy článku"]));
  const takeaway = plainNotionCell(properties, takeawayNotionName, "rich_text", true);
  if (takeaway !== undefined) put(result, "takeaway", projectAdminPlainTakeaway(takeaway ?? "", null));
  const canonical = record(properties["Canonical URL"]);
  if (canonical?.type === "url" && canonical.has_more !== true && canonical.url !== "")
    put(result, "canonicalOverride", projectArticleCanonicalOverride(canonical.url));
  const updateDate = record(properties["Dátum poslednej aktualizácie"]);
  const date = record(updateDate?.date);
  const updatedLabel = plainNotionCell(properties, "Zobraziť aktualizáciu", "checkbox");
  const day = updateDate?.type === "date" && updateDate.has_more !== true
    ? updateDate.date === null ? null : date?.end == null && date?.time_zone == null ? dateOnly(date?.start) : undefined
    : undefined;
  if (typeof updatedLabel === "boolean" && day !== undefined) result.updatedLabel = { day, show: updatedLabel };
  verifiedParts(result, verified);
  return result;
}

export function projectAdminArticleEditorialValues(
  article: RecordValue, verified: VerifiedProjections & { storedAdminScalars?: boolean } = {},
): Values {
  const result: Values = {};
  for (const [group, key] of [["title", "title"], ["excerpt", "excerpt"], ["socialCaption", "socialCaption"]] as const) {
    // The full persisted DTO elides known nullable text cells. A partial
    // projection must continue to distinguish omitted cells from clears.
    if (group === "socialCaption" && verified.storedAdminScalars && article[key] === undefined)
      put(result, group, null);
    else if (Object.hasOwn(article, key)) put(result, group, cleanText(article[key]));
  }
  const seo = record(article.seo);
  if (seo || (verified.storedAdminScalars && article.seo === undefined)) for (const [group, key] of Object.entries(seoCells)) {
    if (verified.storedAdminScalars && group !== "noindex" && seo?.[key] === undefined) {
      put(result, group as ArticleEditorialGroup, null);
      continue;
    }
    if (!seo || !Object.hasOwn(seo, key)) continue;
    const value = seo[key];
    put(result, group as ArticleEditorialGroup,
      group === "noindex" ? typeof value === "boolean" ? value : undefined : cleanText(value));
  }
  put(result, "topics", adminTopics(article.topics));
  put(result, "takeaway", projectAdminPlainTakeaway(article.takeaway, article.takeawayRichText));
  if (seo && verified.storedAdminScalars && seo.canonicalUrl === undefined)
    put(result, "canonicalOverride", null);
  else if (seo && Object.hasOwn(seo, "canonicalUrl"))
    put(result, "canonicalOverride", projectArticleCanonicalOverride(seo.canonicalUrl));
  const rawDay = article.contentUpdatedAt;
  // D1 stores an ISO start-of-day instant for this day-only Admin field.
  const day = dateOnly(typeof rawDay === "string" && /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/.test(rawDay)
    ? rawDay.slice(0, 10) : rawDay);
  if (day !== undefined && typeof article.showUpdated === "boolean") {
    result.updatedLabel = { day, show: article.showUpdated };
  }
  verifiedParts(result, verified);
  return result;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean" ||
      typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let i = 0; i < value.length; i++) items.push(canonicalJson(value[i]));
    return "[" + items.join(",") + "]";
  }
  const row = record(value);
  if (!row) throw new Error("ARTICLE_EDITORIAL_UNOBSERVABLE_VALUE");
  return "{" + Object.keys(row).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(row[key])).join(",") + "}";
}

/** Only digest a verified canonical observation. Invalid nested data is missing, never a clear. */
export async function digestArticleEditorialValues(values: Values): Promise<EditorialObservation> {
  const result: Partial<Record<ArticleEditorialGroup, EditorialDigest>> = {};
  for (const group of ARTICLE_EDITORIAL_GROUPS) {
    if (!Object.hasOwn(values, group)) continue;
    const value = values[group];
    if (value === null) {
      result[group] = null;
      continue;
    }
    let canonical: string;
    try { canonical = canonicalJson(value); }
    catch { continue; }
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    result[group] = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  return result;
}
