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

function plainNotionCell(properties: RecordValue, name: string, type: "title" | "rich_text" | "checkbox") {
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
    value += item.plain_text;
  }
  return cleanText(value);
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
type VerifiedProjections = { body?: VerifiedEditorialBody; hero?: VerifiedEditorialMedia };

function verifiedParts(target: Values, options: VerifiedProjections) {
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
