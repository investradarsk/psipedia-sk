import { adminMediaIdentity } from "./admin-media-library.ts";
import { findSimilarArticles, strongArticleDuplicate } from "./article-similarity-review.ts";
import { rotateNotionDiscovery, mergeNotionDiscovery } from "./notion-discovery-cursor.ts";
import { sameNotionProperty } from "./notion-selective-property-patch";
import { notionPageMustSkipInboundSync } from "./admin-record-lifecycle";
import { effectiveArticleStatus } from "@/lib/article-effective-status";
import { isIsoDay } from "@/lib/article-publication-dates";
import { ARTICLE_NOTION_SEO_PROPERTIES as SEO, articleSeoFromNotion, articleSeoExplicitClears, articleSeoSignedChangedFields, type ArticleSeoRemoteValues, type ArticleNotionSeoKey } from "./notion-article-seo-properties";
import { decodeArticleSeoReceipt, encodeArticleSeoReceipt } from "./notion-article-seo-receipt";
import { articleSeoChangedFields, articleSeoUnacknowledgedRemoteFields, planArticleSeoIndependentWriteback, projectArticleSeoConfirmedBaseline, verifyArticleSeoPatch, type ArticleSeoFieldFailure } from "./notion-article-seo-writeback";
import { notionRequest as notionSharedRequest } from "@/lib/notion-sync-shared";
import { recordNotionTransfer } from "@/lib/notion-transfer-audit";
import { readNotionFieldAuthorities, type NotionFieldMode } from "@/lib/notion-field-authority";
import {
  createManagedArticle,
  deleteManagedArticle,
  getManagedArticleById,
  getPublishedArticle,
  isArticleSlugConflict,
  updateManagedArticle,
  type ManagedArticle,
  type ManagedArticleInput,
} from "@/lib/article-store";
import { normalizeArticleBlocks, type ArticleBlock } from "@/lib/article-blocks";
import {
  hasCompletePublicPhotoCredit,
  isInternalArticleInstructionText,
  isNotionOnlySocialDraftHeading,
  isPhotoAttributionHeading,
  isPrivateEditorialArticleHeading,
  photoCreditFromNotionAttribution,
} from "@/lib/public-editorial-guard";
import { preserveArticlePromoBlocks } from "@/lib/article-promo";
import { notionArticleMainImageSource } from "@/lib/notion-article-image-source";
import { assertPublishedRelatedBlocks } from "@/lib/notion-article-related-publication";
import {
  EDITORIAL_RICH_TEXT_LEGACY_VERSION,
  EDITORIAL_RICH_TEXT_VERSION,
  sanitizeEditorialHref,
  type EditorialRichTextDocument,
  type EditorialRichTextInline,
  type EditorialRichTextMark,
} from "@/lib/editorial-content";
import { articleHref } from "@/lib/portal";
import { isBreedArticlePlacementChange, isBreedArticleNotionChange, notionArticleBreedPlacement, type NotionArticleBreedPlacement } from "@/lib/notion-article-breed-placement";
import {
  buildNotionEditorialPlan,
  buildEditorialStructure, buildEditorialAppend, observeEditorialStructure, editorialInsertionIds,
  articleFirstCopyBody, verifyArticleFirstCopyBody,
  notionEditorialBlockShape,
  notionEditorialPropertyText,
  type NotionEditorialPlan,
  type RemoteArticleBlock,
} from "@/lib/notion-article-content-plan";
import {
  isCompatibleLegacyArticleSubsection,
  resolveCanonicalArticleSubsection,
} from "@/lib/article-subsection-taxonomy";
import { SITE_URL } from "@/config/public-site";

export type NotionSyncBindings = {
  NOTION_MIGRATION_PAUSED?: string;
  NOTION_ARTICLE_SYNC_ENABLED?: string;
  NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED?: string;
  NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR?: string;
  NOTION_ARTICLE_EDITORIAL_PILOT_PAIR?: string;
  NOTION_PROFILE_AUTHORITY_MODE?: string;
  NOTION_API_TOKEN?: string;
  NOTION_ARTICLES_DATA_SOURCE_ID?: string;
  NOTION_BREEDS_WORK_DATA_SOURCE_ID?: string;
  BUCKET?: R2Bucket;
};

type NotionPage = {
  id: string;
  parent?: { type?: string; data_source_id?: string };
  archived?: boolean;
  in_trash?: boolean;
  last_edited_time?: string;
  properties?: Record<string, unknown>;
};

type NotionBlock = {
  id: string;
  type: string;
  has_children?: boolean;
  children?: NotionBlock[];
  [key: string]: unknown;
};

type NotionQueryResponse = {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
};

type NotionBlocksResponse = {
  results?: NotionBlock[];
  has_more?: boolean;
  next_cursor?: string | null;
};

type SyncMappingRow = {
  article_id: number;
  content_hash: string;
  last_synced_at: string;
};

export type NotionArticleSyncSummary = {
  enabled: boolean;
  scanned: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  reviewRequired?: number;
  targetGuarded?: boolean;
};

const SYNC_ACTOR = "notion-sync@psipedia.sk";
const MAX_SYNC_ITEMS = 100;
const MAX_LEGACY_READY_RECEIPTS_PER_SWEEP = 30;
const MAX_EDITORIAL_UPDATES_PER_SWEEP = 20;
const MAX_REMOTE_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_REMOTE_IMAGE_REDIRECTS = 3;
const REMOTE_IMAGE_ACCEPT = "image/avif,image/webp,image/png,image/jpeg";
const WIKIMEDIA_USER_AGENT = "PsipediaBot/1.0 (https://psipedia.sk/kontakt)";
const REMOTE_IMAGE_EXTENSIONS = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"],
]);

function flagEnabled(value: unknown) {
  return typeof value === "string" && (value === "1" || value.toLowerCase() === "true");
}

/** Existing article writer is independent of the profile sync rollout. */
export function articleEditorWritebackEnabled(bindings:NotionSyncBindings){
  return flagEnabled(bindings.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED);
}
export function articleEditorialWritebackEligible(bindings:NotionSyncBindings,status:string){
  return status==="draft"||(articleEditorWritebackEnabled(bindings)||bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text")&&(status==="scheduled"||status==="published");
}
function articleEditorTransportEnabled(bindings:NotionSyncBindings){
  return articleEditorWritebackEnabled(bindings)||bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text";
}
/** A partial publication/SEO write is not acknowledgement of the article body.
 * Do not replay old Notion content over a locally saved, unconfirmed revision. */
function hasPendingAdminArticleRevision(article:{updatedBy?:string;updatedAt:string},lastSyncedAt:string){
  if(article.updatedBy===SYNC_ACTOR)return false;
  const receiptTime=Date.parse(lastSyncedAt),adminTime=Date.parse(article.updatedAt);
  return !Number.isFinite(receiptTime)||!Number.isFinite(adminTime)||adminTime>receiptTime;
}
function articleEditorialPageApproved(bindings:NotionSyncBindings,status:string,page:NotionPage){
  // Page identity and withdrawal are checked separately by the writer.
  // Active linked articles need no redakčný Ready/send approval.
  if(articleEditorWritebackEnabled(bindings))return articleEditorialWritebackEligible(bindings,status);
  const state=selectProperty(page,"Stav"),ready=state==="Ready"&&checkboxProperty(page,"Odoslať na Psipedia");
  return status==="draft"?ready:articleEditorialWritebackEligible(bindings,status)&&
    (ready||state==="Publikované"||status==="published"&&state==="Na kontrolu");
}
function stagedArticlePageOwned(bindings:NotionSyncBindings,page:NotionPage){
  return !articleEditorTransportEnabled(bindings) || articlePageOwned(bindings,page);
}
function articlePageOwned(bindings:NotionSyncBindings,page:NotionPage){
  const norm=(id:string)=>id.replaceAll("-","").toLowerCase();
  return Boolean(bindings.NOTION_ARTICLES_DATA_SOURCE_ID&&page.parent?.type==="data_source_id"&&
    page.parent.data_source_id&&norm(page.parent.data_source_id)===norm(bindings.NOTION_ARTICLES_DATA_SOURCE_ID));
}
function articleEditorialScope(before:ManagedArticle,after:ManagedArticle,staged=false){
  const fields:[string,unknown,unknown][]=[
    ["Názov",before.title,after.title],["Perex",before.excerpt,after.excerpt],
    ["Popis na sociálne siete",before.socialCaption??"",after.socialCaption??""],
    ["Hlavný obrázok URL",before.image??"",after.image??""],
    ["Alt text obrázka",before.imageAlt??"",after.imageAlt??""],
    ["Kredit fotografie",before.imageCredit??"",after.imageCredit??""],
    ["Zdroj obrázka",before.imageCreditUrl??"",after.imageCreditUrl??""],
  ];
  if(staged)fields.push(
    ["Témy článku",articleTopicNames(before),articleTopicNames(after)],
    ["Popis fotografie", before.imageCaption ?? "", after.imageCaption ?? ""],
    ["Dátum poslednej aktualizácie", before.contentUpdatedAt?.slice(0, 10) ?? "", after.contentUpdatedAt?.slice(0, 10) ?? ""],
    ["Zobraziť aktualizáciu", Boolean(before.showUpdated), Boolean(after.showUpdated)],
  );
  const changed=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
  return {properties:fields.filter(([,a,b])=>changed(a,b)).map(([name])=>name),
    body:changed([before.intro,before.introRichText,before.blocks],[after.intro,after.introRichText,after.blocks])};
}
function articleTopicNames(article:ManagedArticle):string[]{
  return (article.topics??[]).map(topic=>topic.label).sort();
}
function notionTopicNames(page:NotionPage):string[]|undefined{
  if(!Object.hasOwn(page.properties??{},"Témy článku"))return undefined;
  const raw=page.properties?.["Témy článku"] as Record<string,unknown>|undefined;
  if(raw?.type!=="multi_select")throw Error("NOTION_ARTICLE_TOPIC_SCHEMA_MISMATCH");
  return JSON.parse(notionEditorialPropertyText(raw,"multi_select")) as string[];
}
async function resolveNotionArticleTopicIds(db:D1Database,names:string[]):Promise<number[]>{
  const ids:number[]=[];
  for(const name of names){
    const row=await db.prepare("SELECT id FROM article_topics WHERE label=? LIMIT 2").bind(name).all<{id:number}>();
    if(!row.success||row.results.length!==1)throw Error("NOTION_ARTICLE_TOPIC_UNRESOLVED");
    ids.push(row.results[0].id);
  }
  if(new Set(ids).size!==ids.length)throw Error("NOTION_ARTICLE_TOPIC_AMBIGUOUS");
  return ids;
}
function normalizeText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function richTextRecords(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}

function richTextPlainText(value: unknown) {
  return normalizeText(richTextRecords(value).map((record) => (
    typeof record.plain_text === "string" ? record.plain_text : ""
  )).join(""));
}

function richTextHref(record: Record<string, unknown>) {
  if (typeof record.href === "string") return sanitizeEditorialHref(record.href, true);
  const text = record.text;
  if (!text || typeof text !== "object") return "";
  const link = (text as Record<string, unknown>).link;
  if (!link || typeof link !== "object") return "";
  return sanitizeEditorialHref((link as Record<string, unknown>).url, true);
}

function notionRichTextInline(value: unknown): EditorialRichTextInline[] {
  const nodes: EditorialRichTextInline[] = [];

  for (const record of richTextRecords(value)) {
    const plain = typeof record.plain_text === "string" ? record.plain_text : "";
    if (!plain) continue;

    const annotations = record.annotations && typeof record.annotations === "object"
      ? record.annotations as Record<string, unknown>
      : {};
    const marks: EditorialRichTextMark[] = [];
    if (annotations.bold === true) marks.push({ type: "bold" });
    if (annotations.italic === true) marks.push({ type: "italic" });
    if (annotations.underline === true) marks.push({ type: "underline" });
    const href = richTextHref(record);
    if (href) marks.push({ type: "link", href });

    plain.split("\n").forEach((part, index) => {
      if (index) nodes.push({ type: "hardBreak" });
      if (part) nodes.push({ type: "text", text: part, ...(marks.length ? { marks } : {}) });
    });
  }

  return nodes;
}

function notionRichTextDocument(
  value: unknown,
  type: "paragraph" | "blockquote" | "callout" = "paragraph",
  tone: "info" | "tip" | "warning" = "info",
): EditorialRichTextDocument | null {
  const content = notionRichTextInline(value);
  if (!content.length) return null;
  const block = type === "paragraph"
    ? { type: "paragraph" as const, content }
    : type === "blockquote"
      ? { type: "blockquote" as const, content }
      : { type: "callout" as const, tone, content };
  const version=content.some(node=>node.type==="text"&&node.marks?.some(mark=>mark.type==="underline"))?EDITORIAL_RICH_TEXT_VERSION:EDITORIAL_RICH_TEXT_LEGACY_VERSION;
  return { version, type: "doc", content: [block] };
}

function notionRichTextMarkdown(value: unknown) {
  return richTextRecords(value).map((record) => {
    const text = typeof record.plain_text === "string" ? record.plain_text : "";
    if (!text) return "";
    const annotations = record.annotations && typeof record.annotations === "object"
      ? record.annotations as Record<string, unknown>
      : {};
    const href = richTextHref(record);

    // Article list/table cells use the lightweight Markdown renderer. Prefer a
    // link over other marks when Notion combines marks that renderer cannot nest.
    if (href) return `[${text}](${href})`;
    if (annotations.bold === true) return `**${text}**`;
    if (annotations.italic === true) return `_${text}_`;
    return text;
  }).join("");
}

function propertyRecord(page: NotionPage, name: string) {
  const value = page.properties?.[name];
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function titleProperty(page: NotionPage, name: string) {
  return richTextPlainText(propertyRecord(page, name)?.title);
}

function richTextProperty(page: NotionPage, name: string) {
  return richTextPlainText(propertyRecord(page, name)?.rich_text);
}

function urlProperty(page: NotionPage, name: string) {
  const value = propertyRecord(page, name)?.url;
  return typeof value === "string" ? value.trim() : "";
}

function selectProperty(page: NotionPage, name: string) {
  const select = propertyRecord(page, name)?.select;
  return select && typeof select === "object" && typeof (select as Record<string, unknown>).name === "string"
    ? String((select as Record<string, unknown>).name)
    : "";
}

function checkboxProperty(page: NotionPage, name: string) {
  return propertyRecord(page, name)?.checkbox === true;
}

const ARTICLE_NOTION_METADATA = {
  imageCaption: "Popis fotografie",
  contentUpdatedAt: "Dátum poslednej aktualizácie",
  showUpdated: "Zobraziť aktualizáciu",
} as const;

type ArticleNotionMetadataKey = keyof typeof ARTICLE_NOTION_METADATA;

function notionArticleMetadata(
  page: NotionPage,
  edited?: ReadonlySet<ArticleAuthorityKey> | null,
): Pick<ManagedArticleInput, ArticleNotionMetadataKey> {
  const caption = propertyRecord(page, ARTICLE_NOTION_METADATA.imageCaption);
  const updated = propertyRecord(page, ARTICLE_NOTION_METADATA.contentUpdatedAt);
  const label = propertyRecord(page, ARTICLE_NOTION_METADATA.showUpdated);
  const values: Pick<ManagedArticleInput, ArticleNotionMetadataKey> = {};

  if (
    caption?.type === "rich_text" &&
    caption.has_more !== true &&
    Array.isArray(caption.rich_text) &&
    caption.rich_text.length < 25
  ) {
    const value = notionEditorialPropertyText(caption, "rich_text").trim().slice(0, 600);
    if (value || edited?.has("imageCaption")) values.imageCaption = value || null;
  } else if (edited?.has("imageCaption")) {
    throw new Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
  }

  if (updated?.type === "date" && updated.date === null) {
    if (edited?.has("contentUpdatedAt")) values.contentUpdatedAt = null;
  } else if (updated?.type === "date" && updated.date && typeof updated.date === "object") {
    const { start } = updated.date as { start?: unknown };
    const day = typeof start === "string" ? start.slice(0, 10) : undefined;
    if (isIsoDay(day) && typeof start === "string" && Number.isFinite(Date.parse(start))) {
      values.contentUpdatedAt = day;
    } else if (edited?.has("contentUpdatedAt")) {
      throw new Error("Dátum poslednej aktualizácie v Notione nie je platný.");
    }
  } else if (edited?.has("contentUpdatedAt")) {
    throw new Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
  }

  if (label?.type === "checkbox" && typeof label.checkbox === "boolean") {
    if (label.checkbox || edited?.has("showUpdated")) values.showUpdated = label.checkbox;
  } else if (edited?.has("showUpdated")) {
    throw new Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
  }
  return values;
}



/** The existing Notion article relation is authoritative only when present and fully read. */
function notionArticleBreedPageIds(page: NotionPage, requireValidIds = false): string[] | null {
  const property = propertyRecord(page, "Prepojené plemená");
  if (!property) return null; // older schema or inaccessible property: do not erase Admin relations
  if (property.has_more === true) throw new Error("NOTION_ARTICLE_BREED_RELATION_TRUNCATED");
  if (!Array.isArray(property.relation)) throw new Error("NOTION_ARTICLE_BREED_RELATION_INVALID");
  const ids = property.relation.map((entry) =>
    entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string"
      ? (entry as { id: string }).id.toLowerCase().replace(/-/g, "") : ""
  );
  const valid = ids.filter((id) => /^[a-f0-9]{32}$/.test(id));
  if (requireValidIds && valid.length !== ids.length) {
    throw new Error("NOTION_ARTICLE_BREED_RELATION_INVALID");
  }
  return [...new Set(valid)];
}
function notionArticleBreedFingerprint(page: NotionPage) {
  const ids = notionArticleBreedPageIds(page);
  return ids?.length ? { notionBreedPageIds: [...ids].sort() } : {};
}
async function resolveNotionArticleBreedIds(
  database: D1Database, page: NotionPage, existingIds: readonly number[] = [],
): Promise<number[]> {
  const pageIds = notionArticleBreedPageIds(page, true);
  if (pageIds === null) return [...existingIds];
  const resolved: number[] = [];
  for (const pageId of pageIds) {
    let row = await database.prepare(
      "SELECT breed_id FROM breed_notion_sync WHERE lower(replace(notion_page_id, '-', '')) = ? LIMIT 1",
    ).bind(pageId).first<{ breed_id: number }>();
    if (!row) {
      try {
        row = await database.prepare(
          "SELECT breed_id FROM breed_notion_workcopy_links WHERE lower(replace(work_notion_page_id, '-', '')) = ? LIMIT 1",
        ).bind(pageId).first<{ breed_id: number }>();
      } catch (error) {
        if (!/no such table/i.test(String(error))) throw error;
      }
    }
    if (!row?.breed_id) throw new Error("Notion: prepojené plemeno nemá potvrdené mapovanie na existujúce plemeno v Admine.");
    resolved.push(Number(row.breed_id));
  }
  return [...new Set(resolved)];
}

function safeRemoteImageUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Hlavný obrázok URL nie je platná webová adresa.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Hlavný obrázok musí používať HTTPS adresu.");
  }
  if (url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Hlavný obrázok URL obsahuje nepovolené prihlasovacie údaje alebo port.");
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
  const isIpv6 = hostname.includes(":");
  if (
    !hostname
    || hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || hostname.endsWith(".internal")
    || isIpv4
    || isIpv6
  ) {
    throw new Error("Hlavný obrázok URL musí smerovať na verejnú HTTPS doménu.");
  }

  return url;
}

function detectedRemoteImageType(bytes: Uint8Array) {
  const decoder = new TextDecoder();
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8
    && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)
  ) return "image/png";
  if (
    bytes.length >= 12
    && decoder.decode(bytes.slice(0, 4)) === "RIFF"
    && decoder.decode(bytes.slice(8, 12)) === "WEBP"
  ) return "image/webp";
  if (bytes.length >= 16 && decoder.decode(bytes.slice(4, 8)) === "ftyp") {
    const brands = decoder.decode(bytes.slice(8, Math.min(bytes.length, 40)));
    if (brands.includes("avif") || brands.includes("avis")) return "image/avif";
  }
  return null;
}

async function readRemoteImageBody(response: Response) {
  if (!response.body) throw new Error("Zdroj hlavného obrázka nevrátil dáta.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      total += value.byteLength;
      if (total > MAX_REMOTE_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error("Hlavný obrázok môže mať najviac 20 MB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function remoteImageHeaders(url: URL) {
  const headers = new Headers({ Accept: REMOTE_IMAGE_ACCEPT });
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const isWikimedia = hostname === "wikimedia.org"
    || hostname.endsWith(".wikimedia.org")
    || hostname === "wikipedia.org"
    || hostname.endsWith(".wikipedia.org");

  if (isWikimedia) {
    headers.set("User-Agent", WIKIMEDIA_USER_AGENT);
    headers.set("Api-User-Agent", WIKIMEDIA_USER_AGENT);
  }

  return headers;
}

async function downloadRemoteImage(sourceUrl: string, resolveTarget = safeRemoteImageUrl) {
  let url = resolveTarget(sourceUrl);

  for (let redirectCount = 0; redirectCount <= MAX_REMOTE_IMAGE_REDIRECTS; redirectCount += 1) {
    const response = await fetch(url.toString(), {
      redirect: "manual",
      headers: remoteImageHeaders(url),
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (redirectCount >= MAX_REMOTE_IMAGE_REDIRECTS) {
        throw new Error("Hlavný obrázok má príliš veľa presmerovaní.");
      }
      const location = response.headers.get("location");
      if (!location) throw new Error("Presmerovanie hlavného obrázka nemá cieľovú adresu.");
      url = resolveTarget(new URL(location, url).toString());
      continue;
    }

    if (!response.ok) {
      throw new Error(`Hlavný obrázok sa nepodarilo stiahnuť (HTTP ${response.status}).`);
    }

    const declaredLength = Number(response.headers.get("content-length") || "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error("Hlavný obrázok môže mať najviac 20 MB.");
    }

    const bytes = await readRemoteImageBody(response);
    const contentType = detectedRemoteImageType(bytes);
    const extension = contentType ? REMOTE_IMAGE_EXTENSIONS.get(contentType) : null;
    if (!contentType || !extension) {
      throw new Error("Hlavný obrázok musí byť JPG, PNG, WebP alebo AVIF.");
    }
    return { bytes, contentType, extension };
  }

  throw new Error("Hlavný obrázok sa nepodarilo stiahnuť.");
}

function storedImageUrl(imageKey: string | null | undefined) {
  return imageKey ? `/media/${imageKey}` : null;
}

type PreparedNotionImage = {
  payload: ManagedArticleInput;
  uploadedKey: string | null;
  replacedKeys: string[];
};

async function prepareNotionMainImage(
  bindings: NotionSyncBindings,
  page: NotionPage,
  payload: ManagedArticleInput,
  existing?: ManagedArticle | null,
  ogImageWasCleared = false,
): Promise<PreparedNotionImage> {
  const source = notionArticleMainImageSource(page);
  const sourceUrl = source.url;
  const imageSourceUrl = urlProperty(page, "Zdroj obrázka");
  const altText = richTextProperty(page, "Alt text obrázka");
  // An explicit OG image belongs to the SEO field and must not be silently
  // replaced by the hero-image fallback during a later Notion image import.
  const explicitOgImage = urlProperty(page, SEO.ogImageUrl.name);
  const oldOgImage = existing?.seo?.ogImage ?? storedImageUrl(existing?.ogImageKey);
  const explicitOgKey = explicitOgImage && oldOgImage && (
    (() => { try {
      return new URL(explicitOgImage, SITE_URL).href === new URL(oldOgImage, SITE_URL).href;
    } catch { return explicitOgImage === oldOgImage; } })()
  ) ? existing?.ogImageKey ?? null : null;

  if (!sourceUrl) {
    if (!existing) return { payload, uploadedKey: null, replacedKeys: [] };
    const existingImageUrl = existing.image ?? storedImageUrl(existing.imageKey);
    const existingOgImageUrl = existing.seo?.ogImage ?? storedImageUrl(existing.ogImageKey) ?? existingImageUrl;
    return {
      payload: {
        ...payload,
        imageUrl: existingImageUrl,
        imageKey: existing.imageKey,
        imageAlt: altText || existing.imageAlt || null,
        imageCreditUrl: imageSourceUrl || existing.imageCreditUrl || null,
        ogImageUrl: ogImageWasCleared ? null : (explicitOgImage || existingOgImageUrl),
        ogImageKey: ogImageWasCleared ? null : (explicitOgImage ? explicitOgKey : existing.ogImageKey),
      },
      uploadedKey: null,
      replacedKeys: [],
    };
  }

  const bucket = bindings.BUCKET;
  if (!bucket) {
    throw new Error("Cloudflare R2 úložisko nie je pripojené; hlavný obrázok sa nedá synchronizovať.");
  }

  // Notion file download URLs expire; use the stable uploaded file ID.
  const sourceFingerprint = await sha256(source.identity);

  if (existing?.imageKey) {
    const currentObject = await bucket.head(existing.imageKey);
    if (currentObject?.customMetadata?.notionSourceHash === sourceFingerprint) {
      const existingImageUrl = existing.image ?? storedImageUrl(existing.imageKey);
      const existingOgImageUrl = existing.seo?.ogImage ?? storedImageUrl(existing.ogImageKey) ?? existingImageUrl;
      return {
        payload: {
          ...payload,
          imageUrl: existingImageUrl,
          imageKey: existing.imageKey,
          imageAlt: altText || existing.imageAlt || null,
          imageCreditUrl: imageSourceUrl || existing.imageCreditUrl || null,
          ogImageUrl: ogImageWasCleared ? null : (explicitOgImage || existingOgImageUrl),
          ogImageKey: ogImageWasCleared ? null : (explicitOgImage ? explicitOgKey : existing.ogImageKey ?? existing.imageKey),
        },
        uploadedKey: null,
        replacedKeys: [],
      };
    }
  }

  const remote = await downloadRemoteImage(sourceUrl);
  const key = `articles/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${remote.extension}`;
  const imageUrl = storedImageUrl(key);
  await bucket.put(key, remote.bytes, {
    httpMetadata: {
      contentType: remote.contentType,
      cacheControl: "public, max-age=31536000, immutable",
    },
    customMetadata: {
      source: "notion-sync",
      notionSourceHash: sourceFingerprint,
      notionSourceUrl: sourceUrl.slice(0, 400),
      imageSourceUrl: imageSourceUrl.slice(0, 400),
      altText: altText.slice(0, 250),
    },
  });

  const nextOgImageUrl = ogImageWasCleared ? null : (explicitOgImage || imageUrl);
  const nextOgImageKey = ogImageWasCleared ? null : (explicitOgImage ? explicitOgKey : key);
  const replacedKeys = [...new Set(
    [existing?.imageKey, existing?.ogImageKey]
      .filter((value): value is string => Boolean(value) && value !== key && value !== nextOgImageKey),
  )];

  return {
    payload: {
      ...payload,
      imageUrl,
      imageKey: key,
      imageAlt: altText || null,
      imageCreditUrl: imageSourceUrl || null,
      ogImageUrl: nextOgImageUrl,
      ogImageKey: nextOgImageKey,
    },
    uploadedKey: key,
    replacedKeys,
  };
}

/** V3 signed hero/ALT edits must be independent of other article metadata.
 * Require a complete URL and Files observation before accepting a clear. */
async function prepareV3SignedArticleHero(bindings:NotionSyncBindings,page:NotionPage,payload:ManagedArticleInput,existing:ManagedArticle,fields:ReadonlySet<ArticleAuthorityKey>):Promise<PreparedNotionImage>{
  const hasHero=fields.has("imageUrl"),hasAlt=fields.has("imageAlt");
  const unchanged:PreparedNotionImage={payload:{...payload,imageUrl:existing.image,imageKey:existing.imageKey,imageAlt:existing.imageAlt},uploadedKey:null,replacedKeys:[]};
  if(hasAlt){
    const raw=propertyRecord(page,"Alt text obrázka");
    if(raw?.type!=="rich_text")throw Error("NOTION_ARTICLE_IMAGE_ALT_SCHEMA_MISMATCH");
    const alt=notionEditorialPropertyText(raw,"rich_text").trim();
    if(alt.length>400)throw Error("NOTION_ARTICLE_IMAGE_ALT_LIMIT");
    unchanged.payload.imageAlt=alt||null;
  }
  if(!hasHero)return unchanged;
  const url=propertyRecord(page,"Hlavný obrázok URL"),files=propertyRecord(page,"Titulný obrázok");
  if(url?.type!=="url"||files?.type!=="files"||files.has_more===true||!Array.isArray(files.files)||files.files.length>1)
    throw Error("NOTION_ARTICLE_HERO_INCOMPLETE");
  notionEditorialPropertyText(url,"url");
  const source=notionArticleMainImageSource(page);
  if(!source.url){
    unchanged.payload={...unchanged.payload,imageUrl:null,imageKey:null,thumbnailImageDisplay:null,detailImageDisplay:null};
    return unchanged;
  }
  // Do not re-upload an existing Psipedia asset simply because its URL was echoed.
  if(source.kind==="url"&&existing.image&&new URL(existing.image,SITE_URL).href===new URL(source.url,SITE_URL).href)return unchanged;
  const prepared=await prepareNotionMainImage(bindings,page,unchanged.payload,existing);
  return {payload:{...unchanged.payload,imageUrl:prepared.payload.imageUrl,imageKey:prepared.payload.imageKey,
    ...(prepared.payload.imageKey!==existing.imageKey?{thumbnailImageDisplay:null,detailImageDisplay:null}:{})},
    uploadedKey:prepared.uploadedKey,replacedKeys:[]};
}

async function cleanupImageKeys(bucket: R2Bucket | undefined, keys: Array<string | null | undefined>) {
  if (!bucket) return;
  const unique = [...new Set(keys.filter((value): value is string => Boolean(value)))];
  await Promise.all(unique.filter(key=>!adminMediaIdentity(key)).map((key) => bucket.delete(key).catch(() => undefined)));
}


function blockPayload(block: NotionBlock) {
  const value = block[block.type];
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function blockRichText(block: NotionBlock) {
  return blockPayload(block)?.rich_text;
}

function blockText(block: NotionBlock) {
  return richTextPlainText(blockRichText(block));
}

function notionBlockId(block: NotionBlock, index: number) {
  return `notion-${block.id || index + 1}`.slice(0, 100);
}

function notionExternalBlockUrl(block: NotionBlock) {
  const payload = blockPayload(block);
  if (!payload) return "";
  if (block.type === "embed") return sanitizeEditorialHref(payload.url, false);

  const mediaType = typeof payload.type === "string" ? payload.type : "";
  if (mediaType !== "external") return "";
  const external = payload.external;
  if (!external || typeof external !== "object") return "";
  return sanitizeEditorialHref((external as Record<string, unknown>).url, false);
}

function notionImageBlock(block: NotionBlock, index: number): ArticleBlock | null {
  if (block.type !== "image") return null;
  const url = notionExternalBlockUrl(block);
  if (!url.startsWith("https://")) return null;
  const caption = richTextPlainText(blockPayload(block)?.caption);
  return {
    id: notionBlockId(block, index),
    type: "image",
    url,
    imageKey: null,
    alt: caption || "Ilustračný obrázok k článku",
    ...(caption ? { caption } : {}),
    size: "normal",
  };
}

function notionEmbedBlock(block: NotionBlock, index: number): ArticleBlock | null {
  if (block.type !== "embed" && block.type !== "video") return null;
  const url = notionExternalBlockUrl(block);
  if (!url) return null;
  const caption = richTextPlainText(blockPayload(block)?.caption);
  return {
    id: notionBlockId(block, index),
    type: "embed",
    url,
    ...(caption ? { title: caption, caption } : {}),
  };
}

function notionTableBlock(block: NotionBlock, index: number): ArticleBlock | null {
  if (block.type !== "table") return null;
  const payload = blockPayload(block);
  const rows = (block.children ?? []).flatMap((row) => {
    if (row.type !== "table_row") return [];
    const cells = blockPayload(row)?.cells;
    if (!Array.isArray(cells)) return [];
    return [cells.map((cell) => notionRichTextMarkdown(cell))];
  });
  if (!rows.length) return null;

  const width = Math.max(
    Number(payload?.table_width) || 0,
    ...rows.map((row) => row.length),
  );
  const normalizedRows = rows.map((row) => Array.from({ length: width }, (_, cellIndex) => row[cellIndex] ?? ""));
  const hasColumnHeader = payload?.has_column_header === true;
  const headers = hasColumnHeader
    ? normalizedRows.shift() ?? []
    : Array.from({ length: width }, (_, cellIndex) => `Stĺpec ${cellIndex + 1}`);

  return headers.length ? {
    id: notionBlockId(block, index),
    type: "table",
    headers,
    rows: normalizedRows,
  } : null;
}

type NotionArticlePlacement = {
  category: NonNullable<ManagedArticleInput["category"]>;
  portalSection: NonNullable<ManagedArticleInput["portalSection"]>;
  portalSubpage?: string | null;
  newsCategory?: string | null;
};

type ExistingNotionArticlePlacement = Pick<
  ManagedArticle,
  "category" | "portalSection" | "portalSubpage" | "newsCategory"
> & Partial<Pick<ManagedArticle, "seo" | "ogImageKey" | "imageCredit" | "imageCreditUrl">>;

const LEGACY_UNAMBIGUOUS_CATEGORY_PLACEMENTS: Record<string, NotionArticlePlacement> = {
  "Výživa": {
    category: "Výživa",
    portalSection: "starostlivost",
    portalSubpage: "vyziva",
  },
  "Správanie": {
    category: "Život so psom",
    portalSection: "starostlivost",
    portalSubpage: "spravanie",
  },
  "Plemená": {
    category: "Život so psom",
    portalSection: "clanky",
  },
  "Pomoc psom": {
    category: "Život so psom",
    portalSection: "clanky",
  },
  "Bezpečnosť": {
    category: "Život so psom",
    portalSection: "clanky",
  },
  "Zaujímavosti": {
    category: "Život so psom",
    portalSection: "clanky",
  },
};

function notionNewsCategory(notionCategory: string) {
  if (notionCategory === "Zaujímavosti") return "zaujimavosti";
  if (notionCategory === "Zdravie a starostlivosť" || notionCategory === "Výživa") return "veda-a-zdravie";
  if (notionCategory === "Pomoc psom") return "zachrana-a-hrdinovia";
  if (notionCategory === "Bezpečnosť") return "ochrana-a-pravo";
  return "zo-sveta";
}

function preservedLegacyPlacement(
  notionCategory: string,
  existing?: ExistingNotionArticlePlacement,
): NotionArticlePlacement | null {
  if (!existing || !isCompatibleLegacyArticleSubsection(
    notionCategory,
    existing.portalSection,
    existing.portalSubpage,
  )) {
    return null;
  }
  return {
    category: existing.category,
    portalSection: existing.portalSection,
    portalSubpage: existing.portalSubpage ?? null,
    newsCategory: existing.newsCategory ?? null,
  };
}

function mapNotionPlacement(
  notionCategory: string,
  notionSubsection: string,
  contentType: string,
  existing?: ExistingNotionArticlePlacement,
): NotionArticlePlacement {
  if (notionCategory === "Plemená") {
    if (notionSubsection) throw new Error("Pri kategórii Plemená nechaj v Notione pole Podsekcia prázdne.");
    if (contentType === "Aktuálna novinka" || contentType === "Recenzia") {
      throw new Error("Kategória Plemená nepodporuje typ Novinka ani Recenzia.");
    }
    return { category: "Plemená", portalSection: "clanky", portalSubpage: null, newsCategory: null };
  }
  if (notionSubsection) {
    const canonical = resolveCanonicalArticleSubsection(notionCategory, notionSubsection);
    if (contentType === "Aktuálna novinka" && canonical.portalSection !== "novinky") {
      throw new Error("Aktuálna novinka musí používať sekciu „Novinky zo sveta psov“ a platnú Podsekciu.");
    }
    if (contentType === "Recenzia" && canonical.portalSection !== "recenzie") {
      throw new Error("Recenzia musí používať sekciu „Recenzie a testy“ a platnú Podsekciu.");
    }
    return {
      category: canonical.category,
      portalSection: canonical.portalSection,
      portalSubpage: canonical.portalSection === "novinky" ? null : canonical.portalSubpage,
      newsCategory: canonical.newsCategory,
    };
  }

  if (notionCategory === "Všeobecné články"
    && (contentType === "Aktuálna novinka" || contentType === "Recenzia")) {
    throw new Error("Typ obsahu vyžaduje príslušnú kanonickú sekciu, nie Všeobecné články.");
  }

  if (contentType === "Aktuálna novinka" || notionCategory === "Novinky zo sveta psov") {
    return {
      category: "Život so psom",
      portalSection: "novinky",
      newsCategory: notionNewsCategory(notionCategory),
    };
  }

  if (contentType === "Recenzia" || notionCategory === "Recenzie a testy") {
    const preserved = preservedLegacyPlacement("Recenzie a testy", existing);
    if (preserved) return preserved;
    throw new Error("Doplň v Notione Podsekciu pre sekciu „Recenzie a testy“. Sync nevymyslí náhradnú route.");
  }

  // The Admin's "Všeobecné články" section is the canonical label for
  // existing /clanky articles. Do not force historical /clanky URLs into an
  // unrelated portal section merely to retire legacy Notion category options.
  if (notionCategory === "Všeobecné články") {
    return {
      category: existing?.portalSection === "clanky" && existing.category !== "Plemená"
        ? existing.category : "Život so psom",
      portalSection: "clanky",
      portalSubpage: null,
      newsCategory: null,
    };
  }

  const legacy = LEGACY_UNAMBIGUOUS_CATEGORY_PLACEMENTS[notionCategory];
  if (legacy) return legacy;

  const preserved = preservedLegacyPlacement(notionCategory, existing);
  if (preserved) return preserved;

  if (
    notionCategory === "Zdravie a starostlivosť"
    || notionCategory === "Výcvik a aktivity"
    || notionCategory === "Šteniatka"
  ) {
    throw new Error(`Doplň v Notione Podsekciu pre sekciu „${notionCategory}“. Sync je pri nejednoznačnom umiestnení fail-closed.`);
  }

  throw new Error(`Kategória „${notionCategory}“ nemá bezpečné canonical article mapping.`);
}

function isStartHeading(value: string) {
  const normalized = normalizeText(value).toLocaleLowerCase("sk");
  return normalized === "článok — draft"
    || normalized === "článok - draft"
    || normalized === "obsah článku"
    || normalized === "osnova článku";
}

function isStopHeading(value: string) {
  return normalizeText(value).toLocaleLowerCase("sk") === "seo";
}

function photoAttributionNote(blocks: NotionBlock[]): string {
  const start = blocks.findIndex((block) =>
    block.type === "heading_2" && isPhotoAttributionHeading(blockText(block)));
  if (start < 0) return "";
  const parts: string[] = [];
  for (let index = start + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block.type === "heading_2") break;
    if (block.type === "paragraph") parts.push(blockText(block));
  }
  return parts.join("\n");
}

function isAdminManifestHeading(value: string) {
  const normalized = normalizeText(value).toLocaleLowerCase("sk");
  return normalized === "psipedia bloky"
    || normalized === "redakčné prvky pre psipedia admin";
}

function calloutType(block: NotionBlock): "warning" | "tip" {
  const icon = blockPayload(block)?.icon;
  if (icon && typeof icon === "object" && (icon as Record<string, unknown>).emoji === "⚠️") return "warning";
  return "tip";
}

type NotionManifestDirective = {
  block: ArticleBlock;
  afterSection?: string;
  beforeHeading?: string;
  position?: "start" | "end";
  beforeBlockIndex?:number;
};

function parseAdminManifest(blocks: NotionBlock[]): NotionManifestDirective[] {
  const start = blocks.findIndex((block) => block.type === "heading_2" && isAdminManifestHeading(blockText(block)));
  if (start < 0) return [];

  const selected: NotionBlock[] = [];
  for (let index = start + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block.type === "heading_2" && !isAdminManifestHeading(blockText(block))) break;
    selected.push(block);
  }

  const manifest = selected.find((block) => {
    if (block.type !== "code") return false;
    const language = blockPayload(block)?.language;
    return language === "json" || language === "javascript" || language === "plain text";
  });
  if (!manifest) return [];

  let parsed: unknown;
  try {
    const raw=blockRichText(manifest);
    if(!Array.isArray(raw)||raw.some(node=>!node||typeof node.plain_text!=="string"))throw Error("NOTION_ARTICLE_MANIFEST_INCOMPLETE");
    parsed = JSON.parse(raw.map(node=>node.plain_text).join(""));
  } catch {
    throw new Error("Sekcia „Psipedia bloky“ obsahuje neplatný JSON manifest.");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Sekcia „Psipedia bloky“ musí obsahovať JSON pole blokov.");
  }

  return parsed.slice(0, 100).flatMap((raw, index): NotionManifestDirective[] => {
    if (!raw || typeof raw !== "object") return [];
    const record = raw as Record<string, unknown>;
    const afterSection = typeof record.afterSection === "string" ? normalizeText(record.afterSection) : "";
    const beforeHeading = typeof record.beforeHeading === "string" ? normalizeText(record.beforeHeading) : "";
    const position = record.position === "start" ? "start" : record.position === "end" ? "end" : undefined;
    const beforeBlockIndex=record.beforeBlockIndex;
    if(beforeBlockIndex!==undefined&&(!Number.isSafeInteger(beforeBlockIndex)||Number(beforeBlockIndex)<0||afterSection||beforeHeading||position))throw Error("NOTION_ARTICLE_MANIFEST_POSITION_INVALID");
    const input = { ...record };
    delete input.beforeBlockIndex;
    delete input.afterSection;
    delete input.beforeHeading;
    delete input.position;

    const [block] = normalizeArticleBlocks([{
      ...input,
      id: `notion-manifest-${manifest.id || "blocks"}-${index + 1}`,
    }]);
    if (!block){if(beforeBlockIndex!==undefined)throw Error("NOTION_ARTICLE_MANIFEST_BLOCK_INVALID");return [];}

    return [{
      block,
      ...(beforeBlockIndex!==undefined?{beforeBlockIndex:Number(beforeBlockIndex)}:{}),
      ...(afterSection ? { afterSection } : {}),
      ...(beforeHeading ? { beforeHeading } : {}),
      ...(position ? { position } : {}),
    }];
  });
}

function placeManifestBlocks(articleBlocks: ArticleBlock[], directives: NotionManifestDirective[]) {
  const result = [...articleBlocks];

  const normalizedHeading = (block: ArticleBlock) => (
    block.type === "h2" || block.type === "h3"
      ? normalizeText(block.text).toLocaleLowerCase("sk")
      : ""
  );

  for (const directive of directives) {
    let insertAt = result.length;

    if(directive.beforeBlockIndex!==undefined){
      if(directive.beforeBlockIndex>articleBlocks.length)throw Error("NOTION_ARTICLE_MANIFEST_POSITION_INVALID");
      const anchor=articleBlocks[directive.beforeBlockIndex];
      insertAt=anchor?result.indexOf(anchor):result.length;
      if(insertAt<0)throw Error("NOTION_ARTICLE_MANIFEST_POSITION_INVALID");
    }else if (directive.position === "start") {
      insertAt = 0;
    } else if (directive.beforeHeading) {
      const target = directive.beforeHeading.toLocaleLowerCase("sk");
      const headingIndex = result.findIndex((block) => normalizedHeading(block) === target);
      if (headingIndex >= 0) insertAt = headingIndex;
    } else if (directive.afterSection) {
      const target = directive.afterSection.toLocaleLowerCase("sk");
      const headingIndex = result.findIndex((block) => normalizedHeading(block) === target);
      if (headingIndex >= 0) {
        const heading = result[headingIndex];
        const stopTypes = heading.type === "h2" ? new Set(["h2"]) : new Set(["h2", "h3"]);
        insertAt = headingIndex + 1;
        while (insertAt < result.length && !stopTypes.has(result[insertAt].type)) insertAt += 1;
      }
    }

    result.splice(insertAt, 0, directive.block);
  }

  return result;
}

/** Legacy articles sometimes put a Facebook/Instagram proposal directly
 * after the article without an SEO boundary. These two nested headings
 * distinguish the internal draft from a genuine reader-facing social-media section. */
function isNotionSocialDraftSection(blocks: NotionBlock[], index: number): boolean {
  const headingBlock = blocks[index];
  if (headingBlock?.type !== "heading_2") return false;
  const subsections: string[] = [];
  for (let cursor = index + 1; cursor < blocks.length; cursor += 1) {
    const next = blocks[cursor];
    if (next.type === "heading_2") break;
    if (next.type === "heading_3") subsections.push(blockText(next));
  }
  return isNotionOnlySocialDraftHeading(blockText(headingBlock), subsections);
}

// Only explicit bibliography headings can contribute nested public content.
function isPublicNotionBibliographyToggle(block: NotionBlock) {
  if (
    (block.type !== "heading_2" && block.type !== "heading_3")
    || !block.has_children || blockPayload(block)?.is_toggleable !== true
    || block.archived === true || block.in_trash === true
  ) return false;
  const heading = blockText(block).normalize("NFC").toLocaleLowerCase("sk").replace(/:$/, "").trim();
  return ["zdroje", "odborné zdroje", "zdroje a literatúra", "zdroje a fotografie"].includes(heading);
}

function publicNotionBibliographyChildren(block: NotionBlock) {
  const seen = new Set<string>();
  return (block.children ?? []).filter((child) => {
    // Don't descend into hidden subgroups or project editorial notes as sources.
    if (child.has_children || child.archived === true || child.in_trash === true
      || !["bulleted_list_item", "numbered_list_item", "paragraph"].includes(child.type)) return false;
    const text = blockText(child);
    if (!text || isInternalArticleInstructionText(text) || isPrivateEditorialArticleHeading(text)) return false;
    const records = richTextRecords(blockRichText(child));
    if (!records.some((record) => /^https?:\/\//i.test(richTextHref(record)))) return false;
    const key = notionRichTextMarkdown(records).trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Import free-form article content, with or without a legacy draft marker.
// Never import editorial-only notes, SEO fields or Admin block manifests as prose.
function selectNotionArticleBodyBlocks(blocks: NotionBlock[], hasPhotoCredit = false) {
  const markerIndex = blocks.findIndex((block) =>
    block.type === "heading_2" && isStartHeading(blockText(block))
  );
  const from = markerIndex >= 0 ? markerIndex + 1 : 0;
  let until = blocks.length;
  for (let index = from; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (block.type !== "heading_2" && block.type !== "heading_3") continue;
    const heading = blockText(block);
    if (
      isStopHeading(heading)
      || isAdminManifestHeading(heading)
      || isPrivateEditorialArticleHeading(heading)
      || isNotionSocialDraftSection(blocks, index)
      || (hasPhotoCredit && isPhotoAttributionHeading(heading))
      || normalizeText(heading).toLocaleLowerCase("sk") === "pred publikovaním"
    ) {
      until = index;
      break;
    }
  }
  const selected = blocks.slice(from, until).filter((block) =>
    !isInternalArticleInstructionText(blockText(block)));
  return selected;
}

function convertBodyBlocks(blocks: NotionBlock[], hasPhotoCredit = false) {
  const selected = selectNotionArticleBodyBlocks(blocks, hasPhotoCredit).flatMap((block) =>
    isPublicNotionBibliographyToggle(block) ? [block, ...publicNotionBibliographyChildren(block)] : [block]
  );

  let intro = "";
  let introRichText: EditorialRichTextDocument | null = null;
  const boundaries=selected.flatMap((block,index)=>block.type==="heading_3"&&blockText(block)==="Psipedia – koniec úvodu"?[index]:[]);
  const introBoundary=boundaries[0]??-1;
  const validIntroBoundary = boundaries.length === 1 && introBoundary >= 0
    && selected.slice(0,introBoundary).every(block=>block.type==="paragraph"&&!block.has_children);
  if(validIntroBoundary && introBoundary>0){
    const paragraphs=selected.slice(0,introBoundary);
    const content=paragraphs.flatMap(block=>notionRichTextDocument(blockRichText(block),"paragraph")?.content??[]);
    const version=content.some(node=>node.type==="paragraph"&&node.content.some(item=>item.type==="text"&&item.marks?.some(mark=>mark.type==="underline")))?EDITORIAL_RICH_TEXT_VERSION:EDITORIAL_RICH_TEXT_LEGACY_VERSION;
    introRichText={version,type:"doc",content};
    intro=paragraphs.map(block=>blockText(block)).filter(Boolean).join("\n\n");
  }
  const articleBlocks: ArticleBlock[] = [];
  let listBuffer: { type: "bullet-list" | "numbered-list"; items: string[]; id: string } | null = null;

  const flushList = () => {
    if (!listBuffer) return;
    if (listBuffer.items.length) articleBlocks.push(listBuffer);
    listBuffer = null;
  };

  selected.forEach((block, index) => {
    if(validIntroBoundary && index<=introBoundary)return;
    if(boundaries.includes(index))return;
    const text = blockText(block);
    if (!text && block.type !== "divider" && block.type !== "image" && block.type !== "video" && block.type !== "embed" && block.type !== "table") return;

    // Checklist text is public content; the editor's checked state is not.
    if (block.type === "bulleted_list_item" || block.type === "numbered_list_item" || block.type === "to_do") {
      const type = block.type === "numbered_list_item" ? "numbered-list" : "bullet-list";
      if (!listBuffer || listBuffer.type !== type) {
        flushList();
        listBuffer = { id: notionBlockId(block, index), type, items: [] };
      }
      const item = notionRichTextMarkdown(blockRichText(block));
      if (item) listBuffer.items.push(item);
      return;
    }

    flushList();

    if (block.type === "paragraph") {
      const richText = notionRichTextDocument(blockRichText(block), "paragraph");
      if (!validIntroBoundary && !intro && articleBlocks.length === 0 && text) {
        intro = text;
        introRichText = richText;
        return;
      }
      if (text) articleBlocks.push({
        id: notionBlockId(block, index),
        type: "text",
        content: text,
        ...(richText ? { richText } : {}),
      });
      return;
    }
    if (block.type === "heading_1" || block.type === "heading_2") {
      articleBlocks.push({ id: notionBlockId(block, index), type: "h2", text });
      return;
    }
    if (block.type === "heading_3") {
      articleBlocks.push({ id: notionBlockId(block, index), type: "h3", text });
      return;
    }
    if (block.type === "quote") {
      const richText = notionRichTextDocument(blockRichText(block), "blockquote");
      articleBlocks.push({
        id: notionBlockId(block, index),
        type: "quote",
        content: text,
        ...(richText ? { richText } : {}),
      });
      return;
    }
    if (block.type === "callout") {
      const type = calloutType(block);
      const richText = notionRichTextDocument(blockRichText(block), "callout", type === "warning" ? "warning" : "tip");
      articleBlocks.push({
        id: notionBlockId(block, index),
        type,
        content: text,
        ...(richText ? { richText } : {}),
      });
      return;
    }

    const image = notionImageBlock(block, index);
    if (image) {
      articleBlocks.push(image);
      return;
    }
    const embed = notionEmbedBlock(block, index);
    if (embed) {
      articleBlocks.push(embed);
      return;
    }
    const table = notionTableBlock(block, index);
    if (table) articleBlocks.push(table);
  });
  flushList();

  const manifest = parseAdminManifest(blocks);
  return {
    intro,
    introRichText,
    blocks: placeManifestBlocks(articleBlocks, manifest),
  };
}

function estimateReadingMinutes(intro: string, blocks: ArticleBlock[]) {
  const body = blocks.flatMap((block) => {
    if (block.type === "text" || block.type === "tip" || block.type === "warning" || block.type === "quote") return [block.content];
    if (block.type === "h2" || block.type === "h3") return [block.text];
    if (block.type === "bullet-list" || block.type === "numbered-list") return block.items;
    return [];
  }).join(" ");
  const words = normalizeText(`${intro} ${body}`).split(" ").filter(Boolean).length;
  return Math.max(1, Math.min(60, Math.round(words / 220) || 1));
}

export function notionPageToManagedArticleInput(
  page: NotionPage,
  blocks: NotionBlock[],
  existing?: ExistingNotionArticlePlacement,
  confirmedPrevious?: ArticleSeoRemoteValues | null,
  explicitlyEditedSeo?: ReadonlySet<ArticleNotionSeoKey>,
  explicitlyEditedPhotoCredit = false,
): ManagedArticleInput {
  const title = titleProperty(page, "Názov");
  const slug = richTextProperty(page, "Slug");
  const notionCategory = selectProperty(page, "Kategória");
  const notionSubsection = selectProperty(page, "Podsekcia");
  const contentType = selectProperty(page, "Typ obsahu");
  const seoFields = articleSeoFromNotion(page, existing, confirmedPrevious, explicitlyEditedSeo);
  const metaDescription = seoFields.metaDescription;
  const socialCaption = propertyRecord(page, "Popis na sociálne siete")
    ? richTextProperty(page, "Popis na sociálne siete")
    : (existing && "socialCaption" in existing ? (existing as { socialCaption?: string }).socialCaption ?? "" : "");
  const imageCreditUrl = urlProperty(page, "Zdroj obrázka") || existing?.imageCreditUrl || "";
  const notionImageCredit = richTextProperty(page, "Kredit fotografie");
  // An explicit Notion field edit, including clearing it, is authoritative.
  // For unrelated updates, keep existing attribution or infer it from legacy
  // editorial notes rather than accidentally erasing the required license.
  const imageCredit = explicitlyEditedPhotoCredit
    ? notionImageCredit
    : notionImageCredit || existing?.imageCredit
      || photoCreditFromNotionAttribution(photoAttributionNote(blocks));
  const { intro, introRichText, blocks: articleBlocks } = convertBodyBlocks(
    blocks, hasCompletePublicPhotoCredit(imageCredit, imageCreditUrl),
  );

  if (!title) throw new Error("Doplň v Notione názov článku.");
  if (!slug) throw new Error("Doplň v Notione slug článku.");
  if (!notionCategory) throw new Error("Doplň v Notione kategóriu článku.");

  const excerpt = metaDescription.length >= 20 ? metaDescription : intro;
  const placement = mapNotionPlacement(notionCategory, notionSubsection, contentType, existing);
  return {
    title,
    slug,
    excerpt,
    category: placement.category,
    portalSection: placement.portalSection,
    portalSubpage: placement.portalSubpage ?? null,
    newsCategory: placement.newsCategory ?? null,
    status: "draft",
    accent: "forest",
    author: "Redakcia Psipedia",
    intro,
    introRichText,
    takeaway: "",
    sections: [],
    blocks: articleBlocks,
    sources: [],
    imageCredit: explicitlyEditedPhotoCredit ? (imageCredit || null) : (imageCredit || undefined),
    imageCreditUrl: imageCreditUrl || undefined,
    readingMinutes: estimateReadingMinutes(intro, articleBlocks),
    publishedAt: null,
    showUpdated: false,
    ...notionArticleMetadata(page),
    ...seoFields,
    socialCaption,
    relatedBreedIds: [],
  };
}

function validateSyncGate(page: NotionPage, existingPublished = false) {
  // Canonical publication authorizes editorial edits regardless of whether
  // the Notion row still says "Na kontrolu". New publication still needs Ready.
  if (existingPublished || selectProperty(page, "Stav") === "Publikované") return;
  if (selectProperty(page, "Stav") !== "Ready" && selectProperty(page, "Stav") !== "Draft") {
    throw new Error("Článok nie je v stave Ready alebo Draft na automatický prenos do adminu.");
  }
  if (!checkboxProperty(page, "Odoslať na Psipedia")) {
    throw new Error("Automatický prenos článku nie je povolený (Odoslať na Psipedia).");
  }
}

async function notionRequest<T>(
  bindings: NotionSyncBindings,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  // Use the same SDK transport, Retry-After and bounded 429/5xx retries
  // already used by other Notion sync adapters. Never retry an entire
  // content-writeback transaction by itself.
  return notionSharedRequest<T>(bindings, path, init);
}

async function listReadyNotionPages(bindings: NotionSyncBindings) {
  const dataSourceId = bindings.NOTION_ARTICLES_DATA_SOURCE_ID?.trim();
  if (!dataSourceId) throw new Error("NOTION_ARTICLES_DATA_SOURCE_ID nie je nakonfigurovaný.");

  // Revisit only known Ready errors without broadening draft discovery.
  // The importer verifies stored publication and identity before editing.
  const legacy = await notionRequest<NotionQueryResponse>(
    bindings,
    `/data_sources/${encodeURIComponent(dataSourceId)}/query`,
    {
      method: "POST",
      body: JSON.stringify({
        filter: { and: [
          { property: "Stav", select: { equals: "Ready" } },
          { property: "Odoslať na Psipedia", checkbox: { equals: false } },
          { property: "Psipedia ID", rich_text: { is_not_empty: true } },
          { or: [
            { property: "Sync chyba", rich_text: { contains: "Prepojený článok už nie je Draft" } },
            { property: "Sync chyba", rich_text: { equals: "ARTICLE_STATUS_REVIEW_REQUIRED" } },
          ] },
        ] },
        sorts: [{ timestamp: "last_edited_time", direction: "ascending" }],
        page_size: MAX_LEGACY_READY_RECEIPTS_PER_SWEEP,
      }),
    },
  );
  const results: NotionPage[] = [...(legacy.results ?? [])];
  let cursor: string | null = null;
  do {
    const response = await notionRequest<NotionQueryResponse>(
      bindings,
      `/data_sources/${encodeURIComponent(dataSourceId)}/query`,
      {
        method: "POST",
        body: JSON.stringify({
          // An explicit editorial opt-in avoids retrying historical errors and
          // prevents importing Ready articles that were not approved for sending.
          filter: {
            or: [
              { and: [
                { property: "Stav", select: { equals: "Ready" } },
                { property: "Odoslať na Psipedia", checkbox: { equals: true } },
              ] },
              { and: [
                { property: "Stav", select: { equals: "Draft" } },
                { property: "Odoslať na Psipedia", checkbox: { equals: true } },
              ] },
              { property: "Stav", select: { equals: "Publikované" } },
              { property: "Stav", select: { equals: "Na kontrolu" } },
            ],
          },
          sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
          page_size: Math.min(100, MAX_SYNC_ITEMS - results.length),
          ...(cursor ? { start_cursor: cursor } : {}),
        }),
      },
    );
    results.push(...(response.results ?? []));
    cursor = response.has_more && response.next_cursor ? response.next_cursor : null;
  } while (cursor && results.length < MAX_SYNC_ITEMS);
  return results.slice(0, MAX_SYNC_ITEMS);
}

async function getBlockChildren(bindings: NotionSyncBindings, blockId: string, requireExplicitCompleteness = false) {
  const results: NotionBlock[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ page_size: "100" });
    if (cursor) query.set("start_cursor", cursor);
    const response = await notionRequest<NotionBlocksResponse>(
      bindings,
      `/blocks/${encodeURIComponent(blockId)}/children?${query.toString()}`,
    );
    if(!Array.isArray(response.results)||response.has_more&&!response.next_cursor)throw Error("NOTION_ARTICLE_BLOCK_READ_INCOMPLETE");
    if (requireExplicitCompleteness && (typeof response.has_more !== "boolean" ||
        (response.has_more ? typeof response.next_cursor !== "string" || response.next_cursor === cursor : response.next_cursor != null)))
      throw Error("NOTION_ARTICLE_BLOCK_READ_INCOMPLETE");
    results.push(...response.results);
    cursor = response.has_more && response.next_cursor ? response.next_cursor : null;
  } while (cursor && results.length < 500);
  if(cursor||results.length>500)throw Error("NOTION_ARTICLE_BLOCK_READ_INCOMPLETE");
  return results;
}

async function getPageBlocks(bindings: NotionSyncBindings, pageId: string, requireExplicitCompleteness = false) {
  const results = await getBlockChildren(bindings, pageId, requireExplicitCompleteness);
  const publicSourceToggles = new Set(selectNotionArticleBodyBlocks(results).filter(isPublicNotionBibliographyToggle));
  return Promise.all(results.map(async (block) => {
    if (publicSourceToggles.has(block)) {
      return { ...block, children: await getBlockChildren(bindings, block.id, true) };
    }
    return block.type === "table" && block.has_children
      ? { ...block, children: await getBlockChildren(bindings, block.id, requireExplicitCompleteness) }
      : block;
  }));
}

function notionTextValue(value: string) {
  return { rich_text: value ? [{ type: "text", text: { content: value.slice(0, 1900) } }] : [] };
}

async function updateNotionSyncState(
  bindings: NotionSyncBindings,
  pageId: string,
  values: {
    state: "Synchronizované" | "Chyba";
    articleId?: number;
    error?: string;
    syncedAt?: string;
  },
) {
  const properties: Record<string, unknown> = {
    "Sync stav": { select: { name: values.state } },
    "Sync chyba": notionTextValue(values.error ?? ""),
  };
  if (values.articleId) properties["Psipedia ID"] = notionTextValue(String(values.articleId));
  if (values.syncedAt) properties["Posledný sync"] = { date: { start: values.syncedAt } };

  await notionRequest(
    bindings,
    `/pages/${encodeURIComponent(pageId)}`,
    { method: "PATCH", body: JSON.stringify({ properties }) },
  );
}



/**
 * This mirrors only an explicit change INTO/OUT OF the breed editorial
 * category. It never writes the article body, SEO or publication state.
 * The Notion preimage must match the acknowledged D1 sync receipt.
 */
function notionArticlePageWithPlacement(
  page: NotionPage, placement: NotionArticleBreedPlacement,
): NotionPage {
  const category = propertyRecord(page, "Kategória");
  const subsection = propertyRecord(page, "Podsekcia");
  if (!category || !subsection ||
      (category.type && category.type !== "select") ||
      (subsection.type && subsection.type !== "select")) {
    throw new Error("NOTION_ARTICLE_CATEGORY_PROPERTY_MISSING");
  }
  return { ...page, properties: {
    ...page.properties,
    "Kategória": { ...category, select: { name: placement.category } },
    "Podsekcia": { ...subsection, select: placement.subsection ? { name: placement.subsection } : null },
    ...(propertyRecord(page, "Sekcia portálu") ? {
      "Sekcia portálu": { ...propertyRecord(page, "Sekcia portálu"),
        select: { name: placement.portalSection } },
    } : {}),
  } };
}

function notionArticlePageMatchesPlacement(
  page: NotionPage, placement: NotionArticleBreedPlacement, allowBlankSection = true,
) {
  const sectionValue = selectProperty(page, "Sekcia portálu");
  return selectProperty(page, "Kategória") === placement.category
    && selectProperty(page, "Podsekcia") === (placement.subsection ?? "")
    // Sekcia portálu is legacy advisory metadata. The canonical preimage
    // is Kategória + Podsekcia, even if older rows kept a stale section.
    && (allowBlankSection || !propertyRecord(page, "Sekcia portálu") ||
      sectionValue === placement.portalSection);
}


function normalizedNotionPageId(value: string): string {
  return value.toLowerCase().replace(/-/g, "");
}
function notionRelationIdsEqual(left: readonly string[], right: readonly string[]) {
  return [...left].sort().join(",") === [...right].sort().join(",");
}
function notionArticlePageWithBreedRelation(page: NotionPage, ids: readonly string[]): NotionPage {
  const property = propertyRecord(page, "Prepojené plemená");
  if (!property || property.has_more === true || (property.type && property.type !== "relation")) {
    throw new Error("NOTION_ARTICLE_BREED_RELATION_PROPERTY_INVALID");
  }
  return { ...page, properties: {
    ...page.properties,
    "Prepojené plemená": { ...property, relation: ids.map((id) => ({ id })) },
  } };
}
/** The Notion article relation targets the ACTIVE breed work-copy data source, not the retired breed database. */
async function articleBreedWorkcopyPageIds(
  database: D1Database, bindings: NotionSyncBindings, breedIds: readonly number[],
): Promise<string[]> {
  const sourceId = bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID;
  if (!sourceId && breedIds.length) throw new Error("NOTION_ARTICLE_BREED_WORKCOPY_SOURCE_MISSING");
  const result: string[] = [];
  for (const id of [...new Set(breedIds)]) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("NOTION_ARTICLE_BREED_ID_INVALID");
    const row = await database.prepare(
      "SELECT work_notion_page_id FROM breed_notion_workcopy_links " +
      "WHERE breed_id = ? AND status = 'ACTIVE' " +
      "AND lower(replace(work_data_source_id, '-', '')) = lower(replace(?, '-', '')) LIMIT 1",
    ).bind(id, sourceId).first<{ work_notion_page_id: string }>();
    const normalized = normalizedNotionPageId(row?.work_notion_page_id ?? "");
    if (!/^[a-f0-9]{32}$/.test(normalized)) {
      throw new Error("NOTION_ARTICLE_BREED_WORKCOPY_ID_UNVERIFIED");
    }
    result.push(normalized.slice(0, 8) + "-" + normalized.slice(8, 12) + "-" +
      normalized.slice(12, 16) + "-" + normalized.slice(16, 20) + "-" + normalized.slice(20));
  }
  return result;
}

/** Prove that an unacknowledged Admin revision already exists remotely.
 * No mutation or timestamp alone can establish equality; require complete
 * body, manifest, mapped properties, SEO and placement. The caller still
 * checks the canonical revision and journal before advancing the receipt. */
async function assertRestoredArticleProjection(db:D1Database,bindings:NotionSyncBindings,article:ManagedArticle,page:NotionPage,blocks:NotionBlock[],previousSeo:ArticleSeoRemoteValues|null,mirroredPromoIds?:readonly string[]){
  if(page.archived||page.in_trash||!stagedArticlePageOwned(bindings,page)||
     richTextProperty(page,"Psipedia ID")!==String(article.id)||richTextProperty(page,"Slug")!==article.slug||
     !articleEditorialPageApproved(bindings,article.status,page))throw Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  const placement=notionArticleBreedPlacement(article);
  if(!placement||!notionArticlePageMatchesPlacement(page,placement))throw Error("NOTION_ARTICLE_CATEGORY_IDENTITY_CONFLICT");
  const expectedRelations=(await articleBreedWorkcopyPageIds(db,bindings,article.relatedBreedIds??[])).map(normalizedNotionPageId).sort();
  const actualRelations=notionArticleBreedPageIds(page,true);
  if(actualRelations===null||JSON.stringify(actualRelations.sort())!==JSON.stringify(expectedRelations))throw Error("NOTION_ARTICLE_BREED_RELATION_INVALID");
  const names=notionTopicNames(page);
  if(names===undefined||JSON.stringify(names)!==JSON.stringify(articleTopicNames(article)))throw Error("NOTION_ARTICLE_TOPIC_CONFLICT");
  let image=article.image??null;
  let verifiedHero=false;
  const hero=notionArticleMainImageSource(page);
  if(article.imageKey&&hero.url&&bindings.BUCKET){
    const object=await bindings.BUCKET.head(article.imageKey);
    if(object?.customMetadata?.notionSourceHash===await sha256(hero.identity)){verifiedHero=true;image=hero.kind==="file"?null:hero.url;}
  }
  if(hero.kind==="file"&&!verifiedHero)throw Error("NOTION_ARTICLE_IMAGE_UNVERIFIED");
  const seo=article.seo;
  const absolute=(v:string|null|undefined)=>v?.startsWith("/")?SITE_URL+v:v??"";
  const values:Record<ArticleNotionSeoKey,string|boolean>={seoTitle:seo?.title??"",metaDescription:seo?.description??"",focusKeyword:seo?.focusKeyword??"",canonicalUrl:seo?.canonicalUrl??"",noindex:seo?.noindex??false,ogTitle:seo?.ogTitle??"",ogDescription:seo?.ogDescription??"",ogImageUrl:absolute(seo?.ogImage)};
  for(const [key,def] of Object.entries(SEO)){
    const raw=propertyRecord(page,def.name);
    if(!raw||raw.type!==def.type||raw.has_more===true)throw Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
    const actual=def.type==="checkbox"?raw.checkbox:notionEditorialPropertyText(raw,def.type);
    if(actual!==values[key as ArticleNotionSeoKey])throw Error("NOTION_ARTICLE_SEO_CONFLICT");
  }
  const projection=stagedNativeArticleProjection({...article,blocks:article.blocks??[],image,topicNames:articleTopicNames(article),seoTitle:seo?.title??"",metaDescription:seo?.description??"",focusKeyword:seo?.focusKeyword??""});
  const selected=selectNotionArticleBodyBlocks(blocks,hasCompletePublicPhotoCredit(article.imageCredit,article.imageCreditUrl));
  const plan=buildNotionEditorialPlan({article:projection,remoteBlocks:selected,pageProperties:page.properties??{},siteUrl:SITE_URL,perex:article.excerpt,seoFields:[],allowNonDraft:true,
    scope:{body:true,properties:["Názov","Perex","Popis na sociálne siete","Hlavný obrázok URL","Alt text obrázka","Kredit fotografie","Zdroj obrázka","Témy článku"]}});
  const incoming=notionPageToManagedArticleInput(page,blocks,article,previousSeo);
  if(plan.blocks.length||Object.keys(plan.properties).length||
     JSON.stringify(manifestLayout(incoming.blocks??[]))!==JSON.stringify(manifestLayout(article.blocks??[],new Set(mirroredPromoIds??[]))))throw Error("NOTION_ARTICLE_PROJECTION_DIFFERS");
}

async function notionArticlePageContentHash(
  page: NotionPage, blocks: NotionBlock[],
  existing: ExistingNotionArticlePlacement,
  previousSeo: ArticleSeoRemoteValues | null,
): Promise<string> {
  const payload = notionPageToManagedArticleInput(page, blocks, existing, previousSeo);
  const image = notionArticleMainImageSource(page);
  return sha256(JSON.stringify({
    payload: { ...payload, relatedBreedIds: [] },
    ...notionArticleBreedFingerprint(page),
    notionImageSourceUrl: urlProperty(page, "Hlavný obrázok URL"),
    ...(image.fileIdentity ? { notionImageFileIdentity: image.fileIdentity } : {}),
    notionImageAlt: richTextProperty(page, "Alt text obrázka"),
    notionImageCreditUrl: urlProperty(page, "Zdroj obrázka"),
  }));
}

export async function writeBackArticleBreedCategoryToNotion(args: {
  database: D1Database;
  bindings: NotionSyncBindings;
  before: ManagedArticle;
  article: ManagedArticle;
}): Promise<{ linked: boolean; updated: boolean; reason?: string }> {
  const { database, bindings, before, article } = args;
  if (!isBreedArticleNotionChange(before, article)) {
    return { linked: false, updated: false, reason: "unchanged" };
  }
  if ((bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false" || !flagEnabled(bindings.NOTION_ARTICLE_SYNC_ENABLED) ||
      !flagEnabled(bindings.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED)) {
    return { linked: false, updated: false, reason: "disabled" };
  }
  if (before.id !== article.id || before.slug !== article.slug) {
    throw new Error("NOTION_ARTICLE_CATEGORY_IDENTITY_CONFLICT");
  }
  const staged=articleEditorTransportEnabled(bindings);
  if (article.status !== "draft" && article.status !== "published" && !articleEditorialWritebackEligible(bindings,article.status)) {
    throw new Error("NOTION_ARTICLE_CATEGORY_STATUS_REVIEW_REQUIRED");
  }
  const originalPlacement = notionArticleBreedPlacement(before);
  const desiredPlacement = notionArticleBreedPlacement(article);
  if (!originalPlacement || !desiredPlacement) {
    throw new Error("NOTION_ARTICLE_CATEGORY_DESTINATION_UNSUPPORTED");
  }
  const mapping = await database.prepare(
    "SELECT notion_page_id, article_id, content_hash, last_synced_at FROM article_notion_sync WHERE article_id = ? LIMIT 1",
  ).bind(article.id).first<{ notion_page_id: string; article_id: number; content_hash: string;last_synced_at:string }>();
  if (!mapping) return { linked: false, updated: false, reason: "not-linked" };
  if(mapping.notion_page_id.startsWith("first-copy:"))throw Error("NOTION_ARTICLE_FIRST_COPY_PENDING");
  const receipt = decodeArticleSeoReceipt(mapping.content_hash);
  const readPage = () => notionRequest<NotionPage>(
    bindings, "/pages/" + encodeURIComponent(mapping.notion_page_id),
  );
  const checkIdentity = (page: NotionPage) => {
    if (page.id !== mapping.notion_page_id || page.archived || page.in_trash ||
        richTextProperty(page, "Psipedia ID") !== String(article.id) ||
        richTextProperty(page, "Slug") !== article.slug ||
        (page.parent?.data_source_id &&
          page.parent.data_source_id !== bindings.NOTION_ARTICLES_DATA_SOURCE_ID)) {
      throw new Error("NOTION_ARTICLE_CATEGORY_IDENTITY_CONFLICT");
    }
    if(staged&&(!stagedArticlePageOwned(bindings,page)||!articleEditorialPageApproved(bindings,article.status,page)))throw Error("NOTION_ARTICLE_CATEGORY_NOT_APPROVED");
    const state = selectProperty(page, "Stav");
    if (!articleEditorWritebackEnabled(bindings) && (article.status === "draft"
      ? state !== "Ready" || !checkboxProperty(page, "Odoslať na Psipedia")
      : state !== "Publikované" && !(state === "Ready" &&
        checkboxProperty(page, "Odoslať na Psipedia")))) {
      throw new Error("NOTION_ARTICLE_CATEGORY_NOT_APPROVED");
    }
  };
  const assertRevision = async () => {
    const current = await database.prepare(
      "SELECT slug, category, portal_section, status, updated_at FROM managed_articles WHERE id = ? LIMIT 1",
    ).bind(article.id).first<{
      slug: string; category: string; portal_section: string; status: string; updated_at: string;
    }>();
    if (!current || current.slug !== article.slug ||
        current.category !== article.category || current.portal_section !== article.portalSection ||
        current.status !== article.status || current.updated_at !== article.updatedAt) {
      throw new Error("ADMIN_ARTICLE_REVISION_CONFLICT");
    }
  };
  await assertRevision();
  const outbox = await database.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'article_notion_editorial_outbox'",
  ).first<{ name: string }>();
  if (outbox) {
    const pending = await database.prepare(
      "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
    ).bind(mapping.notion_page_id).first<{ article_id: number }>();
    if (pending) throw new Error("NOTION_EDITORIAL_WRITEBACK_PENDING");
  }
  const page = await readPage();
  checkIdentity(page);
  const wasOld = notionArticlePageMatchesPlacement(page, originalPlacement);
  const alreadyNew = notionArticlePageMatchesPlacement(page, desiredPlacement, false);
  const alreadyNewCore = notionArticlePageMatchesPlacement(page, desiredPlacement);
  if (!wasOld && !alreadyNewCore) {
    throw new Error("NOTION_ARTICLE_CATEGORY_REMOTE_CONFLICT");
  }
  const relationChanged = isBreedArticleNotionChange(before, article) &&
    [...new Set(before.relatedBreedIds)].sort((a, b) => a - b).join(",") !==
    [...new Set(article.relatedBreedIds)].sort((a, b) => a - b).join(",");
  const originalRelationIds = relationChanged
    ? await articleBreedWorkcopyPageIds(database, bindings, before.relatedBreedIds) : [];
  const desiredRelationIds = relationChanged
    ? await articleBreedWorkcopyPageIds(database, bindings, article.relatedBreedIds) : [];
  const remoteRelationIds = relationChanged ? notionArticleBreedPageIds(page) : [];
  if (relationChanged && remoteRelationIds === null) {
    throw new Error("NOTION_ARTICLE_BREED_RELATION_PROPERTY_INVALID");
  }
  const oldRelationMatches = !relationChanged || notionRelationIdsEqual(
    remoteRelationIds ?? [], originalRelationIds.map(normalizedNotionPageId),
  );
  const newRelationMatches = !relationChanged || notionRelationIdsEqual(
    remoteRelationIds ?? [], desiredRelationIds.map(normalizedNotionPageId),
  );
  if (!oldRelationMatches && !newRelationMatches) {
    throw new Error("NOTION_ARTICLE_BREED_RELATION_REMOTE_CONFLICT");
  }
  const blocks = await getPageBlocks(bindings, page.id);
  // Also supports safe retry if Notion was patched but the CAS receipt was not.
  const oldPlacementImage = notionArticlePageWithPlacement(page, originalPlacement);
  const oldImage = relationChanged
    ? notionArticlePageWithBreedRelation(oldPlacementImage, originalRelationIds)
    : oldPlacementImage;
  if (await notionArticlePageContentHash(oldImage, blocks, before, receipt.seo)
      !== receipt.hash) {
    throw new Error("NOTION_ARTICLE_CATEGORY_REMOTE_CONFLICT");
  }
  await assertRevision();
  if (!alreadyNew || !newRelationMatches) {
    await updateNotionSyncState(bindings, page.id, {
      state: "Chyba", error: "ARTICLE_CATEGORY_WRITEBACK_PENDING",
    });
    await notionRequest(bindings, "/pages/" + encodeURIComponent(page.id), {
      method: "PATCH",
      body: JSON.stringify({
        properties: {
          "Kategória": { select: { name: desiredPlacement.category } },
          "Podsekcia": { select: desiredPlacement.subsection
            ? { name: desiredPlacement.subsection } : null },
          ...(propertyRecord(page, "Sekcia portálu") ? {
            "Sekcia portálu": { select: { name: desiredPlacement.portalSection } },
          } : {}),
          ...(relationChanged ? {
            "Prepojené plemená": { relation: desiredRelationIds.map((id) => ({ id })) },
          } : {}),
        },
      }),
    });
  }
  const verified = await readPage();
  checkIdentity(verified);
  if (!notionArticlePageMatchesPlacement(verified, desiredPlacement, false)) {
    throw new Error("NOTION_ARTICLE_CATEGORY_ECHO_MISMATCH");
  }
  if (relationChanged && !notionRelationIdsEqual(
    notionArticleBreedPageIds(verified) ?? [], desiredRelationIds.map(normalizedNotionPageId),
  )) throw new Error("NOTION_ARTICLE_BREED_RELATION_ECHO_MISMATCH");
  const latestBlocks = await getPageBlocks(bindings, verified.id);
  const verifiedOriginalPlacement = notionArticlePageWithPlacement(verified, originalPlacement);
  const verifiedOriginal = relationChanged
    ? notionArticlePageWithBreedRelation(verifiedOriginalPlacement, originalRelationIds)
    : verifiedOriginalPlacement;
  if (await notionArticlePageContentHash(verifiedOriginal, latestBlocks, before, receipt.seo)
      !== receipt.hash) {
    throw new Error("NOTION_ARTICLE_CATEGORY_REMOTE_CONFLICT");
  }
  const finalHash = await notionArticlePageContentHash(verified, latestBlocks, article, receipt.seo);
  await assertRevision();
  const now = new Date().toISOString();
  const receiptWrite = await database.prepare(
    "UPDATE article_notion_sync SET content_hash = ?, notion_last_edited_time = ?, " +
    "last_synced_at = ?, updated_at = ? WHERE notion_page_id = ? AND article_id = ? " +
    "AND content_hash = ?",
  ).bind(encodeArticleSeoReceipt(finalHash, verified,receipt.promoIds,receipt.topicNames,receipt.agreedEditorial), verified.last_edited_time ?? null,
    staged?mapping.last_synced_at:now, now, verified.id, article.id, mapping.content_hash).run();
  if (receiptWrite.meta?.changes !== 1) {
    throw new Error("NOTION_ARTICLE_CATEGORY_MAPPING_CONFLICT");
  }
  if(!staged)await updateNotionSyncState(bindings, verified.id, {
    state: "Synchronizované", articleId: article.id, syncedAt: now,
  });
  return { linked: true, updated: !alreadyNew || !newRelationMatches };
}

type PublicationOperation =
  | "read_mapping" | "read_notion_page" | "verify_identity" | "read_editorial_outbox"
  | "check_publication_approval" | "recheck_d1_revision" | "patch_publication"
  | "verify_publication_echo" | "record_publication_receipt";

type PublicationCategory = "identity_conflict" | "publication_conflict" | "editorial_pending"
  | "revision_conflict" | "echo_mismatch" | "notion_api" | "notion_transport" | "d1";

class ArticlePublicationFailure extends Error {
  readonly operation: PublicationOperation;
  readonly category: PublicationCategory;
  readonly field?: string;
  readonly httpStatus?: number;

  constructor(
    code: string,
    operation: PublicationOperation,
    category: PublicationCategory,
    field?: string,
    httpStatus?: number,
  ) {
    super(code);
    this.name = "ArticlePublicationFailure";
    this.operation = operation;
    this.category = category;
    this.field = field;
    this.httpStatus = httpStatus;
  }
}

/** Safe for logs: only codes created here; never serialize a provider error. */
export function articlePublicationFailureDetails(error: unknown) {
  if (!(error instanceof ArticlePublicationFailure)) {
    return { operation: "publication_writeback", category: "unclassified", code: "ARTICLE_PUBLICATION_UNCLASSIFIED" };
  }
  return {
    operation: error.operation, category: error.category, code: error.message,
    ...(error.field ? { field: error.field } : {}),
    ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}),
  };
}

async function publicationStep<T>(operation: PublicationOperation, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (operation === "read_notion_page" || operation === "patch_publication") {
      // The shared adapter prefixes HTTP errors with a status; never retain its raw body.
      const message = error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message : "";
      const match = /^Notion API ([45][0-9]{2}):/.exec(message);
      throw new ArticlePublicationFailure(
        match ? `NOTION_ARTICLE_HTTP_${match[1]}` : "NOTION_PUBLICATION_TRANSPORT_ERROR",
        operation, match ? "notion_api" : "notion_transport", undefined, match ? Number(match[1]) : undefined,
      );
    }
    throw new ArticlePublicationFailure("D1_PUBLICATION_OPERATION_FAILED", operation, "d1");
  }
}

/**
 * A D1 publication is authoritative. Scheduled rows remain "scheduled" in D1
 * even after published_at; public GET routes intentionally do not write to D1.
 *
 * This helper is shared by explicit Admin publishes and the hourly Cron repair.
 * Read Notion before PATCH so a replay is harmless. Drafts and unchecked-send
 * pages never opt in; only an already-public legacy mapping can repair its
 * publication mirror without approving editorial transfer.
 */
export async function writeBackPublishedArticleToNotion(args: {
  database: D1Database;
  bindings: NotionSyncBindings;
  article: {
    id: number;
    slug: string;
    portalSection: string;
    status: string;
    publishedAt: string | null;
    updatedAt?: string;
  };
  now?: string;
}) {
  if ((args.bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false" || !flagEnabled(args.bindings.NOTION_ARTICLE_SYNC_ENABLED)) {
    return { linked: false, updated: false, reason: "disabled" as const };
  }
  const staged=articleEditorTransportEnabled(args.bindings);
  const now = args.now ?? new Date().toISOString();
  const dueScheduled = args.article.status === "scheduled"
    && Boolean(args.article.publishedAt)
    && Number.isFinite(Date.parse(args.article.publishedAt!))
    && Date.parse(args.article.publishedAt!) <= Date.parse(now);
  if (args.article.status !== "published" && !dueScheduled) {
    return { linked: false, updated: false, reason: "not-published" as const };
  }
  // Some legacy published rows have no reliable published_at. Never replace
  // that missing historical fact with the current Cron/Admin request time:
  // a later run would interpret the fabricated date as a publication conflict.
  // Leave the Notion page and D1 mapping untouched for individual review.
  const publishedAt = args.article.publishedAt;
  if (!publishedAt || !Number.isFinite(Date.parse(publishedAt))) {
    return { linked: false, updated: false, reason: "missing-publication-date" as const };
  }

  const mapping = await publicationStep("read_mapping", () => args.database.prepare(
    "SELECT notion_page_id FROM article_notion_sync WHERE article_id = ? LIMIT 1",
  ).bind(args.article.id).first<{ notion_page_id: string }>());
  if (!mapping?.notion_page_id) {
    return { linked: false, updated: false, reason: "not-linked" as const };
  }

  if (mapping.notion_page_id.startsWith("first-copy:")) {
    throw new ArticlePublicationFailure("NOTION_ARTICLE_FIRST_COPY_PENDING", "verify_identity", "editorial_pending");
  }
  const publicUrl = SITE_URL + articleHref({
    slug: args.article.slug,
    portalSection: args.article.portalSection,
  });
  const page = await publicationStep("read_notion_page", () => notionRequest<NotionPage>(
    args.bindings,
    "/pages/" + encodeURIComponent(mapping.notion_page_id),
  ));
  // A mapped page may have been moved/archived or re-linked since mapping
  // creation. Never PATCH a foreign page or acknowledge it in D1.
  if (page.id !== mapping.notion_page_id || page.archived || page.in_trash
    || (richTextProperty(page, "Psipedia ID")
      && richTextProperty(page, "Psipedia ID") !== String(args.article.id))) {
    throw new ArticlePublicationFailure("NOTION_ARTICLE_PUBLICATION_IDENTITY_CONFLICT", "verify_identity", "identity_conflict");
  }
  const exactOwnedIdentity = articlePageOwned(args.bindings, page)
    && richTextProperty(page, "Psipedia ID") === String(args.article.id)
    && richTextProperty(page, "Slug") === args.article.slug;
  if (staged && !exactOwnedIdentity) {
    throw new ArticlePublicationFailure("NOTION_ARTICLE_PUBLICATION_IDENTITY_CONFLICT", "verify_identity", "identity_conflict");
  }
  if (staged) {
    const pending = await publicationStep("read_editorial_outbox", () => args.database.prepare(
      "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id=? LIMIT 1",
    ).bind(page.id).first<{ article_id: number }>());
    if (pending) throw new ArticlePublicationFailure("NOTION_EDITORIAL_WRITEBACK_PENDING", "read_editorial_outbox", "editorial_pending");
  }
  const notionState = selectProperty(page, "Stav");
  const remoteUrl = urlProperty(page, "URL Psipedia");
  const date = propertyRecord(page, "Dátum publikácie")?.date;
  const remoteDate = date && typeof date === "object"
    ? (date as { start?: unknown }).start : null;
  const sameDate = typeof remoteDate === "string"
    && Number.isFinite(Date.parse(remoteDate))
    && Date.parse(remoteDate) === Date.parse(publishedAt);
  const adminStatusProperty = propertyRecord(page, "Stav článku (Admin)");
  const mirrorAdminStatus = staged && adminStatusProperty?.type === "select";
  const publishedMatches = notionState === "Publikované"
    && remoteUrl === publicUrl && sameDate
    && (!mirrorAdminStatus || selectProperty(page,"Stav článku (Admin)") === args.article.status);

  // Legacy editorial failures can leave a mapped, actually public article
  // stranded in Notion Ready with send off. Repair the publication mirror only:
  // do not opt in, publish a private D1 article, or acknowledge editorial sync.
  const legacyEditorialConflict = selectProperty(page, "Sync stav") === "Chyba"
    && richTextProperty(page, "Sync chyba") === "ADMIN_UNACKNOWLEDGED_EDITORIAL_REVISION";
  const send = propertyRecord(page, "Odoslať na Psipedia")?.checkbox;
  const legacyPublicationCatchup = exactOwnedIdentity && legacyEditorialConflict
    && notionState === "Ready" && send === false
    && propertyRecord(page, "URL Psipedia")?.url === null && date === null;
  const publicationOnly = staged || legacyEditorialConflict;

  if (notionState === "Publikované" && !publishedMatches && !(articleEditorWritebackEnabled(args.bindings)&&exactOwnedIdentity)) {
    throw new ArticlePublicationFailure("NOTION_PUBLICATION_CONFLICT", "check_publication_approval",
      "publication_conflict", remoteUrl !== publicUrl ? "URL Psipedia" : "Dátum publikácie");
  }
  if (!publishedMatches && !legacyPublicationCatchup && !(articleEditorWritebackEnabled(args.bindings)&&exactOwnedIdentity) && (notionState !== "Ready" || send !== true)) {
    throw new ArticlePublicationFailure("NOTION_PUBLICATION_NOT_APPROVED", "check_publication_approval",
      "publication_conflict", notionState === "Ready" ? "Odoslať na Psipedia" : "Stav");
  }

  // Re-read after the network request: a concurrent reschedule, unpublish or
  // edit must not be acknowledged based on the stale Cron/Admin snapshot.
  const current = await publicationStep("recheck_d1_revision", () => args.database.prepare(
    "SELECT slug, portal_section, status, published_at, updated_at FROM managed_articles WHERE id = ? LIMIT 1",
  ).bind(args.article.id).first<{
    slug: string; portal_section: string; status: string;
    published_at: string | null; updated_at: string;
  }>());
  if (!current
    || current.slug !== args.article.slug
    || current.portal_section !== args.article.portalSection
    || current.status !== args.article.status
    || current.published_at !== args.article.publishedAt
    || (args.article.updatedAt && current.updated_at !== args.article.updatedAt)
    || (current.status === "scheduled" && (!current.published_at || Date.parse(current.published_at) > Date.parse(now)))) {
    throw new ArticlePublicationFailure("D1_PUBLICATION_CHANGED", "recheck_d1_revision", "revision_conflict");
  }

  const alreadySynced = publishedMatches
    && (publicationOnly||(selectProperty(page, "Sync stav") === "Synchronizované"
    && !richTextProperty(page, "Sync chyba")));
  if (!alreadySynced) {
    // Read-before-write alone cannot prove the remote PATCH completed.
    // Verify the returned page ID and exact canonical publication properties
    // before advancing the D1 receipt; a partial response is not success.
    const echoed = await publicationStep("patch_publication", () => notionRequest<NotionPage>(
      args.bindings,
      "/pages/" + encodeURIComponent(mapping.notion_page_id),
      {
        method: "PATCH",
        body: JSON.stringify({
          properties: {
            "Stav": { select: { name: "Publikované" } },
            "Dátum publikácie": { date: { start: publishedAt } },
            "URL Psipedia": { url: publicUrl },
            ...(mirrorAdminStatus ? { "Stav článku (Admin)": { select: { name: args.article.status } } } : {}),
            ...(publicationOnly ? {} : {
              "Sync stav": { select: { name: "Synchronizované" } },
              "Sync chyba": notionTextValue(""),
              "Posledný sync": { date: { start: now } },
            }),
          },
        }),
      },
    ));
    const echoedDate = propertyRecord(echoed, "Dátum publikácie")?.date;
    const echoedPublishedAt = echoedDate && typeof echoedDate === "object"
      ? (echoedDate as { start?: unknown }).start : null;
    if (echoed.id !== mapping.notion_page_id || echoed.archived || echoed.in_trash
      || !echoed.properties
      || (richTextProperty(echoed, "Psipedia ID")
        && richTextProperty(echoed, "Psipedia ID") !== String(args.article.id))
      || ((staged || legacyPublicationCatchup)&&(!articlePageOwned(args.bindings,echoed)||richTextProperty(echoed,"Psipedia ID")!==String(args.article.id)||richTextProperty(echoed,"Slug")!==args.article.slug))
      || selectProperty(echoed, "Stav") !== "Publikované"
      || (mirrorAdminStatus && selectProperty(echoed,"Stav článku (Admin)") !== args.article.status)
      || urlProperty(echoed, "URL Psipedia") !== publicUrl
      || typeof echoedPublishedAt !== "string"
      || Date.parse(echoedPublishedAt) !== Date.parse(publishedAt)) {
      throw new ArticlePublicationFailure("NOTION_ARTICLE_PUBLICATION_ECHO_UNVERIFIED", "verify_publication_echo", "echo_mismatch");
    }
  }

  // Mark only a successfully repaired/already correct mapping. This timestamp
  // also rotates the bounded Cron scan instead of repeatedly checking page 1.
  await publicationStep("record_publication_receipt", () => publicationOnly
    // Publication is not evidence that editorial content matches D1.
    ? args.database.prepare("UPDATE article_notion_sync SET updated_at = ? WHERE notion_page_id = ? AND article_id = ?")
      .bind(now, mapping.notion_page_id, args.article.id).run()
    : args.database.prepare(
      "UPDATE article_notion_sync SET last_synced_at = ?, updated_at = ? WHERE notion_page_id = ? AND article_id = ?",
    ).bind(now, now, mapping.notion_page_id, args.article.id).run());

  return {
    linked: true,
    updated: !alreadySynced,
    notionPageId: mapping.notion_page_id,
    publicUrl,
  };
}


/**
 * Targeted SEO-only Admin -> Notion writeback for drafts and published articles.
 * Every Notion mutation is restricted to fields actually changed by this save.
 * Publication, slug, author, hero, body and every other SEO field are untouched.
 */
export async function writeBackArticleSeoToNotion(args: {
  database: D1Database;
  bindings: NotionSyncBindings;
  before: ManagedArticle;
  article: ManagedArticle;
}): Promise<{ linked: boolean; updated: boolean; reason?: string; failedFields?: ArticleSeoFieldFailure[] }> {
  if ((args.bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false" || !flagEnabled(args.bindings.NOTION_ARTICLE_SYNC_ENABLED) ||
      !flagEnabled(args.bindings.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED)) {
    return { linked: false, updated: false, reason: "disabled" };
  }
  const { before, article } = args;
  const staged=articleEditorTransportEnabled(args.bindings);
  if (before.id !== article.id || before.slug !== article.slug) {
    throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  }
  if (article.status !== "draft" && article.status !== "published" && !articleEditorialWritebackEligible(args.bindings,article.status)) {
    return { linked: false, updated: false, reason: "not-editable" };
  }
  const changed = articleSeoChangedFields(before, article);
  if (!changed.length) return { linked: true, updated: false, reason: "unchanged" };
  const mapping = await args.database.prepare(
    "SELECT notion_page_id, article_id, content_hash, last_synced_at FROM article_notion_sync WHERE article_id = ? LIMIT 1",
  ).bind(article.id).first<{ notion_page_id: string; article_id: number; content_hash: string;last_synced_at:string }>();
  if (!mapping) return { linked: false, updated: false, reason: "not-linked" };
  if(mapping.notion_page_id.startsWith("first-copy:"))throw Error("NOTION_ARTICLE_FIRST_COPY_PENDING");
  const receipt = decodeArticleSeoReceipt(mapping.content_hash);
  const confirmedSeo = receipt.seo;

  const assertCurrentRevision = async () => {
    const current = await args.database.prepare(
      "SELECT status, updated_at FROM managed_articles WHERE id = ? LIMIT 1",
    ).bind(article.id).first<{ status: string; updated_at: string }>();
    if (!current || current.status !== article.status || current.updated_at !== article.updatedAt) {
      throw new Error("ADMIN_ARTICLE_REVISION_CONFLICT");
    }
  };
  await assertCurrentRevision();
  const journalExists = await args.database.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'article_notion_editorial_outbox'",
  ).first<{ name: string }>();
  if (journalExists) {
    const pending = await args.database.prepare(
      "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
    ).bind(mapping.notion_page_id).first<{ article_id: number }>();
    if (pending) throw new Error("NOTION_EDITORIAL_WRITEBACK_PENDING");
  }

  const readPage = () => notionRequest<NotionPage>(
    args.bindings, "/pages/" + encodeURIComponent(mapping.notion_page_id),
  );
  const sameArticle = (page: NotionPage) =>
    page.id === mapping.notion_page_id && !page.archived && !page.in_trash &&
    richTextProperty(page, "Psipedia ID") === String(article.id) &&
    richTextProperty(page, "Slug") === article.slug &&
    (!page.parent?.data_source_id ||
      page.parent.data_source_id === args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID);
  const assertApproved = (page: NotionPage) => {
    if (!sameArticle(page)||!stagedArticlePageOwned(args.bindings,page)) throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
    if(staged&&!articleEditorialPageApproved(args.bindings,article.status,page))throw Error("NOTION_EDITORIAL_STATUS_CONFLICT");
    if (!articleEditorWritebackEnabled(args.bindings) && article.status === "draft" &&
        (selectProperty(page, "Stav") !== "Ready" ||
         !checkboxProperty(page, "Odoslať na Psipedia"))) {
      throw new Error("NOTION_DRAFT_WRITEBACK_NOT_APPROVED");
    }
  };
  const page = await readPage();
  assertApproved(page);
  const { ready, failures } = planArticleSeoIndependentWriteback({
    before, after: article, properties: page.properties ?? {}, siteUrl: SITE_URL,
  });
  const externalDrift = articleSeoUnacknowledgedRemoteFields(page.properties ?? {}, confirmedSeo)
    .filter(field => !changed.includes(field));
  for (const field of externalDrift) {
    failures.push({ field, code: "NOTION_ARTICLE_SEO_REMOTE_EDIT_PENDING" });
  }

  // Compare against the full acknowledged import. If a changed SEO field
  // diverged in Notion, restore ONLY its confirmed raw value in the hash
  // projection. Unrelated Notion edits still block writeback, but a bad SEO
  // property cannot block the other independently edited SEO properties.
  const contentHash = async (sourcePage: NotionPage, fallback: ManagedArticle) => {
    const blocks = await getPageBlocks(args.bindings, sourcePage.id);
    const payload = notionPageToManagedArticleInput(sourcePage, blocks, fallback, confirmedSeo);
    const image = notionArticleMainImageSource(sourcePage);
    return sha256(JSON.stringify({
      payload: { ...payload, relatedBreedIds: [] },
      ...notionArticleBreedFingerprint(sourcePage),
      notionImageSourceUrl: urlProperty(sourcePage, "Hlavný obrázok URL"),
      ...(image.fileIdentity ? { notionImageFileIdentity: image.fileIdentity } : {}),
      notionImageAlt: richTextProperty(sourcePage, "Alt text obrázka"),
      notionImageCreditUrl: urlProperty(sourcePage, "Zdroj obrázka"),
    }));
  };
  let originalHash = await contentHash(page, before);
  if (originalHash !== receipt.hash) {
    const confirmed = projectArticleSeoConfirmedBaseline(page, confirmedSeo,
      [...new Set([...changed, ...externalDrift])]
        .map(field => ({ field, code: "NOTION_ARTICLE_SEO_FIELD_CONFLICT" })));
    originalHash = await contentHash(confirmed, before);
    if (originalHash !== receipt.hash) {
      throw new Error("NOTION_ARTICLE_SEO_REMOTE_CONFLICT");
    }
  }

  let written = 0;
  let markedPending = false;
  const failure = (field: ArticleSeoFieldFailure["field"], error: unknown) => {
    const raw = error instanceof Error ? error.message : "";
    failures.push({
      field,
      code: /^NOTION_ARTICLE_SEO_[A-Z0-9_]+$/.test(raw) ? raw : "REMOTE_WRITEBACK_FAILED",
    });
  };
  // Send each field separately. A concurrent edit or transient PATCH/echo
  // failure affects that property only, not the remaining eligible fields.
  for (const { field, plan } of ready) {
    try {
      const latest = await readPage();
      assertApproved(latest);
      verifyArticleSeoPatch(plan, latest.properties ?? {}, "before");
      await assertCurrentRevision();
      if (Object.keys(plan.properties).length) {
        if (!markedPending) {
          await updateNotionSyncState(args.bindings, page.id, {
            state: "Chyba", error: "ARTICLE_SEO_WRITEBACK_PENDING",
          });
          markedPending = true;
        }
        await notionRequest(args.bindings, "/pages/" + encodeURIComponent(page.id), {
          method: "PATCH", body: JSON.stringify({ properties: plan.properties }),
        });
      }
      const verified = await readPage();
      assertApproved(verified);
      verifyArticleSeoPatch(plan, verified.properties ?? {}, "after");
      if (Object.keys(plan.properties).length) written++;
    } catch (error) {
      // Revision, identity or approval violations are global safeguards.
      const code = error instanceof Error ? error.message : "";
      if (code === "ADMIN_ARTICLE_REVISION_CONFLICT" ||
          code === "NOTION_ARTICLE_IDENTITY_CONFLICT" ||
          code === "NOTION_DRAFT_WRITEBACK_NOT_APPROVED") throw error;
      failure(field, error);
    }
  }

  if (failures.length) {
    // Never acknowledge the entire remote snapshot while any SEO field is
    // unresolved: doing so would make a later inbound sync skip Notion edits.
    await updateNotionSyncState(args.bindings, page.id, {
      state: "Chyba", error: "ARTICLE_SEO_WRITEBACK_PARTIAL",
    });
    return { linked: true, updated: written > 0, reason: "partial", failedFields: failures };
  }

  const verifiedPage = await readPage();
  assertApproved(verifiedPage);
  await assertCurrentRevision();
  // Verify the whole page is still the same preimage, except for the fields
  // written by this save. This prevents acknowledging concurrent Notion edits
  // to body, media or untouched SEO properties that arrived during PATCH.
  const replayProperties = { ...verifiedPage.properties };
  for (const field of changed) {
    const name = SEO[field].name;
    if (Object.hasOwn(page.properties ?? {}, name)) {
      replayProperties[name] = page.properties![name];
    }
  }
  const replayHash = await contentHash({ ...verifiedPage, properties: replayProperties }, before);
  if (replayHash !== originalHash) {
    await updateNotionSyncState(args.bindings, page.id, {
      state: "Chyba", error: "ARTICLE_SEO_WRITEBACK_REMOTE_EDIT_PENDING",
    });
    return { linked: true, updated: written > 0, reason: "partial",
      failedFields: [{ field: changed[0], code: "NOTION_ARTICLE_SEO_REMOTE_EDIT_PENDING" }] };
  }
  // Re-read completed SEO values after the last PATCH and before advancing
  // the receipt; an external writer may have changed an earlier field.
  const lateFailures: ArticleSeoFieldFailure[] = [];
  for (const { field, plan } of ready) {
    try {
      verifyArticleSeoPatch(plan, verifiedPage.properties ?? {}, "after");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      lateFailures.push({ field,
        code: /^NOTION_ARTICLE_SEO_[A-Z0-9_]+$/.test(code) ? code : "REMOTE_WRITEBACK_FAILED" });
    }
  }
  if (lateFailures.length) {
    await updateNotionSyncState(args.bindings, page.id, {
      state: "Chyba", error: "ARTICLE_SEO_WRITEBACK_PARTIAL",
    });
    return { linked: true, updated: written > 0, reason: "partial", failedFields: lateFailures };
  }
  const finalHash = await contentHash(verifiedPage, article);
  const now = new Date().toISOString();
  const saved = await args.database.prepare(
    "UPDATE article_notion_sync SET content_hash = ?, notion_last_edited_time = ?, " +
    "last_synced_at = ?, updated_at = ? WHERE notion_page_id = ? AND article_id = ? AND content_hash = ?",
  ).bind(encodeArticleSeoReceipt(finalHash, verifiedPage,receipt.promoIds,receipt.topicNames,receipt.agreedEditorial), verifiedPage.last_edited_time ?? null,
    staged?mapping.last_synced_at:now, now, verifiedPage.id, article.id, mapping.content_hash).run();
  if (saved.meta?.changes !== 1) throw new Error("NOTION_ARTICLE_SEO_MAPPING_CONFLICT");
  if(!staged)await updateNotionSyncState(args.bindings, verifiedPage.id, {
    state: "Synchronizované", articleId: article.id, syncedAt: now,
  });
  return { linked: true, updated: written > 0 };
}

/**
 * Editor-driven, opt-in draft content writeback. A persistent outbox records
 * the remote preimage and target before any HTTP PATCH; retries are accepted
 * only when each field is still at the preimage or already at our target.
 * Neither publication nor scheduler workflows call this function.
 */
export async function writeBackDraftArticleContentToNotion(args: {
  database: D1Database;
  bindings: NotionSyncBindings;
  article: ManagedArticle;
  previousExcerpt?: string;
  before?: ManagedArticle;
  /** Explicit protected draft pilot, passed only for one configured Admin draft or test. */
  editorialFixturePair?: string;
}): Promise<{ linked: boolean; updated: boolean; reason?: string }> {
  if (!flagEnabled(args.bindings.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED)) {
    return { linked: false, updated: false, reason: "disabled" };
  }
  const article = args.article;
  // Preserve the established draft writer and fixture/recovery journal.
  // For non-drafts use its existing scoped, verified content planner.
  const staged=args.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"||
    (articleEditorWritebackEnabled(args.bindings)&&article.status!=="draft");
  if (article.status !== "draft") {
    if(!articleEditorialWritebackEligible(args.bindings,article.status))return {linked:false,updated:false,reason:"not-editable"};
  }
  if ((args.bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false" || !flagEnabled(args.bindings.NOTION_ARTICLE_SYNC_ENABLED)) {
    return { linked: false, updated: false, reason: "import-disabled" };
  }
  const linkedMapping = await args.database.prepare(
    staged?"SELECT notion_page_id, article_id, content_hash, last_synced_at FROM article_notion_sync WHERE article_id = ? LIMIT 1":"SELECT notion_page_id, article_id, content_hash FROM article_notion_sync WHERE article_id = ? LIMIT 1",
  ).bind(article.id).first<{ notion_page_id: string; article_id: number; content_hash: string;last_synced_at?:string }>();
  if (!linkedMapping) return { linked: false, updated: false, reason: "not-linked" };
  const mapping = linkedMapping;
  if(mapping.notion_page_id.startsWith("first-copy:"))throw Error("NOTION_ARTICLE_FIRST_COPY_PENDING");

  const configuredDraftPilot = args.editorialFixturePair !== undefined &&
    args.editorialFixturePair === args.bindings.NOTION_ARTICLE_EDITORIAL_PILOT_PAIR;
  if (configuredDraftPilot && (args.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR ||
      article.status !== "draft" || article.publishedAt !== null || args.before?.status !== "draft"))
    throw Error("NOTION_ARTICLE_EDITORIAL_PILOT_UNSAFE");
  const approveEditorialPage = (page: NotionPage) => configuredDraftPilot
    ? isUnapprovedNotionPilotDraft(page)
    : articleEditorialPageApproved(args.bindings, article.status, page);
  const pilot = args.editorialFixturePair !== undefined ? await import("@/lib/article-editorial-shadow-media") : null;
  const importedHero = pilot ? await import("@/lib/article-editorial-imported-hero") : null;
  const pilotProjection = pilot ? await import("@/lib/article-editorial-projection") : null;
  const pilotPlanner = pilot ? await import("@/lib/article-editorial-sync-plan") : null;
  const pilotPair = pilot ? await import("@/lib/notion-article-editorial-shadow") : null;
  const pilotSeoFields = ["seoTitle", "metaDescription", "focusKeyword", "ogTitle", "ogDescription", "noindex"] as const;
  const pilotAdminSeoKeys = {
    seoTitle: "title", metaDescription: "description", focusKeyword: "focusKeyword",
    ogTitle: "ogTitle", ogDescription: "ogDescription", noindex: "noindex",
  } as const;
  const takePilotSeo = (groups?: readonly string[]): ArticleNotionSeoKey[] => [
    ...pilotSeoFields.filter(key => groups?.includes(key)),
    ...(groups?.includes("ogImage") ? ["ogImageUrl" as const] : []),
    ...(groups?.includes("canonicalOverride") ? ["canonicalUrl" as const] : []),
  ];
  type PilotGroup = typeof pilotSeoFields[number] | "body" | "hero" | "title" | "excerpt" | "socialCaption" | "updatedLabel" | "takeaway" | "topics" | "canonicalOverride" | "ogImage" | "author" | "relatedBreeds" | "heroDisplay" | "sources";
  const takeawayProperty = "To najdôležitejšie";
  const topicsProperty = "Témy článku";
  const topicFixture = pilot && args.before && JSON.stringify(args.before.topics) !== JSON.stringify(article.topics)
    ? await import("@/lib/article-editorial-fixture-topic-witness") : null;
  type TopicWitness = import("@/lib/article-editorial-fixture-topic-witness").EditorialTopicWitness;
  const sourceFixture = pilot && args.before && JSON.stringify(args.before.sources)!==JSON.stringify(article.sources)
    ? await import("./article-editorial-fixture-sources.ts") : null;
  const pilotSourceBody = configuredDraftPilot
    ? await import("./article-editorial-fixture-sources.ts") : null;
  function withoutPilotSources(blocks: NotionBlock[]) {
    if (!pilotSourceBody?.hasNotionEditorialPublicSourceHeading(blocks)) return blocks;
    const source = pilotSourceBody.readNotionEditorialPublicSources(blocks);
    if (!source || new Set(blocks.map(block=>block.id)).size !== blocks.length)
      throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_STRUCTURE_UNSUPPORTED");
    const excluded = new Set([source.headingId, ...source.ids]);
    return blocks.filter(block=>!excluded.has(block.id));
  }

  async function readAdminSources(local:ManagedArticle) {
    if(!sourceFixture || sourceFixture.hasArticleSourceSection(local.blocks)) return;
    if(local.updatedAt!==article.updatedAt) return sourceFixture.exactEditorialPublicSources(local.sources);
    const raw=await args.database.prepare(`
      SELECT sources_json FROM managed_articles WHERE id=? AND updated_at=? AND status='draft' AND published_at IS NULL
    `).bind(local.id,local.updatedAt).first<{sources_json:string}>();
    return sourceFixture.readStoredEditorialPublicSources(raw?.sources_json);
  }
  const displayFixture = pilot && args.before &&
    JSON.stringify([args.before.thumbnailImageDisplay,args.before.detailImageDisplay]) !== JSON.stringify([article.thumbnailImageDisplay,article.detailImageDisplay])
    ? await import("./article-editorial-fixture-display.ts") : null;
  const displayCellNames = displayFixture ? Object.values(displayFixture.editorialDisplayCells).flat() : [];
  async function proveDisplayOptions(display:import("./article-editorial-fixture-display.ts").EditorialHeroDisplay) {
    const source=args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID;
    if (!source || !displayFixture) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_SCHEMA_UNVERIFIED");
    const schema=await notionRequest<unknown>(args.bindings,"/data_sources/"+encodeURIComponent(source));
    const selected=displayFixture.proveDisplaySelectOptions(schema,source,display);
    if (!selected) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_SCHEMA_UNVERIFIED");
    return selected;
  }
  async function readAdminDisplay(local:ManagedArticle) {
    if (!displayFixture) return;
    if (local.updatedAt === article.updatedAt) {
      const row=await args.database.prepare(`
        SELECT thumbnail_display_json AS thumbnail, detail_display_json AS detail
        FROM managed_articles WHERE id=? AND updated_at=? AND status='draft' AND published_at IS NULL
      `).bind(local.id,local.updatedAt).first<{thumbnail:unknown;detail:unknown}>();
      return row && displayFixture.readStoredEditorialDisplay(row);
    }
    const thumbnail=displayFixture.exactEditorialDisplay(local.thumbnailImageDisplay,"thumbnail");
    const detail=displayFixture.exactEditorialDisplay(local.detailImageDisplay,"detail");
    return thumbnail !== undefined && detail !== undefined ? {thumbnail,detail} : undefined;
  }
  const breedFixture = pilot && args.before &&
    JSON.stringify([...args.before.relatedBreedIds ?? []].sort()) !== JSON.stringify([...article.relatedBreedIds ?? []].sort())
    ? await import("./article-editorial-fixture-breeds.ts") : null;
  const breedRelationProperty = "Prepojené plemená";
  const breedFixtureSource = args.bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID;
  async function readAdminBreeds(local: ManagedArticle, verifyAssignments = false) {
    if (!breedFixture) return;
    const ids = breedFixture.readEditorialAdminBreedIds(local.relatedBreedIds);
    if (!ids) return;
    if (verifyAssignments && JSON.stringify(ids) !== JSON.stringify(
        await breedFixture.readEditorialBreedAssignments(args.database, local.id))) return;
    return breedFixture.proveEditorialBreedLinks(args.database, breedFixtureSource, { adminIds:ids });
  }
  const authorFixture = pilot && args.before &&
    (args.before.author !== article.author || args.before.authorProfileId !== article.authorProfileId)
    ? await import("@/lib/article-editorial-fixture-author.ts") : null;
  const authorProperties = ["Autor profil ID", "Redakčný autor"] as const;
  const readAdminAuthor = (local: ManagedArticle) => authorFixture?.proveEditorialAuthor(
    args.database, authorFixture.readAdminEditorialAuthor(local),
  );
  const ogFixture = pilot && args.before &&
    ((args.before.seo?.ogImage ?? "") !== (article.seo?.ogImage ?? "") || args.before.ogImageKey !== article.ogImageKey)
    ? await import("@/lib/article-editorial-fixture-og") : null;
  const ogBucket = args.bindings.BUCKET;
  if (ogFixture && !ogBucket) throw Error("NOTION_ARTICLE_FIXTURE_OG_STORAGE_UNAVAILABLE");
  const readAdminOg = (local: ManagedArticle) => ogFixture && ogBucket
    ? ogFixture.readAdminArticleOgPointer({ ogImageUrl: local.seo?.ogImage ?? null, ogImageKey: local.ogImageKey }, ogBucket)
    : undefined;
  const pilotGroups: PilotGroup[] = ["body", "seoTitle", "hero"];
  if (pilot && args.before) {
    if (sourceFixture) pilotGroups.push("sources");
    if (displayFixture) pilotGroups.push("heroDisplay");
    if (breedFixture) pilotGroups.push("relatedBreeds");
    if (authorFixture) pilotGroups.push("author");
    if (ogFixture) pilotGroups.push("ogImage");
    if (topicFixture) pilotGroups.push("topics");
    if ((args.before.seo?.canonicalUrl ?? "") !== (article.seo?.canonicalUrl ?? "")) pilotGroups.push("canonicalOverride");
    if (args.before.title !== article.title) pilotGroups.push("title");
    if (args.before.excerpt !== article.excerpt) pilotGroups.push("excerpt");
    if ((args.before.socialCaption ?? "") !== (article.socialCaption ?? "")) pilotGroups.push("socialCaption");
    if (args.before.contentUpdatedAt !== article.contentUpdatedAt || args.before.showUpdated !== article.showUpdated) {
      pilotGroups.push("updatedLabel");
    }
    if (args.before.takeaway !== article.takeaway ||
        JSON.stringify(args.before.takeawayRichText ?? null) !== JSON.stringify(article.takeawayRichText ?? null)) {
      pilotGroups.push("takeaway");
    }
    for (const field of pilotSeoFields) {
      const key = pilotAdminSeoKeys[field];
      if (field !== "seoTitle" && (args.before.seo?.[key] ?? "") !== (article.seo?.[key] ?? "")) {
        pilotGroups.push(field);
      }
    }
  }
  const baseReceipt = pilot ? decodeArticleSeoReceipt(mapping.content_hash) : undefined;
  function assertPilotPage(value: NotionPage, local = article) {
    if (pilotPair && ((configuredDraftPilot && !isUnapprovedNotionPilotDraft(value)) ||
      !pilotPair.matchesArticleEditorialShadowPair({
        pair: pilotPair.parseArticleEditorialShadowPair(args.editorialFixturePair),
        dataSourceId: args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID, mapping, article: local, page: value,
      }))) throw Error("NOTION_ARTICLE_FIXTURE_PAIR_MISMATCH");
  }
  async function proveFixtureTopics(page: NotionPage, local: ManagedArticle, previous?: TopicWitness): Promise<TopicWitness> {
    assertPilotPage(page, local);
    const sourceId = args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID;
    const signature = topicFixture?.editorialTopicAssignments(local.topics);
    if (!topicFixture || !sourceId || !signature || (previous && signature !== previous.admin))
      throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_ADMIN_CONFLICT");
    const observed = await args.database.prepare(topicFixture.editorialTopicAssignmentQuery)
      .bind(local.id).first<{ topics: string }>();
    if (observed?.topics !== signature) throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_ADMIN_CONFLICT");
    const schema = await notionRequest<unknown>(args.bindings, "/data_sources/" + encodeURIComponent(sourceId));
    return { ...topicFixture.proveEditorialTopicOptions(schema, sourceId, propertyRecord(page, topicsProperty),
      articleTopicNames(local), previous), admin: signature };
  }

  async function observePilot(local: ManagedArticle, remote: NotionPage, blocks: NotionBlock[]) {
    if (!pilot || !pilotProjection || !importedHero) throw Error("NOTION_ARTICLE_FIXTURE_INACTIVE");
    assertPilotPage(remote, local);
    const bucket = args.bindings.BUCKET;
    const remoteKey = pilot.canonicalNotionShadowHeroKey(remote, SITE_URL);
    const remoteObject = remoteKey ? await bucket?.head(remoteKey) : undefined;
    const notionHero = remoteKey
      ? remoteObject ? pilot.projectNotionShadowHero(remote, { siteOrigin: SITE_URL, object: remoteObject }) : undefined
      : await importedHero.projectImportedNotionHero(remote);
    const object = local.imageKey ? await bucket?.head(local.imageKey) : undefined;
    // Hosted and canonical URL are distinct identity domains. A hosted
    // Admin preimage is attested by its own stored R2 provenance, not by
    // hashing the remote attachment currently on the page.
    const hosted = notionHero?.identity?.startsWith("notion-file-sha256:");
    // article-store maps these D1 columns' NULLs to undefined in ManagedArticle.
    const storedHero = { image: local.image ?? null, imageKey: local.imageKey,
      imageAlt: local.imageAlt ?? null, imageCaption: local.imageCaption ?? null,
      imageCredit: local.imageCredit ?? null, imageCreditUrl: local.imageCreditUrl ?? null };
    const adminHero = (hosted ? importedHero.projectImportedAdminHero(storedHero, object ?? undefined) : undefined)
      ?? await pilot.projectAdminShadowHero(storedHero, undefined,
        object ? { siteOrigin: SITE_URL, object } : undefined);
    const notionOg = ogFixture && bucket ? await ogFixture.readNotionArticleOgPointer(remote, bucket) : undefined;
    const adminOg = await readAdminOg(local);
    const notionDisplay = displayFixture?.readNotionEditorialDisplay(remote.properties ?? {});
    const adminDisplay = await readAdminDisplay(local);
    const displayIdentity = notionHero?.identity === adminHero?.identity && notionHero?.identity?.startsWith("r2-article-v1:")
      ? notionHero.identity : undefined;
    const notionBreedIds = breedFixture?.readEditorialNotionBreedIds(remote.properties?.[breedRelationProperty]);
    const notionBreeds = notionBreedIds && await breedFixture?.proveEditorialBreedLinks(args.database,
      breedFixtureSource, { notionIds:notionBreedIds });
    const adminBreeds = await readAdminBreeds(local, local.updatedAt === article.updatedAt);
    const notionAuthor = authorFixture
      ? await authorFixture.proveEditorialAuthor(args.database, authorFixture.readNotionEditorialAuthor(remote.properties ?? {}))
      : undefined;
    const adminAuthor = await readAdminAuthor(local);
    const notionSources=sourceFixture?.readNotionEditorialPublicSources(blocks);
    const adminSources=await readAdminSources(local);
    const excluded=notionSources?new Set([notionSources.headingId,...notionSources.ids]):null;
    const prose=configuredDraftPilot ? withoutPilotSources(blocks) : excluded?blocks.filter(block=>!excluded.has(block.id)):blocks;
    const [notion, admin] = await Promise.all([
      pilotProjection.digestArticleEditorialValues({
        ...pilotProjection.projectNotionArticleEditorialValues(remote.properties ?? {},
          { body: pilot.projectNotionShadowBody({ blocks:prose, complete: true, includeChecklistText: configuredDraftPilot }),
            hero: notionHero, ogImage: notionOg }),
        ...(notionSources?{sources:notionSources.values}:{}),
        ...(notionDisplay && displayIdentity ? {heroDisplay:displayFixture!.bindEditorialDisplayToImage(notionDisplay,displayIdentity)} : {}),
        ...(notionBreeds ? { relatedBreeds:notionBreeds } : {}),
        ...(notionAuthor ? { author:notionAuthor } : {}),
      }),
      pilotProjection.digestArticleEditorialValues({
        ...pilotProjection.projectAdminArticleEditorialValues({ ...local },
          { body: pilot.projectAdminShadowBody({ ...local }), hero: adminHero, ogImage: adminOg, storedAdminScalars: true }),
        ...(adminSources?{sources:adminSources}:{}),
        ...(adminDisplay && displayIdentity ? {heroDisplay:displayFixture!.bindEditorialDisplayToImage(adminDisplay,displayIdentity)} : {}),
        ...(adminBreeds ? { relatedBreeds:adminBreeds } : {}),
        ...(adminAuthor ? { author:adminAuthor } : {}),
      }),
    ]);
    if (pilotGroups.some(group => !Object.hasOwn(notion, group) || !Object.hasOwn(admin, group)))
      throw Error("NOTION_ARTICLE_FIXTURE_PROJECTION_INCOMPLETE");
    return { notion, admin, notionHero, adminHero };
  }
  type PilotPlan = NotionEditorialPlan & { fixtureGroups?: PilotGroup[]; fixtureTarget?: Record<string, unknown>;
    fixturePreviousHero?: { key: string; identity: string };
    fixtureTopics?: TopicWitness;
    fixtureSourceIds?: string[];
    fixtureSourceSnapshots?: Record<string,string>;
    fixtureSourceAppendResponse?: { id: string; version: string };
  };

  type Journal = {
    notion_page_id: string; article_id: number; article_updated_at: string;
    base_content_hash: string; operations_json: string;
  };
  async function assertCurrentDraft() {
    const current = await args.database.prepare(
      pilot ? "SELECT status, updated_at, published_at FROM managed_articles WHERE id = ? LIMIT 1" :
        "SELECT status, updated_at FROM managed_articles WHERE id = ? LIMIT 1",
    ).bind(article.id).first<{ status: string; updated_at: string; published_at?: string | null }>();
    if (!current || current.status !== article.status || current.updated_at !== article.updatedAt ||
        (pilot && current.published_at !== null)) {
      throw new Error("ADMIN_ARTICLE_REVISION_CONFLICT");
    }
  }
  await assertCurrentDraft();
  let journal = await args.database.prepare(
    "SELECT * FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
  ).bind(mapping.notion_page_id).first<Journal>();
  const page = await notionRequest<NotionPage>(
    args.bindings, "/pages/" + encodeURIComponent(mapping.notion_page_id),
  );
  assertPilotPage(page);
  if (args.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR) {
    const { matchesArticleEditorialShadowPair, observeArticleEditorialShadow, parseArticleEditorialShadowPair } =
      await import("@/lib/notion-article-editorial-shadow");
    const shadowPair = parseArticleEditorialShadowPair(args.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR);
    if (matchesArticleEditorialShadowPair({
      pair: shadowPair, dataSourceId: args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID, page, article, mapping,
    })) {
      try {
        const report = await observeArticleEditorialShadow({
          article: { ...article }, page, direction: "admin-to-notion",
          agreed: decodeArticleSeoReceipt(mapping.content_hash).agreedEditorial,
        });
        // The advisory report must describe the captured stored revision and
        // acknowledged mapping, not a save that raced either observation.
        await assertCurrentDraft();
        const currentMapping = await args.database.prepare(
          "SELECT notion_page_id, article_id, content_hash FROM article_notion_sync WHERE article_id = ? LIMIT 1",
        ).bind(article.id).first<{ notion_page_id: string; article_id: number; content_hash: string }>();
        if (currentMapping?.article_id === article.id && currentMapping.notion_page_id === mapping.notion_page_id &&
            currentMapping.content_hash === mapping.content_hash) {
          console.info("notion_article_editorial_shadow_observed", { articleId: article.id, ...report });
        }
      } catch {
        // Observation never changes the legacy writer's outcomes or receipt.
        console.warn("notion_article_editorial_shadow_unavailable", { articleId: article.id, direction: "admin-to-notion" });
      }
    }
  }
  if (page.id !== mapping.notion_page_id || !approveEditorialPage(page)) {
    throw new Error("NOTION_DRAFT_WRITEBACK_NOT_APPROVED");
  }
  // Keep file-backed heroes in Notion Files during text-only writeback.
  // If an editor replaces the hero, export the new R2 URL into the legacy URL
  // property; that explicit URL takes precedence over a previous attachment.
  let mirroredHero = article.image ?? null;
  const notionHero = notionArticleMainImageSource(page);
  if (article.imageKey && notionHero.url && args.bindings.BUCKET) {
    const currentImage = await args.bindings.BUCKET.head(article.imageKey);
    if (currentImage?.customMetadata?.notionSourceHash === await sha256(notionHero.identity)) {
      mirroredHero = notionHero.kind === "file" ? null : notionHero.url;
    }
  }
  const outgoingOg = await readAdminOg(article);
  const outgoingDisplay = await readAdminDisplay(article);
  const outgoingBreeds = await readAdminBreeds(article, true);
  const outgoingAuthor = await readAdminAuthor(article);
  const editorProjection = {
    id: article.id, status: article.status, slug: article.slug, title: article.title,
    intro: article.intro, introRichText: article.introRichText,
    blocks: article.blocks ?? [],
    seoTitle: article.seo?.title ?? "",
    ...(pilotGroups.includes("canonicalOverride") ? { canonicalUrl: article.seo?.canonicalUrl ?? null } : {}),
    ...(outgoingDisplay ? { fixtureDisplay:outgoingDisplay } : {}),
    ...(outgoingBreeds ? { fixtureBreedPages:outgoingBreeds.map(item => item.pageId) } : {}),
    ...(outgoingAuthor ? { fixtureAuthor:outgoingAuthor } : {}),
    ...(outgoingOg !== undefined ? { ogImageUrl: outgoingOg?.url ?? null } : {}),
    metaDescription: article.seo?.description ?? "",
    socialCaption: article.socialCaption ?? "",
    ...(staged || topicFixture ? { topicNames: articleTopicNames(article) } : {}),
    focusKeyword: article.seo?.focusKeyword ?? "",
    ogTitle: article.seo?.ogTitle ?? "",
    ogDescription: article.seo?.ogDescription ?? "",
    ...(pilot ? { noindex: article.seo?.noindex, takeaway: article.takeaway } : {}),
    image: mirroredHero,
    imageAlt: article.imageAlt ?? "",
    ...(staged || pilot ? {
      imageCaption: article.imageCaption ?? null,
      contentUpdatedAt: article.contentUpdatedAt ?? null,
      showUpdated: Boolean(article.showUpdated),
    } : {}),
    imageCredit: article.imageCredit ?? "",
    imageCreditUrl: article.imageCreditUrl ?? "",
  };
  // A mapping alone does not authorize writes to a page whose canonical
  // identity was erased or changed. Require the matching persisted Notion ID
  // on every read, including journal retries and final verification. Archived
  // or trashed pages are withdrawn editorial content even if their old Ready
  // checkbox, canonical identity and journal still match.
  const matchesEditorialIdentity = (value: NotionPage) =>
    value.archived !== true && value.in_trash !== true &&
    value.id === mapping.notion_page_id &&
    (!(staged||articleEditorWritebackEnabled(args.bindings))||
      (articlePageOwned(args.bindings,value)&&richTextProperty(value,"Slug")===article.slug))&&
    richTextProperty(value, "Psipedia ID") === String(article.id);
  if (!matchesEditorialIdentity(page)) {
    throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  }
  // These properties are not legitimate targets of editorial writeback.
  // Guard them on initial and resumed attempts, including after all PATCHes.
  const protectedPropertyNames = [
    "Psipedia ID", "Slug", "Kategória", "Typ obsahu",
    "Stav", "Odoslať na Psipedia", "Titulný obrázok",
  ];
  const pageGuard = (value: NotionPage) => JSON.stringify(
    protectedPropertyNames.filter(name=>name!=="Titulný obrázok"||!plan?.scope?.properties.includes(name)).map((name) => [name, value.properties?.[name] ?? null]),
  );
  const untouchedProperties=(value:NotionPage,names:readonly string[])=>JSON.stringify(Object.entries(value.properties??{}).filter(([name])=>!names.includes(name)&&!["Sync stav","Sync chyba","Posledný sync"].includes(name)).sort(([a],[b])=>a.localeCompare(b)));
  // Older journals contain raw signed file URLs. Normalize both sides on comparison,
  // without discarding their actual attachment identity or unrelated properties.
  const stableGuard=(raw:string|undefined)=>raw===undefined?undefined:JSON.stringify((JSON.parse(raw) as [string,unknown][]).map(([name,value])=>{
    if(name!=="Titulný obrázok"||!value||typeof value!=="object")return [name,value];
    const property=value as Record<string,unknown>;
    if(!Array.isArray(property.files))return [name,value];
    return [name,{id:property.id??null,type:property.type??"files",fingerprint:notionEditorialPropertyText(property,"files")}];
  }));
  // A later save may supersede a failed journal only after proving that its
  // complete Admin preimage already matches the live Notion projection.
  // Do not discard uncertain structural appends or an active writer.
  if(!pilot&&staged&&journal&&journal.article_id===article.id&&journal.article_updated_at!==article.updatedAt&&args.before?.id===article.id&&args.before.slug===article.slug&&args.before.updatedAt!==article.updatedAt){
    const oldPlan=JSON.parse(journal.operations_json) as PilotPlan;
    if(oldPlan.fixtureGroups)throw Error("NOTION_ARTICLE_FIXTURE_JOURNAL_CONFLICT");
    if(!oldPlan.structure&&!oldPlan.manifestCreate){
      let restored=false;
      try{
        const prior=decodeArticleSeoReceipt(mapping.content_hash);
        await assertRestoredArticleProjection(args.database,args.bindings,args.before,page,await getPageBlocks(args.bindings,page.id),prior.seo,prior.promoIds);
        restored=true;
      }catch{/* Preserve the original journal when the complete preimage differs. */}
      if(restored){
        await assertCurrentDraft();
        const removed=await args.database.prepare("DELETE FROM article_notion_editorial_outbox WHERE notion_page_id=? AND article_id=? AND article_updated_at=? AND operations_json=? AND base_content_hash=? AND (lease_owner IS NULL OR lease_until<=?) AND EXISTS(SELECT 1 FROM managed_articles WHERE id=? AND status=? AND updated_at=?) AND EXISTS(SELECT 1 FROM article_notion_sync WHERE notion_page_id=? AND article_id=? AND content_hash=?)")
          .bind(page.id,article.id,journal.article_updated_at,journal.operations_json,journal.base_content_hash,new Date().toISOString(),article.id,article.status,article.updatedAt,page.id,article.id,mapping.content_hash).run();
        if(removed.meta?.changes===1)journal=null;
      }
    }
  }
  let plan: PilotPlan;
  if (journal) {
    if (journal.article_id !== article.id || journal.article_updated_at !== article.updatedAt) {
      // Outbox ownership must never silently change on a later editor revision.
      throw new Error("NOTION_EDITORIAL_OUTBOX_CONFLICT");
    }
    plan = JSON.parse(journal.operations_json) as PilotPlan;
    if (Boolean(plan.fixtureGroups) !== Boolean(pilot) ||
        (pilot && (!plan.fixtureGroups?.length || plan.fixtureGroups.some(group => !pilotGroups.includes(group)) ||
          (mapping.content_hash !== journal.base_content_hash && plan.fixtureGroups.some(group =>
            !Object.hasOwn(baseReceipt?.agreedEditorial ?? {}, group) ||
            baseReceipt?.agreedEditorial?.[group] !== plan.fixtureTarget?.[group])))))
      throw Error("NOTION_ARTICLE_FIXTURE_JOURNAL_CONFLICT");
  } else {
    const remoteBlocks = await getPageBlocks(args.bindings, page.id, Boolean(pilot));
    if(staged&&(!args.before||args.before.id!==article.id||args.before.slug!==article.slug||args.before.updatedAt===article.updatedAt))throw Error("NOTION_ARTICLE_EDITOR_PREIMAGE_REQUIRED");
    let restoredPreimage=false;
    let recoverUnacknowledged=false;
    const pendingPreimage=staged&&hasPendingAdminArticleRevision(args.before!,mapping.last_synced_at??"");
    if(pendingPreimage){
      // A locally committed revision can be newer after a failed preflight.
      // Prefer the normal verified preimage, but do not permanently poison a
      // later save when Notion still holds the last acknowledged content.
      try{await assertRestoredArticleProjection(args.database,args.bindings,args.before!,page,remoteBlocks,decodeArticleSeoReceipt(mapping.content_hash).seo,decodeArticleSeoReceipt(mapping.content_hash).promoIds);restoredPreimage=true;}
      catch{if(pilot||!articleEditorWritebackEnabled(args.bindings))throw Error("ADMIN_UNACKNOWLEDGED_EDITORIAL_REVISION");}
    }
    const current = notionPageToManagedArticleInput(page, remoteBlocks, staged?args.before:article,
      decodeArticleSeoReceipt(mapping.content_hash).seo);
    const currentContentHash = await sha256(JSON.stringify({
      payload: { ...current, relatedBreedIds: [] },
      ...notionArticleBreedFingerprint(page),
      notionImageSourceUrl: urlProperty(page, "Hlavný obrázok URL"),
      // Keep the previous hash shape for pages without a Files hero.
      ...(notionArticleMainImageSource(page).fileIdentity
        ? { notionImageFileIdentity: notionArticleMainImageSource(page).fileIdentity } : {}),
      notionImageAlt: richTextProperty(page, "Alt text obrázka"),
      notionImageCreditUrl: urlProperty(page, "Zdroj obrázka"),
    }));
    if(pendingPreimage&&!restoredPreimage){
      // No outbox exists in this branch. Recover the complete current Admin
      // projection from the acknowledged remote base, not only the delta
      // from the immediately preceding (failed) local save.
      if(decodeArticleSeoReceipt(mapping.content_hash).hash!==currentContentHash)
        throw Error("NOTION_EDITORIAL_REMOTE_CONFLICT");
      recoverUnacknowledged=true;
    }
    // The targeted draft ingress acknowledges each verified group without
    // rewriting the legacy whole-page hash. The same targeted writeback uses
    // the exact agreed groups and live preimages below; the rest of the page
    // stays under the unchanged-property and block-snapshot guards.
    if (!configuredDraftPilot && decodeArticleSeoReceipt(mapping.content_hash).hash !== currentContentHash && !restoredPreimage) {
      throw new Error("NOTION_EDITORIAL_REMOTE_CONFLICT");
    }
    let fixtureGroups: PilotGroup[] | undefined;
    let fixtureTarget: Record<string, unknown> | undefined;
    let fixturePreviousHero: PilotPlan["fixturePreviousHero"];
    let fixtureTopics: TopicWitness | undefined;
    let fixtureHeroReplacement = false;
    if (pilot && pilotPlanner) {
      const before = args.before;
      const agreed = baseReceipt?.agreedEditorial;
      if (!before || before.id !== article.id || before.slug !== article.slug || before.updatedAt === article.updatedAt ||
          !agreed) throw Error("NOTION_ARTICLE_FIXTURE_BASELINE_REQUIRED");
      const old = await observePilot(before, page, remoteBlocks);
      const next = await observePilot(article, page, remoteBlocks);
      if (pilotGroups.some(group => !Object.hasOwn(agreed, group) ||
          old.admin[group] !== agreed[group] || old.notion[group] !== old.admin[group]))
        throw Error("NOTION_ARTICLE_FIXTURE_BASELINE_CONFLICT");
      const planned = pilotPlanner.planArticleEditorialSync(next.notion, next.admin, agreed, pilotGroups);
      if (planned.review.length || planned.toAdmin.length || !planned.toNotion.length)
        throw Error("NOTION_ARTICLE_FIXTURE_PLAN_REVIEW");
      const changed = articleEditorialScope(before, article, true);
      const oldHero = old.adminHero, nextHero = next.adminHero;
      if (!oldHero || !nextHero) throw Error("NOTION_ARTICLE_FIXTURE_PROJECTION_INCOMPLETE");
      fixtureHeroReplacement = oldHero.identity !== nextHero.identity;
      // A Notion-hosted Files item cannot be restored by re-PATCHing its
      // expiring object URL. Only rotate the reversible canonical URL cell.
      if (fixtureHeroReplacement && (!nextHero.identity?.startsWith("r2-article-v1:") ||
          oldHero.identity !== null && !oldHero.identity.startsWith("r2-article-v1:") ||
          before.imageKey === article.imageKey))
        throw Error("NOTION_ARTICLE_FIXTURE_HERO_IDENTITY_NOT_REVERSIBLE");
      if (fixtureHeroReplacement && oldHero.identity !== null && before.imageKey)
        fixturePreviousHero = { key: before.imageKey, identity: oldHero.identity };
      const heroFields = fixtureHeroReplacement
        ? ["Hlavný obrázok URL", "Popis fotografie", "Alt text obrázka", "Kredit fotografie", "Zdroj obrázka"]
        : ["Popis fotografie"];
      const permittedProperties = new Set(heroFields);
      if (planned.toNotion.some(item => item.group === "heroDisplay")) for (const name of displayCellNames) permittedProperties.add(name);
      if (planned.toNotion.some(item => item.group === "relatedBreeds")) permittedProperties.add(breedRelationProperty);
      if (planned.toNotion.some(item => item.group === "author")) for (const name of authorProperties) permittedProperties.add(name);
      if (planned.toNotion.some(item => item.group === "title")) permittedProperties.add("Názov");
      if (planned.toNotion.some(item => item.group === "excerpt")) permittedProperties.add("Perex");
      if (planned.toNotion.some(item => item.group === "socialCaption")) permittedProperties.add("Popis na sociálne siete");
      if (planned.toNotion.some(item => item.group === "updatedLabel")) {
        permittedProperties.add(ARTICLE_NOTION_METADATA.contentUpdatedAt);
        permittedProperties.add(ARTICLE_NOTION_METADATA.showUpdated);
      }
      if (planned.toNotion.some(item => item.group === "topics")) {
        permittedProperties.add(topicsProperty);
        fixtureTopics = await proveFixtureTopics(page, article);
      }
      const protectedSeo = (value: ManagedArticle["seo"]) => {
        const protectedFields = { ...value };
        for (const field of pilotSeoFields) delete protectedFields[pilotAdminSeoKeys[field]];
        if (planned.toNotion.some(item => item.group === "canonicalOverride")) delete protectedFields.canonicalUrl;
        if (planned.toNotion.some(item => item.group === "ogImage")) delete protectedFields.ogImage;
        return protectedFields;
      };
      if (changed.properties.some(name => !permittedProperties.has(name)) ||
          JSON.stringify(protectedSeo(before.seo)) !== JSON.stringify(protectedSeo(article.seo)) ||
          !fixtureHeroReplacement && (oldHero.identity === null && planned.toNotion.some(item => item.group === "hero") ||
            JSON.stringify({ ...oldHero, caption: null }) !== JSON.stringify({ ...nextHero, caption: null })))
        throw Error("NOTION_ARTICLE_FIXTURE_UNSUPPORTED_CHANGE");
      fixtureGroups = planned.toNotion.map(item => item.group as PilotGroup);
      fixtureTarget = Object.fromEntries(fixtureGroups.map(group => [group, next.admin[group]]));
    }
    const selected = selectNotionArticleBodyBlocks(withoutPilotSources(remoteBlocks),
      hasCompletePublicPhotoCredit(current.imageCredit, current.imageCreditUrl));
    // The verified fixture preimage is a persisted Admin revision. Normal
    // calls still require the editor's existing previousExcerpt argument.
    const previousExcerpt = recoverUnacknowledged
      ? notionEditorialPropertyText(page.properties?.Perex,"rich_text")
      : fixtureGroups?.includes("excerpt") ? args.before?.excerpt : args.previousExcerpt;
    const writeExcerpt = previousExcerpt !== undefined &&
      (recoverUnacknowledged || previousExcerpt !== article.excerpt) &&
      (!pilot || article.excerpt.length >= 20) &&
      Object.hasOwn(page.properties ?? {}, "Perex");
    if (writeExcerpt) {
      const remote = notionEditorialPropertyText(page.properties?.Perex, "rich_text");
      if (remote !== previousExcerpt && remote !== article.excerpt) {
        throw new Error("NOTION_EDITORIAL_PEREX_CONFLICT");
      }
    }
    // Special blocks already use the existing Notion JSON manifest. Draft
    // editorial synchronization must not depend on the profile authority flag.
    const manifestLane=staged||[article.blocks,args.before?.blocks,current.blocks].some(
      blocks=>blocks?.some(block=>manifestOwned(block)||localPromo(block)));
    if(manifestLane&&(!args.before||args.before.id!==article.id||args.before.slug!==article.slug||args.before.updatedAt===article.updatedAt))
      throw Error("NOTION_ARTICLE_EDITOR_PREIMAGE_REQUIRED");
    const scope=fixtureGroups ? {
      body: fixtureGroups.includes("body"),
      properties: [...(fixtureGroups.includes("title") ? ["Názov"] : []),
        ...(fixtureGroups.includes("excerpt") ? ["Perex"] : []),
        ...(fixtureGroups.includes("socialCaption") ? ["Popis na sociálne siete"] : []),
        ...takePilotSeo(fixtureGroups).map(key => SEO[key].name),
        ...(fixtureGroups.includes("takeaway") ? [takeawayProperty] : []),
        ...(fixtureGroups.includes("topics") ? [topicsProperty] : []),
        ...(fixtureGroups.includes("author") ? authorProperties : []),
        ...(fixtureGroups.includes("relatedBreeds") ? [breedRelationProperty] : []),
        ...(fixtureGroups.includes("heroDisplay") ? displayCellNames : []),
        ...(fixtureGroups.includes("updatedLabel")
          ? [ARTICLE_NOTION_METADATA.contentUpdatedAt, ARTICLE_NOTION_METADATA.showUpdated] : []),
        ...(fixtureGroups.includes("hero") ? ["Popis fotografie", ...(fixtureHeroReplacement
          ? ["Hlavný obrázok URL", "Alt text obrázka", "Kredit fotografie", "Zdroj obrázka"] : [])] : [])],
    } : manifestLane?articleEditorialScope(args.before!,article,staged):undefined;
    if(recoverUnacknowledged&&scope){
      // Include edits lost from the prior delta. The existing journal and
      // readback checks still protect identity, ordering and concurrent writes.
      scope.body=true;
      const absolute=(value:string|null|undefined)=>value?.startsWith("/")?SITE_URL+value:value??"";
      const fields=[
        ["Názov","title",article.title],
        ["Perex","rich_text",article.excerpt],
        ["Popis na sociálne siete","rich_text",article.socialCaption??""],
        ["Hlavný obrázok URL","url",absolute(mirroredHero)],
        ["Alt text obrázka","rich_text",article.imageAlt??""],
        ["Kredit fotografie","rich_text",article.imageCredit??""],
        ["Zdroj obrázka","url",article.imageCreditUrl??""],
        ["Popis fotografie","rich_text",article.imageCaption??""],
        ["Dátum poslednej aktualizácie","date",article.contentUpdatedAt?.slice(0,10)??""],
        ["Zobraziť aktualizáciu","checkbox",String(Boolean(article.showUpdated))],
        ["Témy článku","multi_select",JSON.stringify(articleTopicNames(article))],
      ] as const;
      for(const [name,type,value] of fields){
        if(!Object.hasOwn(page.properties??{},name))continue;
        if(notionEditorialPropertyText(page.properties?.[name],type)!==value&&!scope.properties.includes(name))
          scope.properties.push(name);
      }
    }
    if(!pilot&&scope?.properties.includes("Hlavný obrázok URL")&&Object.hasOwn(page.properties??{},"Titulný obrázok")&&(!recoverUnacknowledged||notionHero.kind!=="file"||mirroredHero!==null||!article.image))scope.properties.push("Titulný obrázok");
    if(scope?.properties.includes("Perex")&&!writeExcerpt)throw Error("NOTION_ARTICLE_PEREX_REVIEW_REQUIRED");
    if(staged && scope && args.before&&!recoverUnacknowledged){
      const preimages = [
        ["Popis fotografie", "rich_text", args.before.imageCaption ?? "", article.imageCaption ?? ""],
        ["Dátum poslednej aktualizácie", "date", args.before.contentUpdatedAt?.slice(0, 10) ?? "", article.contentUpdatedAt?.slice(0, 10) ?? ""],
        ["Zobraziť aktualizáciu", "checkbox", String(Boolean(args.before.showUpdated)), String(Boolean(article.showUpdated))],
      ] as const;
      for(const [name,type,beforeValue,afterValue] of preimages){
        if(!scope.properties.includes(name))continue;
        const actual=notionEditorialPropertyText(page.properties?.[name],type);
        if(actual!==beforeValue&&actual!==afterValue)throw Error("NOTION_ARTICLE_METADATA_CONFLICT");
      }
    }
    if(scope?.properties.includes("Témy článku")){
      const remote=notionTopicNames(page),before=recoverUnacknowledged?decodeArticleSeoReceipt(mapping.content_hash).topicNames:articleTopicNames(args.before!),after=articleTopicNames(article);
      if(remote===undefined||(JSON.stringify(remote)!==JSON.stringify(before)&&JSON.stringify(remote)!==JSON.stringify(after)))throw Error("NOTION_ARTICLE_TOPIC_CONFLICT");
    }
    const bodyProjection=scope?.body?stagedNativeArticleProjection(editorProjection):editorProjection;
    const manifestBefore=recoverUnacknowledged?{...args.before!,blocks:current.blocks??[]}:args.before!;
    const manifestPlan=!pilot&&scope?.body?planStagedArticleManifest(manifestBefore,article,remoteBlocks,current.blocks??[],new Set(decodeArticleSeoReceipt(mapping.content_hash).promoIds??[]),staged):undefined;
    const build=(body:boolean)=>buildNotionEditorialPlan({
      article: bodyProjection, preserveUnchangedChecklist: configuredDraftPilot,
      ...(scope?{scope:{...scope,body},allowNonDraft:true}:{}), remoteBlocks: selected as RemoteArticleBlock[],
      pageProperties: page.properties ?? {}, siteUrl: SITE_URL,
      perex: writeExcerpt ? article.excerpt : undefined,
      seoFields: takePilotSeo(fixtureGroups),
    });
    try{plan=build(scope?.body??true);}catch(error){
      if(pilot||!scope?.body||!(error instanceof Error)||!["UNSUPPORTED_BLOCK_INSERT_DELETE","UNSUPPORTED_BLOCK_REORDER_OR_TYPE","UNSUPPORTED_TABLE_CHANGE"].includes(error.message))throw error;
      const structure=buildEditorialStructure(bodyProjection,selected,remoteBlocks,SITE_URL);
      if(!structure)throw error;
      plan=build(false);plan.structure=structure;
    }
    if(fixtureGroups){ plan.fixtureGroups=fixtureGroups; plan.fixtureTarget=fixtureTarget;
      if (fixturePreviousHero) plan.fixturePreviousHero=fixturePreviousHero;
      if (fixtureGroups.includes("sources")) {
        const desired=await readAdminSources(article);
        const sourcePlan=sourceFixture && desired && sourceFixture.planFixtureSourceBlocks(remoteBlocks,desired,notionEditorialBlockShape);
        if (scope?.body && (!configuredDraftPilot || !sourcePlan))
          throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_STRUCTURE_UNSUPPORTED");
        if (sourcePlan) {
          plan.fixtureSourceIds=sourcePlan.scope;
          plan.fixtureSourceSnapshots=Object.fromEntries(remoteBlocks.filter(block=>sourcePlan.scope.includes(block.id))
            .map(block=>[block.id,notionEditorialBlockShape(block)]));
          plan.blocks.push(...sourcePlan.ops);
        } else {
          const append = sourceFixture && sourceFixture.planFixtureSourceAppend(remoteBlocks, desired, buildEditorialAppend, notionEditorialBlockShape);
          if (!append || fixtureGroups.length !== 1)
            throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_STRUCTURE_UNSUPPORTED");
          plan.structure = append;
        }
      }
      if (fixtureGroups.includes("heroDisplay")) {
        if (!outgoingDisplay) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_ADMIN_UNVERIFIED");
        for (const [name,selection] of Object.entries(await proveDisplayOptions(outgoingDisplay)))
          if (Object.hasOwn(plan.properties,name)) plan.properties[name] = {select:selection};
      }
      if (fixtureTopics) {
        if (!Object.hasOwn(plan.properties, topicsProperty)) throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_PLAN_UNVERIFIED");
        plan.fixtureTopics = fixtureTopics;
        plan.properties[topicsProperty] = { multi_select: fixtureTopics.desired.map(({ id }) => ({ id })) };
      }
    }
    if(scope)plan.scope=scope;
    plan.pageGuard = stableGuard(pageGuard(page))!;
    if(manifestPlan)Object.assign(plan,manifestPlan);
    if(scope?.body&&!plan.structure)plan.otherBlocks=JSON.stringify(remoteBlocks.filter(block=>
      !selected.some(item=>item.id===block.id)&&!plan.fixtureSourceIds?.includes(block.id)));
    if(scope){plan.scope=scope;plan.untouchedProperties=stableGuard(untouchedProperties(page,scope.properties));if(!scope.body)plan.untouchedBlocks=JSON.stringify(remoteBlocks.filter(block=>!plan.fixtureSourceIds?.includes(block.id)));}
    plan.fullBlockOrder = remoteBlocks.map((block) => block.id + ":" + block.type);
    const changed = Boolean(plan.structure||plan.manifest||plan.manifestCreate)||plan.blocks.length > 0 || Object.keys(plan.properties).length > 0;
    if (!changed){
      if(pilot)throw Error("NOTION_ARTICLE_FIXTURE_NO_TRANSPORT");
      if(staged){
        // A completed SEO/placement-only save can acknowledge the editor revision
        // only after the same verified source hash and scoped no-op checks.
        await assertCurrentDraft();
        const now=new Date().toISOString();
        const prior=decodeArticleSeoReceipt(mapping.content_hash);
        const promoIds=scope?.body?(article.blocks??[]).filter(localPromo).map(block=>block.id):prior.promoIds;
        const topicNames=scope?.properties.includes("Témy článku")?articleTopicNames(article):prior.topicNames;
        const confirmed=encodeArticleSeoReceipt(currentContentHash,page,promoIds,topicNames,prior.agreedEditorial);
        const receipt=await args.database.prepare("UPDATE article_notion_sync SET content_hash=?,last_synced_at=?,updated_at=? WHERE notion_page_id=? AND article_id=? AND content_hash=? AND EXISTS(SELECT 1 FROM managed_articles WHERE id=? AND status=? AND updated_at=?) AND NOT EXISTS(SELECT 1 FROM article_notion_editorial_outbox WHERE article_id=?)").bind(confirmed,now,now,page.id,article.id,mapping.content_hash,article.id,article.status,article.updatedAt,article.id).run();
        if(receipt.meta?.changes!==1)throw Error("NOTION_EDITORIAL_MAPPING_CONFLICT");
        await updateNotionSyncState(args.bindings,page.id,{state:"Synchronizované",articleId:article.id,syncedAt:now});
      }
      return { linked: true, updated: false, reason: "unchanged" };
    }
    const now = new Date().toISOString();
    // INSERT OR IGNORE arbitrates simultaneous retries. The winner's revision
    // and immutable operation preimages are always read back and checked.
    await args.database.prepare(
      "INSERT OR IGNORE INTO article_notion_editorial_outbox " +
      "(notion_page_id, article_id, article_updated_at, base_content_hash, operations_json, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(page.id, article.id, article.updatedAt, mapping.content_hash, JSON.stringify(plan), now, now).run();
    journal = await args.database.prepare(
      "SELECT * FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
    ).bind(mapping.notion_page_id).first<Journal>();
    if (!journal || journal.article_id !== article.id || journal.article_updated_at !== article.updatedAt ||
      journal.base_content_hash !== mapping.content_hash || journal.operations_json !== JSON.stringify(plan)) {
      throw new Error("NOTION_EDITORIAL_OUTBOX_CONFLICT");
    }
  }

  // A CAS claim serializes this application's concurrent workers for this
  // mapping/revision. Expiration permits crash recovery, not Notion atomicity.
  // A live Notion human edit can still race a PATCH and must be disclosed.
  let fixtureCommittedHash: string | undefined;
  const leaseOwner = crypto.randomUUID();
  const leaseLengthMs = 15 * 60 * 1000;
  const claimTime = new Date().toISOString();
  const claim = await args.database.prepare(
    "UPDATE article_notion_editorial_outbox SET lease_owner = ?, lease_until = ? " +
    "WHERE notion_page_id = ? AND article_id = ? AND article_updated_at = ? " +
    "AND (lease_owner IS NULL OR lease_until <= ?)",
  ).bind(leaseOwner, new Date(Date.now() + leaseLengthMs).toISOString(),
    page.id, article.id, article.updatedAt, claimTime).run();
  if (claim.meta?.changes !== 1) throw new Error("NOTION_EDITORIAL_WRITEBACK_BUSY");

  async function renewLease() {
    const now = new Date().toISOString();
    const renewal = await args.database.prepare(
      "UPDATE article_notion_editorial_outbox SET lease_until = ? " +
      "WHERE notion_page_id = ? AND article_id = ? AND article_updated_at = ? " +
      "AND lease_owner = ? AND lease_until > ?",
    ).bind(new Date(Date.now() + leaseLengthMs).toISOString(),
      page.id, article.id, article.updatedAt, leaseOwner, now).run();
    if (renewal.meta?.changes !== 1) throw new Error("NOTION_EDITORIAL_LEASE_LOST");
    if (pilot) {
      const current = await args.database.prepare(
        "SELECT notion_page_id, article_id, content_hash FROM article_notion_sync WHERE article_id = ? LIMIT 1",
      ).bind(article.id).first<{ notion_page_id: string; article_id: number; content_hash: string }>();
      if (current?.notion_page_id !== page.id || current.article_id !== article.id ||
          current.content_hash !== mapping.content_hash && current.content_hash !== fixtureCommittedHash)
        throw Error("NOTION_ARTICLE_FIXTURE_JOURNAL_CONFLICT");
    }
  }
  async function assertOriginalHeroPreserved() {
    if (!pilot || !plan.fixturePreviousHero) return;
    const { key, identity } = plan.fixturePreviousHero;
    if (pilot.canonicalShadowHeroIdentity(key, await args.bindings.BUCKET?.head(key)) !== identity)
      throw Error("NOTION_ARTICLE_FIXTURE_PRIOR_HERO_CHANGED");
  }
  function normalizedManifestBlocks(blocks:NotionBlock[]):NotionBlock[]{
    if(plan.manifestCreate?.ids){
      const created=plan.manifestCreate,ids=created.ids!;
      const tail=blocks.slice(-2);
      if(ids.length!==2||tail[0]?.id!==ids[0]||tail[1]?.id!==ids[1]||blocks.at(-3)?.id!==created.anchor||tail[0]?.type!=="heading_2"||blockText(tail[0])!=="Psipedia bloky"||manifestCodeText(tail[1])!==created.after)throw Error("NOTION_ARTICLE_MANIFEST_VERIFICATION_FAILED");
      blocks=blocks.slice(0,-2);
    }
    if(!plan.manifest)return blocks;
    const current=blocks.filter(block=>block.id===plan.manifest!.id);
    if(current.length!==1)throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
    const value=manifestCodeText(current[0]);
    if(value!==plan.manifest.before&&value!==plan.manifest.after||manifestCodeGuard(current[0])!==manifestCodeGuard(plan.manifest.original))throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
    return blocks.map(block=>block.id===plan.manifest!.id?plan.manifest!.original as NotionBlock:block);
  }
  function verifySnapshot(blocks: NotionBlock[]) {
    blocks=normalizedManifestBlocks(blocks);
    if(plan.structure){observeEditorialStructure(plan.structure,blocks);return;}
    if (!plan.pageGuard || !Array.isArray(plan.fullBlockOrder) ||
      !Array.isArray(plan.blockSnapshots) || (plan.scope?.body!==false&&plan.blockSnapshots.length === 0)) {
      throw new Error("NOTION_EDITORIAL_JOURNAL_INCOMPATIBLE");
    }
    const identities = blocks.map((block) => block.id + ":" + block.type);
    if (JSON.stringify(identities) !== JSON.stringify(plan.fullBlockOrder)) {
      throw new Error("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
    }
    const ids=plan.fixtureSourceIds;
    if(ids){
      const section=sourceFixture?.readNotionEditorialPublicSources(blocks);
      if(!section||JSON.stringify(section.ids)!==JSON.stringify(ids))throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_STRUCTURE_UNSUPPORTED");
      const ops=new Map(plan.blocks.map(op=>[op.id,op]));
      const allowed=new Set([...ids,...(plan.scope?.body ? plan.blockSnapshots.map(block=>block.id) : [])]);
      if(ops.size!==plan.blocks.length||plan.blocks.some(op=>!allowed.has(op.id)))
        throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_STRUCTURE_UNSUPPORTED");
      for(const block of blocks.filter(block=>ids.includes(block.id))){
        const op=ops.get(block.id);
        const observed=notionEditorialBlockShape(block);
        if(observed!==plan.fixtureSourceSnapshots?.[block.id]&&(!op||observed!==op.after))throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_PREIMAGE_CHANGED");
      }
    }
    if(plan.scope?.body===false){
      if(plan.untouchedBlocks!==JSON.stringify(blocks.filter(block=>!ids?.includes(block.id))))
        throw Error("NOTION_EDITORIAL_BLOCK_CONFLICT");
      return;
    }
    const selected = selectNotionArticleBodyBlocks(withoutPilotSources(blocks),
      hasCompletePublicPhotoCredit(editorProjection.imageCredit, editorProjection.imageCreditUrl));
    if(plan.otherBlocks!==undefined&&plan.otherBlocks!==JSON.stringify(blocks.filter(block=>
      !selected.some(item=>item.id===block.id)&&!ids?.includes(block.id))))throw Error("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
    if (selected.length !== plan.blockSnapshots.length) {
      throw new Error("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
    }
    const targets = new Map(plan.blocks.map((op) => [op.id, op.after]));
    for (let i = 0; i < selected.length; i++) {
      const snapshot = plan.blockSnapshots[i];
      const block = selected[i];
      if (block.id !== snapshot.id || block.type !== snapshot.type) {
        throw new Error("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
      }
      const actual = notionEditorialBlockShape(block as RemoteArticleBlock);
      if (actual !== snapshot.before && actual !== targets.get(block.id)) {
        throw new Error("NOTION_EDITORIAL_BLOCK_CONFLICT");
      }
    }
  }
  try {
  await assertCurrentDraft();
  // Read every current property before patching. Unknown values are human
  // changes or schema drift, not permission to force our own last writer.
  const latest = await notionRequest<NotionPage>(
    args.bindings, "/pages/" + encodeURIComponent(mapping.notion_page_id),
  );
  assertPilotPage(latest);
  if (!matchesEditorialIdentity(latest)) throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  if (stableGuard(pageGuard(latest)) !== stableGuard(plan.pageGuard)) throw new Error("NOTION_EDITORIAL_METADATA_CONFLICT");
  if (!approveEditorialPage(latest)) throw new Error("NOTION_EDITORIAL_STATUS_CONFLICT");
  if(plan.scope&&stableGuard(plan.untouchedProperties)!==stableGuard(untouchedProperties(latest,plan.scope.properties)))throw Error("NOTION_EDITORIAL_PROPERTY_CONFLICT");
  if (pilot && plan.fixtureGroups?.includes("topics")) {
    const witness = plan.fixtureTopics;
    if (!witness || JSON.stringify(plan.properties[topicsProperty]) !==
        JSON.stringify({ multi_select: witness.desired.map(({ id }) => ({ id })) }))
      throw Error("NOTION_ARTICLE_FIXTURE_TOPIC_PLAN_UNVERIFIED");
    await proveFixtureTopics(latest, article, witness);
  }
  // Inspect every planned block before the FIRST mutating request. A
  // conflict discovered in a later block must not first modify SEO fields
  // or earlier blocks. The per-block GET below still checks the latest
  // preimage immediately before each actual PATCH.
  const preflightBlocks = await getPageBlocks(args.bindings, page.id, Boolean(pilot));
  verifySnapshot(preflightBlocks);
  if (pilot) {
    await assertOriginalHeroPreserved();
    const proof = await observePilot(article, latest, preflightBlocks);
    if (plan.fixtureGroups?.includes("sources") && proof.admin.sources !== plan.fixtureTarget?.sources)
      throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_PREIMAGE_CHANGED");
    if (plan.fixtureGroups?.includes("heroDisplay")) {
      const target=plan.fixtureTarget?.heroDisplay, agreed=baseReceipt?.agreedEditorial?.heroDisplay;
      if (!outgoingDisplay || proof.admin.heroDisplay !== target ||
          (proof.notion.heroDisplay !== agreed && proof.notion.heroDisplay !== target))
        throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_PREIMAGE_CHANGED");
      const selections=await proveDisplayOptions(outgoingDisplay);
      for (const [name,selection] of Object.entries(selections))
        if (Object.hasOwn(plan.properties,name) && JSON.stringify(plan.properties[name]) !== JSON.stringify({select:selection}))
          throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_SCHEMA_UNVERIFIED");
    }
    if (plan.fixtureGroups?.includes("relatedBreeds")) {
      const target = plan.fixtureTarget?.relatedBreeds, agreed = baseReceipt?.agreedEditorial?.relatedBreeds;
      if (proof.admin.relatedBreeds !== target || (proof.notion.relatedBreeds !== agreed && proof.notion.relatedBreeds !== target))
        throw Error("NOTION_ARTICLE_FIXTURE_BREED_PREIMAGE_CHANGED");
    }
    if (plan.fixtureGroups?.includes("author")) {
      const target = plan.fixtureTarget?.author, agreed = baseReceipt?.agreedEditorial?.author;
      if (proof.admin.author !== target || (proof.notion.author !== agreed && proof.notion.author !== target))
        throw Error("NOTION_ARTICLE_FIXTURE_AUTHOR_PREIMAGE_CHANGED");
    }
    if (plan.fixtureGroups?.includes("ogImage")) {
      const target = plan.fixtureTarget?.ogImage, agreed = baseReceipt?.agreedEditorial?.ogImage;
      if (proof.admin.ogImage !== target || (proof.notion.ogImage !== agreed && proof.notion.ogImage !== target))
        throw Error("NOTION_ARTICLE_FIXTURE_OG_PREIMAGE_CHANGED");
    }
  }
  const preflightById = new Map(preflightBlocks.map((block, index) => [block.id, { block, index }]));
  if (preflightById.size !== preflightBlocks.length) {
    throw new Error("NOTION_EDITORIAL_BLOCK_IDENTITY_CONFLICT");
  }
  let lastPlannedIndex = -1;
  for (const op of plan.blocks) {
    const current = preflightById.get(op.id);
    if (!current || current.block.type !== op.type) {
      throw new Error("NOTION_EDITORIAL_BLOCK_IDENTITY_CONFLICT");
    }
    if (current.index <= lastPlannedIndex) {
      throw new Error("NOTION_EDITORIAL_BLOCK_ORDER_CONFLICT");
    }
    lastPlannedIndex = current.index;
    const fingerprint = notionEditorialBlockShape(current.block);
    if (fingerprint !== op.before && fingerprint !== op.after) {
      throw new Error("NOTION_EDITORIAL_BLOCK_CONFLICT");
    }
  }
  const fields: Record<string, unknown> = {};
  for (const [name, expected] of Object.entries(plan.propertyAfter)) {
    const type = name === "Dátum poslednej aktualizácie" ? "date" : name === "Zobraziť aktualizáciu" ? "checkbox"
      : plan.fixtureGroups?.includes("noindex") && name === SEO.noindex.name ? "checkbox"
      : plan.fixtureGroups?.includes("heroDisplay") && displayCellNames.some(key=>key===name)
        ? name.endsWith(" - režim") ? "select" : "number"
      : plan.fixtureGroups?.includes("relatedBreeds") && name === breedRelationProperty ? "relation"
      : plan.fixtureGroups?.includes("author") && name === authorProperties[0] ? "number"
      : plan.fixtureGroups?.includes("ogImage") && name === SEO.ogImageUrl.name ? "url"
      : plan.fixtureGroups?.includes("canonicalOverride") && name === SEO.canonicalUrl.name ? "url"
      : name === "Titulný obrázok" ? "files" : name === "Témy článku" ? "multi_select" : name === "Názov" ? "title" : name === "Hlavný obrázok URL" ||
      name === "Zdroj obrázka" ? "url" : "rich_text";
    if (!Object.hasOwn(latest.properties ?? {}, name)) throw new Error("NOTION_SCHEMA_CHANGED");
    const value = notionEditorialPropertyText(latest.properties?.[name], type);
    if (value === expected) continue;
    if (value !== plan.propertyBefore[name]) throw new Error("NOTION_EDITORIAL_PROPERTY_CONFLICT");
    if (!Object.hasOwn(plan.properties, name)) throw new Error("NOTION_EDITORIAL_PROPERTY_CONFLICT");
    fields[name === topicsProperty && plan.fixtureTopics ? plan.fixtureTopics.propertyId : name] = plan.properties[name];
  }
  // Before the FIRST content mutation, replace any stale previous
  // "Synchronizované" receipt. A partial operation must visibly remain
  // unsynchronized; "Chyba" is an existing Notion select value, unlike an
  // unverified new pending option. Never write a success receipt on failure.
  await assertCurrentDraft();
  await renewLease();
  await updateNotionSyncState(args.bindings, page.id, {
    state: "Chyba", error: "EDITORIAL_WRITEBACK_PENDING",
  });
  if (Object.keys(fields).length) {
    await assertCurrentDraft();
    await renewLease();
    await notionRequest(args.bindings, "/pages/" + encodeURIComponent(page.id), {
      method: "PATCH", body: JSON.stringify({ properties: fields }),
    });
  }
  const persistProgress=async()=>{
      await assertCurrentDraft();await renewLease();
      const stored=await args.database.prepare("UPDATE article_notion_editorial_outbox SET operations_json=?,updated_at=? WHERE notion_page_id=? AND article_id=? AND article_updated_at=? AND lease_owner=?").bind(JSON.stringify(plan),new Date().toISOString(),page.id,article.id,article.updatedAt,leaseOwner).run();
      if(stored.meta?.changes!==1)throw Error("NOTION_EDITORIAL_LEASE_LOST");
      journal!.operations_json = JSON.stringify(plan);
  };
  if(plan.structure){
    const structure=plan.structure;
    const readStructure=async()=>{
      await assertCurrentDraft();
      const freshPage=await notionRequest<NotionPage>(args.bindings,"/pages/"+encodeURIComponent(page.id));
      if(!matchesEditorialIdentity(freshPage)||stableGuard(pageGuard(freshPage))!==stableGuard(plan.pageGuard)||stableGuard(plan.untouchedProperties)!==stableGuard(untouchedProperties(freshPage,plan.scope!.properties)))throw Error("NOTION_EDITORIAL_METADATA_CONFLICT");
      return observeEditorialStructure(structure,normalizedManifestBlocks(await getPageBlocks(args.bindings,page.id,Boolean(pilot))));
    };
    let progress=await readStructure();
    if(structure.insert.length&&!structure.insertedIds?.length){
      if(structure.appendStarted)throw Error("NOTION_EDITORIAL_APPEND_UNCERTAIN");
      const anchor=structure.remove.at(-1)?.id??structure.prefix.at(-1)?.id;
      if(!anchor)throw Error("NOTION_EDITORIAL_STRUCTURE_LIMIT");
      structure.appendStarted=true;await persistProgress();
      // Append is not idempotent. Never retry an unknown HTTP outcome.
      const result=await notionSharedRequest<NotionBlocksResponse>(args.bindings,"/blocks/"+encodeURIComponent(page.id)+"/children",{method:"PATCH",body:JSON.stringify({after:anchor,children:structure.insert.map(item=>item.payload)})},{retryTransient:false});
      structure.insertedIds=editorialInsertionIds(structure,result.results??[]);
      if (sourceFixture && plan.fixtureGroups?.length === 1 && plan.fixtureGroups[0] === "sources" && !structure.remove.length) {
        const last = result.results?.at(-1);
        const version = sourceFixture.sourceAppendVersion(last);
        if (last && version) plan.fixtureSourceAppendResponse = { id: last.id, version };
      }
      await persistProgress();progress=await readStructure();
    }
    for(const id of progress.remaining){
      const current=await readStructure();
      if(!current.remaining.includes(id))continue;
      if(current.remaining[0]!==id)throw Error("NOTION_EDITORIAL_STRUCTURE_CONFLICT");
      structure.deleteStartedIds=[...new Set([...(structure.deleteStartedIds??[]),id])];await persistProgress();
      await notionSharedRequest(args.bindings,"/blocks/"+encodeURIComponent(id),{method:"DELETE"},{retryTransient:false});
    }
    if(!(await readStructure()).complete)throw Error("NOTION_EDITORIAL_VERIFICATION_FAILED");
  }
  for (const op of plan.blocks) {
    await assertCurrentDraft();
    const remote = await notionRequest<RemoteArticleBlock>(
      args.bindings, "/blocks/" + encodeURIComponent(op.id),
    );
    if (remote.id !== op.id || remote.type !== op.type) throw new Error("NOTION_EDITORIAL_BLOCK_IDENTITY_CONFLICT");
    const actual = notionEditorialBlockShape(remote);
    if (actual === op.after) continue;
    if (actual !== op.before) throw new Error("NOTION_EDITORIAL_BLOCK_CONFLICT");
    await assertCurrentDraft();
    await renewLease();
    await notionRequest(args.bindings, "/blocks/" + encodeURIComponent(op.id), {
      method: "PATCH", body: JSON.stringify(op.payload),
    });
  }

  if(plan.manifestCreate){
    await assertCurrentDraft();
    const fresh=await getPageBlocks(args.bindings,page.id);verifySnapshot(fresh);
    const created=plan.manifestCreate;
    if(!created.ids){
      if(created.started)throw Error("NOTION_EDITORIAL_APPEND_UNCERTAIN");
      const anchor=fresh.at(-1)?.id;
      if(!anchor)throw Error("NOTION_ARTICLE_MANIFEST_SECTION_REQUIRED");
      created.anchor=anchor;created.started=true;await persistProgress();
      const rich_text=manifestRichText(created.after);
      const children=[{object:"block",type:"heading_2",heading_2:{rich_text:[{type:"text",text:{content:"Psipedia bloky"}}]}},{object:"block",type:"code",code:{language:"json",rich_text}}];
      const result=await notionSharedRequest<NotionBlocksResponse>(args.bindings,"/blocks/"+encodeURIComponent(page.id)+"/children",{method:"PATCH",body:JSON.stringify({after:anchor,children})},{retryTransient:false});
      const ids=result.results?.map(block=>block.id)??[];
      if(ids.length!==2||new Set(ids).size!==2||ids.some(id=>!id||fresh.some(block=>block.id===id)))throw Error("NOTION_EDITORIAL_APPEND_UNCERTAIN");
      created.ids=ids;await persistProgress();verifySnapshot(await getPageBlocks(args.bindings,page.id));
    }
  }
  if(plan.manifest){
    await assertCurrentDraft();
    const fresh=await getPageBlocks(args.bindings,page.id);verifySnapshot(fresh);
    const current=fresh.find(block=>block.id===plan.manifest!.id)!;
    if(manifestCodeText(current)!==plan.manifest.after){
      await renewLease();
      const rich_text=manifestRichText(plan.manifest.after);
      await notionRequest(args.bindings,"/blocks/"+encodeURIComponent(current.id),{method:"PATCH",body:JSON.stringify({code:{rich_text,language:blockPayload(current)?.language}})});
    }
  }
  await assertCurrentDraft();
  const verifiedPage = await notionRequest<NotionPage>(
    args.bindings, "/pages/" + encodeURIComponent(page.id),
  );
  assertPilotPage(verifiedPage);
  if (!matchesEditorialIdentity(verifiedPage)) throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  if (stableGuard(pageGuard(verifiedPage)) !== stableGuard(plan.pageGuard)) throw new Error("NOTION_EDITORIAL_METADATA_CONFLICT");
  if (!approveEditorialPage(verifiedPage)) throw new Error("NOTION_EDITORIAL_STATUS_CONFLICT");
  if(plan.scope&&stableGuard(plan.untouchedProperties)!==stableGuard(untouchedProperties(verifiedPage,plan.scope.properties)))throw Error("NOTION_EDITORIAL_PROPERTY_CONFLICT");
  const verifiedBlocks = await getPageBlocks(args.bindings, page.id, Boolean(pilot));
  verifySnapshot(verifiedBlocks);
  if(plan.structure&&!observeEditorialStructure(plan.structure,normalizedManifestBlocks(verifiedBlocks)).complete)throw Error("NOTION_EDITORIAL_VERIFICATION_FAILED");
  if(plan.manifest&&manifestCodeText(verifiedBlocks.find(block=>block.id===plan.manifest!.id)!)!==plan.manifest.after)throw Error("NOTION_ARTICLE_MANIFEST_VERIFICATION_FAILED");
  if(plan.manifestCreate&&!plan.manifestCreate.ids)throw Error("NOTION_ARTICLE_MANIFEST_VERIFICATION_FAILED");
  const verifiedProjection=plan.scope?.body&&!plan.structure?stagedNativeArticleProjection(editorProjection):editorProjection;
  const verified = buildNotionEditorialPlan({
    article: verifiedProjection, preserveUnchangedChecklist: configuredDraftPilot, ...(plan.scope?{scope:{...plan.scope,body:plan.structure?false:plan.scope.body},allowNonDraft:staged}:{}), remoteBlocks: selectNotionArticleBodyBlocks(withoutPilotSources(verifiedBlocks),hasCompletePublicPhotoCredit(editorProjection.imageCredit,editorProjection.imageCreditUrl)) as RemoteArticleBlock[],
    pageProperties: verifiedPage.properties ?? {}, siteUrl: SITE_URL,
    seoFields: takePilotSeo(plan.fixtureGroups),
    perex: plan.propertyAfter.Perex,
  });
  if (verified.blocks.length || Object.keys(verified.properties).length) {
    throw new Error("NOTION_EDITORIAL_VERIFICATION_FAILED");
  }
  const newPayload = notionPageToManagedArticleInput(verifiedPage, verifiedBlocks, article,
    decodeArticleSeoReceipt(mapping.content_hash).seo);
  if(plan.scope?.body||plan.manifest||plan.manifestCreate){
    const prose=withoutPilotSources(verifiedBlocks);
    const verifiedBody=prose===verifiedBlocks ? newPayload.blocks :
      convertBodyBlocks(prose,hasCompletePublicPhotoCredit(editorProjection.imageCredit,editorProjection.imageCreditUrl)).blocks;
    if(JSON.stringify(manifestLayout(verifiedBody??[]))!==JSON.stringify(manifestLayout(article.blocks??[],staged?true:undefined)))
      throw Error("NOTION_ARTICLE_MANIFEST_VERIFICATION_FAILED");
  }
  const priorReceipt=decodeArticleSeoReceipt(mapping.content_hash);
  const promoReceipt=staged&&plan.scope?.body?(article.blocks??[]).filter(localPromo).map(block=>block.id):priorReceipt.promoIds;
  const topicReceipt = (staged || plan.fixtureGroups?.includes("topics")) && plan.scope?.properties.includes(topicsProperty)
    ? articleTopicNames(article) : priorReceipt.topicNames;
  const finalHash = await sha256(JSON.stringify({
    payload: { ...newPayload, relatedBreedIds: [] },
    ...notionArticleBreedFingerprint(verifiedPage),
    notionImageSourceUrl: urlProperty(verifiedPage, "Hlavný obrázok URL"),
    ...(notionArticleMainImageSource(verifiedPage).fileIdentity
      ? { notionImageFileIdentity: notionArticleMainImageSource(verifiedPage).fileIdentity } : {}),
    notionImageAlt: richTextProperty(verifiedPage, "Alt text obrázka"),
    notionImageCreditUrl: urlProperty(verifiedPage, "Zdroj obrázka"),
  }));
  let pilotAgreed = priorReceipt.agreedEditorial;
  let sourceAppendWitness = priorReceipt.publicSourceAppend;
  if (pilot && pilotPlanner) {
    const verifiedAdmin = await getManagedArticleById(article.id);
    if (!verifiedAdmin || verifiedAdmin.updatedAt !== article.updatedAt || !plan.fixtureGroups?.length)
      throw Error("ADMIN_ARTICLE_REVISION_CONFLICT");
    if (plan.fixtureTopics) await proveFixtureTopics(verifiedPage, verifiedAdmin, plan.fixtureTopics);
    const observed = await observePilot(verifiedAdmin, verifiedPage, verifiedBlocks);
    const { confirmedEqual } = pilotPlanner.planArticleEditorialSync(
      observed.notion, observed.admin, pilotAgreed ?? {}, plan.fixtureGroups,
    );
    if (plan.fixtureGroups.some(group =>
      !Object.hasOwn(confirmedEqual, group) || confirmedEqual[group] !== plan.fixtureTarget?.[group]))
      throw Error("NOTION_ARTICLE_FIXTURE_READBACK_MISMATCH");
    await assertOriginalHeroPreserved();
    if (sourceFixture && plan.fixtureGroups.includes("sources")) {
      const expected = await readAdminSources(verifiedAdmin);
      sourceAppendWitness = plan.fixtureSourceAppendResponse && expected
        ? await sourceFixture.witnessFixtureSourceAppend({ complete: true, articleId: article.id,
          pageId: verifiedPage.id, blocks: verifiedBlocks, response: plan.fixtureSourceAppendResponse, expected })
        : undefined;
    }
    pilotAgreed = { ...pilotAgreed, ...confirmedEqual };
  }
  await assertCurrentDraft();
  await renewLease();
  const finalReceipt = encodeArticleSeoReceipt(finalHash, verifiedPage,promoReceipt,topicReceipt,pilotAgreed,sourceAppendWitness);
  if (pilot && mapping.content_hash !== journal!.base_content_hash && mapping.content_hash !== finalReceipt)
    throw Error("NOTION_ARTICLE_FIXTURE_JOURNAL_CONFLICT");
  const dbUpdate = await args.database.prepare(
    "UPDATE article_notion_sync SET content_hash = ?, notion_last_edited_time = ?, last_synced_at = ?, " +
    "updated_at = ? WHERE notion_page_id = ? AND article_id = ? AND content_hash IN (?, ?)" +
    (pilot ? " AND EXISTS (SELECT 1 FROM managed_articles WHERE id = ? AND status = 'draft' AND published_at IS NULL AND updated_at = ?)" +
      " AND EXISTS (SELECT 1 FROM article_notion_editorial_outbox WHERE notion_page_id = ? AND article_id = ? AND article_updated_at = ? AND base_content_hash = ? AND operations_json = ? AND lease_owner = ? AND lease_until > ?)" : "") +
    (plan.fixtureTopics && topicFixture ? " AND (" + topicFixture.editorialTopicAssignmentQuery + ") = ?" : ""),
  ).bind(finalReceipt,
    verifiedPage.last_edited_time ?? null, new Date().toISOString(),
    new Date().toISOString(), page.id, article.id,
    journal!.base_content_hash, pilot ? mapping.content_hash :
      encodeArticleSeoReceipt(finalHash, verifiedPage,promoReceipt,topicReceipt,priorReceipt.agreedEditorial),
    ...(pilot ? [article.id,article.updatedAt,page.id,article.id,article.updatedAt,journal!.base_content_hash,journal!.operations_json,leaseOwner,new Date().toISOString()] : []),
    ...(plan.fixtureTopics && topicFixture ? [article.id, plan.fixtureTopics.admin] : [])).run();
  if (dbUpdate.meta?.changes !== 1) throw new Error("NOTION_EDITORIAL_MAPPING_CONFLICT");
  if (pilot) fixtureCommittedHash = finalReceipt;
  await renewLease();
  await updateNotionSyncState(args.bindings, page.id, {
    state: "Synchronizované", articleId: article.id, syncedAt: new Date().toISOString(),
  });
  await renewLease();
  const deleted = await args.database.prepare(
    "DELETE FROM article_notion_editorial_outbox WHERE notion_page_id = ? AND article_id = ? AND article_updated_at = ? AND lease_owner = ?",
  ).bind(page.id, article.id, article.updatedAt, leaseOwner).run();
  if (deleted.meta?.changes !== 1) throw new Error("NOTION_EDITORIAL_LEASE_LOST");
  return { linked: true, updated: true };
  } catch(error){
    if(staged&&error instanceof Error){
      // Report the failure only while this revision still owns its claim and
      // the remote identity is still valid. Never overwrite a newer receipt.
      try{
        await assertCurrentDraft();
        await renewLease();
        const remote=await notionRequest<NotionPage>(args.bindings,"/pages/"+encodeURIComponent(page.id));
        if(matchesEditorialIdentity(remote)){
          const code=/^NOTION_[A-Z0-9_]+$/.test(error.message)?error.message:"EDITORIAL_WRITEBACK_FAILED";
          await updateNotionSyncState(args.bindings,page.id,{state:"Chyba",error:code});
        }
      }catch{/* Preserve the original error if status cannot safely be updated. */}
      const http=/^Notion API (\d{3}):/.exec(error.message);if(http)throw Error("NOTION_ARTICLE_HTTP_"+http[1]);
    }
    throw error;
  } finally {
    // Failure retains immutable operations and preimages, but releases the
    // claim for safe immediate retry. A crash is recovered by lease expiry.
    try {
      await args.database.prepare(
        "UPDATE article_notion_editorial_outbox SET lease_owner = NULL, lease_until = NULL " +
        "WHERE notion_page_id = ? AND article_id = ? AND lease_owner = ?",
      ).bind(page.id, article.id, leaseOwner).run();
    } catch {
      // Preserve the original conflict/Notion error without exposing content.
    }
  }
}

/** The existing manifest is the lossless representation of special article
 * blocks, not a second database model. The positional directive references
 * the native canonical block index; legacy heading anchors remain readable. */
function manifestOwned(block:ArticleBlock){
  // Native Notion cannot represent arbitrary editor layout/typography.
  // Route the complete canonical block through the lossless manifest instead
  // of refusing a valid Admin save or silently stripping its styling.
  if("richText" in block&&block.richText){
    if(block.type==="h2"||block.type==="h3")return true;
    if(block.richText.content.some(node=>
      ("textAlign" in node||"lineHeight" in node||"indent" in node)||
      ("content" in node&&node.content.some(item=>item.type==="text"&&
        item.marks?.some(mark=>!["bold","italic","underline","link"].includes(mark.type))))
    ))return true;
  }
  if(block.type==="image"&&(block.widthPercent||block.alignment))return true;
  if(block.type==="embed"&&block.title&&block.caption&&block.title!==block.caption)return true;
  // The existing manifest can preserve a whole canonical rich-text block
  // without flattening paragraphs, headings, alignment or an empty document.
  if(block.type==="text"&&((block.richText&&
    (block.richText.content.length!==1||block.richText.content[0]?.type!=="paragraph"))||
    !block.content.trim()||Boolean(block.alignment&&block.alignment!=="left")))return true;
  // Native Notion image captions cannot encode separate ALT, credit, size
  // and owned media identity. The existing manifest can preserve them exactly.
  if(block.type==="image"&&!block.id.startsWith("notion-")&&(block.imageKey||block.credit||block.size==="wide"||block.alt!==(block.caption??"")))return true;
  if(block.type==="quote"&&(block.attribution||block.richText&&
    (block.richText.content.length!==1||block.richText.content[0]?.type!=="blockquote")))return true;
  if((block.type==="tip"||block.type==="warning")&&block.richText&&
    (block.richText.content.length!==1||block.richText.content[0]?.type!=="callout"))return true;
  return block.id.startsWith("notion-manifest-")||["cta","source","related","gallery"].includes(block.type);
}
function localPromo(block:ArticleBlock){return (block.type==="psipedia-promo"||block.type==="breed-banner")&&!block.id.startsWith("notion-");}
function stagedNativeArticleProjection(article:Parameters<typeof buildNotionEditorialPlan>[0]["article"]){
  return {...article,blocks:article.blocks.filter(block=>!manifestOwned(block)&&!localPromo(block))};
}
function manifestCodeText(block:RemoteArticleBlock){
  if(!block||block.type!=="code"||block.has_children)throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
  const body=blockPayload(block as NotionBlock),rich=body?.rich_text;
  if(!["json","javascript","plain text"].includes(String(body?.language))||!Array.isArray(rich)||rich.some(node=>!node||node.type!=="text"||typeof node.plain_text!=="string"||node.href||node.text?.link||Object.entries(node.annotations??{}).some(([key,value])=>key==="color"?value!=="default":value===true)))throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
  return rich.map(node=>node.plain_text).join("");
}
function manifestCodeGuard(block:RemoteArticleBlock){
  const body=blockPayload(block as NotionBlock);
  const {rich_text,...rest}=body??{};
  return JSON.stringify([block.id,block.type,block.has_children===true,rest]);
}
function manifestComparable(block:ArticleBlock){
  const {id,...content}=block;
  return content;
}
function manifestLayout(blocks:readonly ArticleBlock[],mirroredPromos?:ReadonlySet<string>|true){
  let index=0;const result:Array<ReturnType<typeof manifestComparable>&{beforeBlockIndex:number}>=[];
  for(const block of blocks){
    if(localPromo(block)&&mirroredPromos!==true&&!mirroredPromos?.has(block.id))continue;
    if(manifestOwned(block)||localPromo(block))result.push({...manifestComparable(block),beforeBlockIndex:index});
    else index++;
  }
  return result;
}
function manifestRichText(value:string){
  const chars=Array.from(value),rich=[];for(let i=0;i<chars.length;i+=900)rich.push({type:"text",text:{content:chars.slice(i,i+900).join("")}});
  if(rich.length>100)throw Error("NOTION_ARTICLE_MANIFEST_LIMIT");return rich;
}
function planStagedArticleManifest(before:ManagedArticle,after:ManagedArticle,remote:NotionBlock[],canonicalRemote:ArticleBlock[],mirroredPromos?:ReadonlySet<string>,includeLocalPromos=false):Pick<NotionEditorialPlan,"manifest"|"manifestCreate">|undefined{
  const old=manifestLayout(before.blocks??[],mirroredPromos),next=manifestLayout(after.blocks??[],includeLocalPromos?true:undefined);
  // Historical local-only promos are excluded from the remote preimage.
  // The next V3 body edit exports them once, alongside other manifest blocks.
  const remoteLayout=manifestLayout(canonicalRemote);
  // Do not overwrite a separately edited manifest, even if another field is
  // the cause of this Admin save. Compare content and native position.
  if(JSON.stringify(remoteLayout)!==JSON.stringify(old))throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
  if(JSON.stringify(old)===JSON.stringify(next))return undefined;
  const headings=remote.filter(block=>block.type==="heading_2"&&isAdminManifestHeading(blockText(block)));
  if(headings.length>1||next.length>100)throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
  // Validate every new element through the same import normalizer. Never
  // encode an invalid item that the importer would silently discard.
  const normalized=next.map((item,index)=>{
    const {beforeBlockIndex,...content}=item;
    const [block]=normalizeArticleBlocks([{...content,id:"verify-"+index}]);
    if(!block||JSON.stringify(manifestComparable(block))!==JSON.stringify(content))throw Error("NOTION_ARTICLE_MANIFEST_BLOCK_INVALID");
    return item;
  });
  const desired=JSON.stringify(normalized);
  if(Array.from(desired).length>90000)throw Error("NOTION_ARTICLE_MANIFEST_LIMIT");
  if(!headings.length){if(old.length)throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");return {manifestCreate:{after:desired}};}
  const start=remote.indexOf(headings[0]),end=remote.findIndex((block,index)=>index>start&&block.type==="heading_2");
  const candidates=remote.slice(start+1,end<0?undefined:end).filter(block=>block.type==="code");
  if(candidates.length!==1)throw Error("NOTION_ARTICLE_MANIFEST_CONFLICT");
  const original=candidates[0],raw=manifestCodeText(original);
  return {manifest:{id:original.id,original,before:raw,after:desired}};
}
/** The unique article mapping also provides a durable first-copy reservation.
 * A first-copy: prefix is NOT a remote ID. An ambiguous POST is never replayed. */
export async function ensureFirstArticleNotionCopy(args:{database:D1Database;bindings:NotionSyncBindings;article:ManagedArticle}):Promise<{linked:boolean;updated:boolean;reason?:string}>{
  const {database:db,bindings,article}=args;
  if(!articleEditorTransportEnabled(bindings)||(bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false" || !flagEnabled(bindings.NOTION_ARTICLE_SYNC_ENABLED)||!flagEnabled(bindings.NOTION_ARTICLE_CONTENT_WRITEBACK_ENABLED))return {linked:false,updated:false,reason:"disabled"};
  if(!articleEditorialWritebackEligible(bindings,article.status))return {linked:false,updated:false,reason:"not-editable"};
  const sourceId=bindings.NOTION_ARTICLES_DATA_SOURCE_ID?.trim();
  if(!sourceId)throw Error("NOTION_ARTICLE_SOURCE_MISSING");
  const mapping=()=>db.prepare("SELECT notion_page_id,content_hash FROM article_notion_sync WHERE article_id=? LIMIT 1").bind(article.id).first<{notion_page_id:string;content_hash:string}>();
  const pendingId="first-copy:"+article.id;
  const existing=await mapping();
  if(existing&&existing.notion_page_id!==pendingId)return {linked:true,updated:false,reason:"already-linked"};
  const eligible=()=>db.prepare("SELECT updated_at FROM managed_articles a WHERE id=? AND updated_at=? AND status=? AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='articles' AND record_id=a.id)").bind(article.id,article.updatedAt,article.status).first<{updated_at:string}>();
  if(!await eligible())throw Error("ADMIN_ARTICLE_REVISION_CONFLICT");
  if(!article.title.trim()||article.intro.trim().length<20||article.excerpt.trim().length<20||!(article.blocks??[]).length)throw Error("NOTION_ARTICLE_FIRST_COPY_INCOMPLETE");
  const placement=notionArticleBreedPlacement({...article,portalSubpage:article.portalSection==="novinky"?article.newsCategory:article.portalSubpage});
  if(!placement)throw Error("NOTION_ARTICLE_CATEGORY_DESTINATION_UNSUPPORTED");
  const source=await notionRequest<{properties?:Record<string,{type?:string;select?:{options?:{name:string}[]}}> }>(bindings,"/data_sources/"+encodeURIComponent(sourceId));
  const props:Record<string,unknown>={};
  function property(name:string,type:string,value:unknown){
    const schema=source.properties?.[name];
    if(schema?.type!==type)throw Error("NOTION_ARTICLE_FIRST_COPY_SCHEMA_MISMATCH");
    if(type==="select"&&typeof value==="string"&&!schema.select?.options?.some(option=>option.name===value))throw Error("NOTION_ARTICLE_FIRST_COPY_SELECT_MISMATCH");
    if(type==="rich_text"||type==="title"){
      if(typeof value!=="string")throw Error("NOTION_ARTICLE_FIRST_COPY_PROPERTY_INVALID");
      const chars=Array.from(value),items=[];for(let i=0;i<chars.length;i+=900)items.push({type:"text",text:{content:chars.slice(i,i+900).join("")}});
      if(items.length>=25)throw Error("NOTION_ARTICLE_FIRST_COPY_PROPERTY_LIMIT");
      props[name]={[type]:items};
    }else props[name]={[type]:type==="select"?(value?{name:value}:null):type==="date"?(value?{start:value}:null):value};
  }
  const absolute=(value:string|null|undefined)=>value?value.startsWith("/")?SITE_URL+value:value:null;
  property("Názov","title",article.title);property("Slug","rich_text",article.slug);
  property("Psipedia ID","rich_text",String(article.id));property("Perex","rich_text",article.excerpt);
  property("Kategória","select",placement.category);property("Podsekcia","select",placement.subsection);
  if(source.properties?.["Sekcia portálu"])property("Sekcia portálu","select",placement.portalSection);
  const type=article.portalSection==="novinky"?"Aktuálna novinka":article.portalSection==="recenzie"?"Recenzia":null;
  if(source.properties?.["Typ obsahu"])property("Typ obsahu","select",type);
  const publicNow=effectiveArticleStatus(article.status,article.publishedAt)==="published";
  property("Stav","select",publicNow?"Publikované":"Ready");property("Odoslať na Psipedia","checkbox",true);
  property("Hlavný obrázok URL","url",absolute(article.image));
  property("Alt text obrázka","rich_text",article.imageAlt??"");property("Zdroj obrázka","url",article.imageCreditUrl??null);
  property("Kredit fotografie","rich_text",article.imageCredit??"");property("Popis na sociálne siete","rich_text",article.socialCaption??"");
  const seo=article.seo;
  const values:Record<ArticleNotionSeoKey,string|boolean|null>={seoTitle:seo?.title??"",metaDescription:seo?.description??"",focusKeyword:seo?.focusKeyword??"",canonicalUrl:seo?.canonicalUrl||null,noindex:seo?.noindex??false,ogTitle:seo?.ogTitle??"",ogDescription:seo?.ogDescription??"",ogImageUrl:absolute(seo?.ogImage)};
  for(const [key,definition] of Object.entries(SEO))property(definition.name,definition.type,values[key as ArticleNotionSeoKey]);
  if(source.properties?.["Témy článku"]){
    const names=articleTopicNames(article);
    if(names.length>=25||names.some(name=>!name.trim()||name.includes(",")))throw Error("NOTION_ARTICLE_TOPIC_LABEL_INVALID");
    property("Témy článku","multi_select",names.map(name=>({name})));
  }else if(articleTopicNames(article).length)throw Error("NOTION_ARTICLE_TOPIC_SCHEMA_MISMATCH");
  const relations=await articleBreedWorkcopyPageIds(db,bindings,article.relatedBreedIds??[]);
  if(relations.length>=25)throw Error("NOTION_ARTICLE_FIRST_COPY_RELATION_LIMIT");
  property("Prepojené plemená","relation",relations.map(id=>({id})));
  if(publicNow){
    if(!article.publishedAt||!Number.isFinite(Date.parse(article.publishedAt)))throw Error("NOTION_ARTICLE_FIRST_COPY_PUBLICATION_DATE");
    property("Dátum publikácie","date",article.publishedAt);property("URL Psipedia","url",SITE_URL+articleHref(article));
  }
  property("Sync stav","select","Chyba");property("Sync chyba","rich_text","ARTICLE_FIRST_COPY_PENDING");
  const body=articleFirstCopyBody(stagedNativeArticleProjection({...article,blocks:article.blocks??[],seoTitle:seo?.title??"",metaDescription:seo?.description??"",focusKeyword:seo?.focusKeyword??""}),SITE_URL);
  if(body.length<2)throw Error("NOTION_ARTICLE_FIRST_COPY_INCOMPLETE");
  const manifest=manifestLayout(article.blocks??[],true);
  if(manifest.length>100)throw Error("NOTION_ARTICLE_MANIFEST_LIMIT");
  const manifestText=JSON.stringify(manifest);
  const heading=(value:string)=>({object:"block",type:"heading_2",heading_2:{rich_text:[{type:"text",text:{content:value}}]}});
  const children=[heading("Obsah článku"),...body.map(item=>item.payload),...(manifest.length?[heading("Psipedia bloky"),{object:"block",type:"code",code:{language:"json",rich_text:manifestRichText(manifestText)}}]:[])];
  if(children.length>100)throw Error("NOTION_ARTICLE_FIRST_COPY_BLOCK_LIMIT");
  const query=async()=>{
    const result=await notionRequest<NotionQueryResponse>(bindings,"/data_sources/"+encodeURIComponent(sourceId)+"/query",{method:"POST",body:JSON.stringify({filter:{or:[{property:"Psipedia ID",rich_text:{equals:String(article.id)}},{property:"Slug",rich_text:{equals:article.slug}}]},page_size:3})});
    if(!Array.isArray(result.results)||result.has_more||result.results.length>1)throw Error("NOTION_ARTICLE_FIRST_COPY_AMBIGUOUS");
    return result.results[0];
  };
  const initial=await query();
  if(initial&&(!stagedArticlePageOwned(bindings,initial)||initial.archived||initial.in_trash||richTextProperty(initial,"Psipedia ID")!==String(article.id)||richTextProperty(initial,"Slug")!==article.slug))throw Error("NOTION_ARTICLE_FIRST_COPY_IDENTITY");
  const intent="FIRST_COPY_PENDING:"+await sha256(JSON.stringify({revision:article.updatedAt,props,children}));
  if(existing&&existing.content_hash!==intent)throw Error("NOTION_ARTICLE_FIRST_COPY_REVISION_CHANGED");
  if(!existing){
    const now=new Date().toISOString();
    const reserved=await db.prepare("INSERT INTO article_notion_sync(notion_page_id,article_id,content_hash,last_synced_at,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM managed_articles a WHERE id=? AND updated_at=? AND status=? AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='articles' AND record_id=a.id)) ON CONFLICT DO NOTHING").bind(pendingId,article.id,intent,"1970-01-01T00:00:00.000Z",now,now,article.id,article.updatedAt,article.status).run();
    if(reserved.meta?.changes!==1)throw Error("NOTION_ARTICLE_FIRST_COPY_BUSY");
  }
  if(!await eligible()||(await mapping())?.content_hash!==intent)throw Error("ADMIN_ARTICLE_REVISION_CONFLICT");
  let remote=await query();
  if(!remote){
    if(existing||initial)throw Error("NOTION_ARTICLE_FIRST_COPY_UNCERTAIN");
    remote=await notionSharedRequest<NotionPage>(bindings,"/pages",{method:"POST",body:JSON.stringify({parent:{type:"data_source_id",data_source_id:sourceId},properties:props,children})},{retryTransient:false});
  }
  if(!remote?.id)throw Error("NOTION_ARTICLE_FIRST_COPY_UNCERTAIN");
  const verified=await notionRequest<NotionPage>(bindings,"/pages/"+encodeURIComponent(remote.id));
  if(verified.id!==remote.id||verified.archived||verified.in_trash||!stagedArticlePageOwned(bindings,verified))throw Error("NOTION_ARTICLE_FIRST_COPY_IDENTITY");
  for(const [name,value] of Object.entries(props)){
    const raw=propertyRecord(verified,name),type=Object.keys(value as Record<string,unknown>)[0];
    if(!raw||raw.type!==type||!Object.hasOwn(raw,type)||!sameNotionProperty(raw,value))throw Error("NOTION_ARTICLE_FIRST_COPY_PROPERTY_CONFLICT");
  }
  const blocks=await getPageBlocks(bindings,verified.id);
  if(blocks.length!==children.length||blocks[0]?.type!=="heading_2"||blockText(blocks[0])!=="Obsah článku")throw Error("NOTION_ARTICLE_FIRST_COPY_BODY_CONFLICT");
  verifyArticleFirstCopyBody(body,blocks.slice(1,1+body.length));
  if(manifest.length&&(blocks.at(-2)?.type!=="heading_2"||blockText(blocks.at(-2)!)!=="Psipedia bloky"||manifestCodeText(blocks.at(-1)!)!==manifestText))throw Error("NOTION_ARTICLE_FIRST_COPY_BODY_CONFLICT");
  const imported=notionPageToManagedArticleInput(verified,blocks,article);
  if(imported.category!==article.category||imported.portalSection!==article.portalSection||(imported.portalSubpage??null)!==(article.portalSubpage??null)||(imported.newsCategory??null)!==(article.newsCategory??null)||JSON.stringify(manifestLayout(imported.blocks??[]))!==manifestText)throw Error("NOTION_ARTICLE_FIRST_COPY_ROUNDTRIP_CONFLICT");
  const hash=await notionArticlePageContentHash(verified,blocks,article,null);
  if(!await eligible())throw Error("ADMIN_ARTICLE_REVISION_CONFLICT");
  const now=new Date().toISOString();
  const saved=await db.prepare("UPDATE article_notion_sync SET notion_page_id=?,content_hash=?,notion_last_edited_time=?,last_synced_at=?,updated_at=? WHERE article_id=? AND notion_page_id=? AND content_hash=? AND EXISTS(SELECT 1 FROM managed_articles a WHERE id=? AND updated_at=? AND status=? AND NOT EXISTS(SELECT 1 FROM admin_record_tombstones WHERE kind='articles' AND record_id=a.id))").bind(verified.id,encodeArticleSeoReceipt(hash,verified,(article.blocks??[]).filter(localPromo).map(block=>block.id),source.properties?.["Témy článku"]?articleTopicNames(article):undefined),verified.last_edited_time??null,now,now,article.id,pendingId,intent,article.id,article.updatedAt,article.status).run();
  if(saved.meta?.changes!==1)throw Error("NOTION_ARTICLE_FIRST_COPY_MAPPING_CONFLICT");
  await updateNotionSyncState(bindings,verified.id,{state:"Synchronizované",articleId:article.id,syncedAt:now});
  return {linked:true,updated:true};
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loadMapping(database: D1Database, pageId: string) {
  return database.prepare(
    "SELECT article_id, content_hash, last_synced_at FROM article_notion_sync WHERE notion_page_id = ? LIMIT 1",
  ).bind(pageId).first<SyncMappingRow>();
}

async function upsertMapping(
  database: D1Database,
  page: NotionPage,
  articleId: number,
  contentHash: string,
  now: string,
  promoIds?:readonly string[],
  topicNames?:readonly string[],
  agreedEditorial?: ReturnType<typeof decodeArticleSeoReceipt>["agreedEditorial"],
) {
  await database.prepare(`
    INSERT INTO article_notion_sync (
      notion_page_id, article_id, notion_last_edited_time, content_hash, last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(notion_page_id) DO UPDATE SET
      notion_last_edited_time = excluded.notion_last_edited_time,
      content_hash = excluded.content_hash,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
    WHERE article_notion_sync.article_id=excluded.article_id
  `).bind(
    page.id,
    articleId,
    page.last_edited_time ?? null,
    encodeArticleSeoReceipt(contentHash, page,promoIds,topicNames,agreedEditorial),
    now,
    now,
    now,
  ).run();
}

const ARTICLE_SLUG_SYNC_ERROR = "Slug už používa iný článok v Psipedii. Zmeň slug v Notione alebo prepojenie vyrieš ručne.";

function hasArticleSlugSyncError(page: NotionPage) {
  return selectProperty(page, "Sync stav") === "Chyba" &&
    richTextProperty(page, "Sync chyba") === ARTICLE_SLUG_SYNC_ERROR;
}

/** Only an already committed, one-to-one same-page receipt can establish that
 * a rejected duplicate insert belonged to a concurrent successful import.
 * A matching slug or an editable Psipedia ID alone is never sufficient. */
async function confirmedSamePageDraftReceipt(
  database: D1Database, bindings: NotionSyncBindings, page: NotionPage,
  contentHash: string, slug: string, portalSection: string, requireClaimedId: boolean,
) {
  if (page.archived || page.in_trash || !articlePageOwned(bindings, page)) return null;
  const mapping = await loadMapping(database, page.id);
  if (!mapping || !Number.isFinite(Date.parse(mapping.last_synced_at)) ||
      decodeArticleSeoReceipt(mapping.content_hash).hash !== contentHash) return null;
  const article = await getManagedArticleById(Number(mapping.article_id));
  const claimed = richTextProperty(page, "Psipedia ID").trim();
  if (!article || article.status !== "draft" || article.publishedAt !== null ||
      article.slug !== slug || article.portalSection !== portalSection ||
      (claimed ? claimed !== String(article.id) : requireClaimedId) ||
      hasPendingAdminArticleRevision(article, mapping.last_synced_at)) return null;
  return { mapping, article };
}

/** A same-page slug collision may be reported by a losing concurrent worker
 * after the successful worker already acknowledged the exact draft. Repair
 * only the stale diagnostic, never replay editorial content or move the receipt. */
async function repairConfirmedDraftSlugDiagnostic(
  database: D1Database, bindings: NotionSyncBindings, page: NotionPage,
  contentHash: string, slug: string, portalSection: string, journalExists: boolean,
) {
  if (!hasArticleSlugSyncError(page) || !page.last_edited_time) return;
  const confirmed = await confirmedSamePageDraftReceipt(
    database, bindings, page, contentHash, slug, portalSection, true,
  );
  if (!confirmed) return;
  const state = selectProperty(page, "Stav");
  if ((state !== "Ready" && state !== "Draft") || !checkboxProperty(page, "Odoslať na Psipedia")) return;
  const latest = await notionRequest<NotionPage>(bindings, "/pages/" + encodeURIComponent(page.id));
  if (latest.id !== page.id || latest.archived || latest.in_trash ||
      !articlePageOwned(bindings, latest) || latest.last_edited_time !== page.last_edited_time ||
      JSON.stringify(latest.properties) !== JSON.stringify(page.properties) ||
      !hasArticleSlugSyncError(latest)) return;
  const latestBlocks = await getPageBlocks(bindings, latest.id, true);
  const previous = decodeArticleSeoReceipt(confirmed.mapping.content_hash).seo ?? null;
  if (await notionArticlePageContentHash(latest, latestBlocks, confirmed.article, previous) !== contentHash) return;
  const verified = await confirmedSamePageDraftReceipt(
    database, bindings, latest, contentHash, slug, portalSection, true,
  );
  if (!verified || verified.article.id !== confirmed.article.id ||
      verified.article.updatedAt !== confirmed.article.updatedAt ||
      verified.mapping.content_hash !== confirmed.mapping.content_hash ||
      verified.mapping.last_synced_at !== confirmed.mapping.last_synced_at) return;
  if (journalExists && await database.prepare(
    "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
  ).bind(page.id).first<{ article_id: number }>()) return;
  await updateNotionSyncState(bindings, page.id, {
    state: "Synchronizované",
    articleId: verified.article.id,
    syncedAt: verified.mapping.last_synced_at,
  });
}

/** Existing canonical articles may precede the Notion bridge. Adopt only a
 * one-to-one slug + section match; never create duplicate public URLs. */
async function findUnmappedCanonicalArticle(
  database: D1Database, page: NotionPage, input: ManagedArticleInput,
) {
  const slug = input.slug?.trim();
  if (!slug) return null;
  const rows = await database.prepare(
    "SELECT id, portal_section FROM managed_articles WHERE slug = ? LIMIT 2",
  ).bind(slug).all<{ id: number; portal_section: string }>();
  if (!rows.results.length) return null;
  if (rows.results.length !== 1 || rows.results[0].portal_section !== input.portalSection) {
    throw new Error("ARTICLE_IDENTITY_REVIEW_REQUIRED: slug alebo sekcia nesúhlasí.");
  }
  const id = rows.results[0].id;
  const claimedId = richTextProperty(page, "Psipedia ID").trim();
  if (claimedId && claimedId !== String(id)) {
    throw new Error("ARTICLE_IDENTITY_REVIEW_REQUIRED: Psipedia ID nesúhlasí.");
  }
  const occupied = await database.prepare(
    "SELECT notion_page_id FROM article_notion_sync WHERE article_id = ? LIMIT 1",
  ).bind(id).first<{ notion_page_id: string }>();
  if (occupied && occupied.notion_page_id !== page.id) {
    throw new Error("ARTICLE_MAPPING_REVIEW_REQUIRED");
  }
  const canonical = await getManagedArticleById(id);
  // Existing drafts are not evidence of an approved public pairing.
  return canonical?.status === "published" ? canonical : null;
}

const ARTICLE_EDITABLE_AUTHORITY_FIELDS = [
  "title","excerpt","intro","blocks","seoTitle","metaDescription","socialCaption","focusKeyword",
  "canonicalUrl","noindex","ogTitle","ogDescription","ogImageUrl","imageCredit","relatedBreedIds","category","topicIds",
  "imageCaption", "contentUpdatedAt", "showUpdated",
] as const;
type ArticleAuthorityKey=(typeof ARTICLE_EDITABLE_AUTHORITY_FIELDS)[number]|"imageUrl"|"imageAlt"|"imageCreditUrl";

const PUBLISHED_NOTION_EDITORIAL_FIELDS = new Set<ArticleAuthorityKey>([
  "title", "excerpt", "intro", "blocks", "socialCaption", "imageUrl", "imageAlt",
  "imageCaption", "imageCredit", "imageCreditUrl", "contentUpdatedAt", "showUpdated",
  "seoTitle", "metaDescription", "focusKeyword", "ogTitle", "ogDescription",
]);

function mayApplyPublishedNotionEdit(input: {
  published: boolean;
  matchesIdentity: boolean;
  activeNotionPage: boolean;
  notionState: string;
  signedFields: ReadonlySet<ArticleAuthorityKey> | null;
}): boolean {
  const { published, matchesIdentity, activeNotionPage, notionState, signedFields } = input;
  return published && matchesIdentity && activeNotionPage &&
    ["Publikované", "Ready", "Na kontrolu"].includes(notionState) &&
    Boolean(signedFields?.size && [...signedFields].every(field => PUBLISHED_NOTION_EDITORIAL_FIELDS.has(field)));
}
/**
 * A Notion webhook identifies the latest user action, not a reason to replay
 * unrelated saved fields. The Notion API supplies opaque property IDs.
 * Page-content events change the body; property events change only named cells.
 */
function articleSignedNotionFields(
  page: NotionPage, changedPropertyIds?: readonly string[], eventType?: string,staged=false, published=false,
): ReadonlySet<ArticleAuthorityKey> | null {
  if (eventType === "page.content_updated")
    return new Set<ArticleAuthorityKey>(["intro", "blocks"]);
  if (eventType !== "page.properties_updated" || !changedPropertyIds?.length)
    return null;
  const ids = new Set(changedPropertyIds);
  const changed = new Set<ArticleAuthorityKey>();
  const direct = {
    title: "Názov", excerpt: "Perex", socialCaption: "Popis na sociálne siete",
    imageCredit: "Kredit fotografie", relatedBreedIds: "Prepojené plemená",
    ...ARTICLE_NOTION_METADATA,
    category: "Kategória",
    topicIds: "Témy článku",
  } as const;
  for (const [field, name] of Object.entries(direct)) {
    const prop = propertyRecord(page, name);
    const id = typeof prop?.id === "string" ? prop.id : "";
    if (ids.has(name) || (id && ids.has(id)))
      changed.add(field as ArticleAuthorityKey);
  }
  if(staged || published){
    const mediaFields: Array<[ArticleAuthorityKey,string]> = [
      ["imageUrl","Hlavný obrázok URL"],["imageUrl","Titulný obrázok"],["imageAlt","Alt text obrázka"],
    ];
    if (published) mediaFields.push(["imageCreditUrl", "Zdroj obrázka"]);
    for(const [key,name] of mediaFields){
      const property=propertyRecord(page,name);
      if(ids.has(name)||typeof property?.id==="string"&&ids.has(property.id))changed.add(key);
    }
  }
  for (const field of articleSeoSignedChangedFields(page, changedPropertyIds))
    changed.add(field);
  return changed;
}

/** Only actually edited Notion cells override canonical editorial content. */
function articleApplySignedFields(
  incoming: ManagedArticleInput, existing: ManagedArticle,
  edited: ReadonlySet<ArticleAuthorityKey>,
): ManagedArticleInput {
  const next: ManagedArticleInput = {
    ...existing,
    imageUrl: existing.image,
  };
  // A deliberate change to Notion Kategória is also a placement change;
  // always use its canonical portal section/subsection together.
  if (edited.has("category")) {
    next.category = incoming.category;
    next.portalSection = incoming.portalSection;
    next.portalSubpage = incoming.portalSubpage;
    next.newsCategory = incoming.newsCategory;
  }
  for (const key of ARTICLE_EDITABLE_AUTHORITY_FIELDS) {
    if (key === "intro") {
      if (edited.has(key)) {
        next.intro = incoming.intro;
        next.introRichText = incoming.introRichText;
      }
    } else if (key === "blocks") {
      if (edited.has(key)) {
        next.blocks = incoming.blocks;
        next.readingMinutes = incoming.readingMinutes;
      }
    } else {
      if(key==="topicIds"&&!edited.has(key))continue;
      (next as Record<string, unknown>)[key] =
        edited.has(key) ? incoming[key] : articleCurrentField(existing, key);
      if (key === "ogImageUrl" && edited.has(key)) next.ogImageKey = incoming.ogImageKey;
    }
  }
  return next;
}

function articleCurrentField(existing:ManagedArticle,key:ArticleAuthorityKey):unknown{
  switch(key){
    case "seoTitle": return existing.seo?.title??"";
    case "metaDescription": return existing.seo?.description??"";
    case "focusKeyword": return existing.seo?.focusKeyword??"";
    case "canonicalUrl": return existing.seo?.canonicalUrl??"";
    case "noindex": return existing.seo?.noindex??false;
    case "ogTitle": return existing.seo?.ogTitle??"";
    case "ogDescription": return existing.seo?.ogDescription??"";
    case "ogImageUrl": return existing.seo?.ogImage??null;
    case "socialCaption": return existing.socialCaption??"";
    case "topicIds": return undefined; // Only explicitly mapped topic changes are imported.
    case "imageUrl": return existing.image;
    case "imageAlt": return existing.imageAlt??null;
    default: return existing[key];
  }
}
/** Preserve canonical content for explicit Admin-owned editorial fields.
 * Publication, slug, placement, author, relations and image protections live elsewhere.
 */
function applyArticleAuthority(
  incoming:ManagedArticleInput,existing:ManagedArticle,
  modes:Readonly<Record<string,NotionFieldMode>>,
):ManagedArticleInput{
  const next={...incoming};
  for(const key of ARTICLE_EDITABLE_AUTHORITY_FIELDS){
    if(modes[key]!=="admin")continue;
    if(key==="intro"){
      next.intro=existing.intro;next.introRichText=existing.introRichText;
    }else if(key==="blocks"){
      next.blocks=existing.blocks;next.readingMinutes=existing.readingMinutes;
    }else{
      (next as Record<string,unknown>)[key]=articleCurrentField(existing,key);
      if(key==="ogImageUrl")next.ogImageKey=existing.ogImageKey;
    }
  }
  return next;
}
/** Preserve rich HEX styling when Notion changes unrelated fields.
 * If source text actually differs, require explicit review instead of erasing
 * native Psipedia formatting during a background inbound synchronization. */
function hasPsipediaV2Styles(doc: EditorialRichTextDocument | null | undefined) {
  return Boolean(doc?.content.some(block => {
    if ("textAlign" in block || "lineHeight" in block || "indent" in block || (block.type === "heading" && block.level === 4)) return true;
    const inline = "items" in block ? block.items.flat() : block.content;
    return inline.some(node => node.type === "text" &&
      node.marks?.some(mark => mark.type === "color" || mark.type === "highlight" || mark.type === "strike" || mark.type === "subscript" || mark.type === "superscript" || mark.type === "fontSize" || mark.type === "fontFamily"));
  }));
}
function preserveNotionUnrepresentableStyles(
  incoming: ManagedArticleInput,
  existing: ManagedArticle,
  modes: Readonly<Record<string, NotionFieldMode>>,
): ManagedArticleInput {
  const next = { ...incoming };
  if (modes.intro !== "admin" && hasPsipediaV2Styles(existing.introRichText)) {
    if (incoming.intro !== existing.intro) throw new Error("NOTION_ARTICLE_STYLED_INTRO_REVIEW_REQUIRED");
    next.introRichText = existing.introRichText;
  }
  if (modes.blocks !== "admin") {
    const proposed = next.blocks ?? [];
    // Manifest image layout is representable in Notion itself. An explicit draft
    // manifest edit can remove, reorder or resize those images; positional IDs
    // must not preserve old image styling on a different block. Native Admin
    // styles and published articles keep the existing protection.
    const draftManifest = existing.status === "draft" && proposed.some(block => block.id.startsWith("notion-manifest-"));
    const styledOld = (existing.blocks ?? []).filter(block =>
      !(draftManifest && block.type === "image" && block.id.startsWith("notion-manifest-")) && (
      ("richText" in block && (hasPsipediaV2Styles(block.richText) || ((block.type === "h2" || block.type === "h3") && Boolean(block.richText)))) || (block.type === "image" && Boolean(block.widthPercent || block.alignment))));
    if (styledOld.length) {
      for (const block of styledOld) {
        const match = proposed.find(item => item.id === block.id);
        const compatible = match && match.type === block.type && (
          ("content" in match && "content" in block && match.content === block.content)
          || ((block.type === "h2" || block.type === "h3") && (match.type === "h2" || match.type === "h3") && match.text === block.text)
          || (block.type === "image" && match.type === "image" && match.url === block.url)
        );
        if (!compatible) {
          throw new Error("NOTION_ARTICLE_STYLED_BLOCK_REVIEW_REQUIRED");
        }
      }
      next.blocks = proposed.map(block => {
        const old = styledOld.find(item => item.id === block.id);
        if (old?.type === "image" && block.type === "image") return { ...block, widthPercent: old.widthPercent, alignment: old.alignment };
        return old && "richText" in old ? { ...block, richText: old.richText } : block;
      }) as ArticleBlock[];
    }
  }
  return next;
}

/** Observe only. The explicitly selected draft must never fall through to the
 * legacy writer (including its error acknowledgement) or advance either receipt. */
async function observeInboundEditorialShadow(
  database: D1Database,
  bindings: NotionSyncBindings,
  page: NotionPage,
  pair: import("@/lib/notion-article-editorial-shadow").ArticleEditorialShadowPair,
  shadow: typeof import("@/lib/notion-article-editorial-shadow"),
): Promise<void> {
  const log = { event: "notion_article_inbound_shadow_preview", articleId: pair.articleId };
  try {
    const mapping = await loadMapping(database, page.id);
    // Do not load an unrelated article even when the Notion page is incorrectly linked.
    const article = mapping?.article_id === pair.articleId ? await getManagedArticleById(pair.articleId) : null;
    if (!mapping || !article || !shadow.matchesArticleEditorialShadowPair({
      pair, dataSourceId: bindings.NOTION_ARTICLES_DATA_SOURCE_ID, page, article,
      mapping: { article_id: mapping.article_id, notion_page_id: page.id },
    })) {
      console.info(JSON.stringify({ ...log, outcome: "identity-or-lifecycle-mismatch" }));
      return;
    }
    const pending = await database.prepare(
      "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
    ).bind(page.id).first<{ article_id: number }>();
    if (pending) {
      console.info(JSON.stringify({ ...log, outcome: "existing-writeback-pending" }));
      return;
    }
    const observed = await shadow.observeArticleEditorialShadow({
      article: { ...article }, page, agreed: decodeArticleSeoReceipt(mapping.content_hash).agreedEditorial ?? {},
      direction: "notion-to-admin",
    });
    console.info(JSON.stringify({ ...log, outcome: "observed-not-applied", ...observed }));
  } catch {
    // A corrupt receipt or transient read still cannot put the canary through the
    // old writer. Do not log provider errors, editorial values, or digests.
    console.warn(JSON.stringify({ ...log, outcome: "observation-unavailable" }));
  }
}

/**
 * Scoped draft entry. The signed sweep may select only the exact configured
 * pair, and tests inject isolated pairs without enabling production.
 */
type InboundEditorialFixture = Readonly<{
  pair: import("@/lib/notion-article-editorial-shadow").ArticleEditorialShadowPair;
  group: import("./article-editorial-sync-plan.ts").ArticleEditorialGroup;
  requireUnapprovedDraft?: boolean;
  separateSources?: boolean;
}>;

function isUnapprovedNotionPilotDraft(page: NotionPage): boolean {
  const status = page.properties?.Stav as { type?: string; select?: { name?: string } } | undefined;
  const publication = page.properties?.["Odoslať na Psipedia"] as { type?: string; checkbox?: boolean } | undefined;
  return status?.type === "select" && status.select?.name === "Draft" &&
    publication?.type === "checkbox" && publication.checkbox === false;
}

function safeHostedNotionArticleFixtureUrl(value: string) {
  const url = safeRemoteImageUrl(value);
  // Only provider-controlled storage is in the hosted-file fixture. Check
  // every redirect too; external image URLs are a separate trust contract.
  const allowed = url.hostname === "prod-files-secure.s3.us-west-2.amazonaws.com" ||
    (url.hostname === "s3.us-west-2.amazonaws.com" && url.pathname.startsWith("/prod-files-secure/")) ||
    url.hostname === "file.notion.so";
  if (!allowed || url.port) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_HOST_UNSUPPORTED");
  return url;
}

async function prepareHostedInboundHeroFixture(
  bucket: R2Bucket, sourcePage: NotionPage,
  desired: import("./article-editorial-projection.ts").VerifiedEditorialMedia,
  previous: import("./article-editorial-projection.ts").VerifiedEditorialMedia,
  previousKey: string | null,
) {
  let imageKey = desired.identity === null ? null : previousKey;
  if (desired.identity !== null && desired.identity !== previous.identity) {
    const source = notionArticleMainImageSource(sourcePage);
    if (source.kind !== "file" || !/^notion-file:[a-f0-9-]{36}$/i.test(source.identity))
      throw new Error("NOTION_ARTICLE_FIXTURE_HERO_NOTION_UNREPRESENTABLE");
    const notionSourceHash = await sha256(source.identity);
    if (desired.identity !== "notion-file-sha256:" + notionSourceHash)
      throw new Error("NOTION_ARTICLE_FIXTURE_HERO_PREIMAGE_CHANGED");
    const remote = await downloadRemoteImage(source.url, safeHostedNotionArticleFixtureUrl);
    imageKey = `articles/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${remote.extension}`;
    // No signed Notion download URL or editorial attribution in object metadata.
    await bucket.put(imageKey, remote.bytes, {
      httpMetadata: { contentType: remote.contentType, cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { source: "notion-sync", notionSourceHash },
    });
  }
  if (desired.identity !== null && !imageKey) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_POINTER_UNVERIFIED");
  // Never delete a former asset (possibly also used by OG or other records).
  // An upload whose following commit is uncertain is not deleted either.
  return { image: storedImageUrl(imageKey), imageKey, imageAlt: desired.alt,
    imageCaption: desired.caption, imageCredit: desired.credit, imageCreditUrl: desired.creditUrl };
}

async function syncInboundEditorialFixture(
  database: D1Database, bindings: NotionSyncBindings, page: NotionPage, fixture: InboundEditorialFixture,
  verifyOnly = false,
): Promise<"updated" | "unchanged"> {
  const { group } = fixture;
  const { isArticleEditorialFixtureScalar, articleFixtureScalarColumn, articleFixtureScalarInputKey, projectArticleFixtureScalarRow } =
    await import("./article-editorial-fixture-scalars.ts");
  if (group !== "body" && group !== "hero" && group !== "updatedLabel" && group !== "takeaway" && group !== "topics" && group !== "ogImage" && group !== "author" && group !== "relatedBreeds" && group !== "heroDisplay" && group !== "sources" && !isArticleEditorialFixtureScalar(group))
    throw new Error("NOTION_ARTICLE_FIXTURE_GROUP_UNSUPPORTED");
  const { matchesArticleEditorialShadowPair } = await import("@/lib/notion-article-editorial-shadow");
  const { projectNotionArticleEditorialValues, projectAdminArticleEditorialValues, digestArticleEditorialValues } = await import("./article-editorial-projection.ts");
  const { planArticleEditorialSync, recheckArticleEditorialPreimages, verifyArticleEditorialReadback } =
    await import("./article-editorial-sync-plan.ts");
  const { commitVerifiedArticleEditorialReceipt } = await import("./article-editorial-receipt-cas.ts");
  const sourceProof = group === "sources" ? await import("./article-editorial-fixture-sources.ts") : null;
  const breedProof = group === "relatedBreeds" ? await import("./article-editorial-fixture-breeds.ts") : null;
  const breedSource = bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID;
  const authorProof = group === "author" ? await import("./article-editorial-fixture-author.ts") : null;
  const bodyProof = group === "body" ? await import("./article-editorial-shadow-media.ts") : null;
  const separateSources = bodyProof && fixture.separateSources
    ? await import("./article-editorial-fixture-sources.ts") : null;
  const heroProof = group === "hero" ? await import("./article-editorial-imported-hero.ts") : null;
  const ogProof = group === "ogImage" ? await import("./article-editorial-fixture-og.ts") : null;
  const displayProof = group === "heroDisplay" ? await import("./article-editorial-fixture-display.ts") : null;
  const displayMedia = displayProof ? await import("./article-editorial-shadow-media.ts") : null;
  const bucket = heroProof || ogProof || displayProof ? bindings.BUCKET : undefined;
  if (displayProof && !bucket) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_STORAGE_UNAVAILABLE");
  if (ogProof && !bucket) throw new Error("NOTION_ARTICLE_FIXTURE_OG_STORAGE_UNAVAILABLE");
  if (heroProof && !bucket) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_STORAGE_UNAVAILABLE");
  const readNotionValues = async (remote: NotionPage) => {
    const properties = remote.properties ?? {};
    if (sourceProof) {
      const blocks=await getPageBlocks(bindings,remote.id,true);
      const citations=sourceProof.readNotionEditorialPublicSources(blocks)?.values;
      const values: ReturnType<typeof projectNotionArticleEditorialValues>=citations?{sources:citations}:{};
      return { values, citations };
    }
    if (displayProof && displayMedia && bucket) {
      const display = displayProof.readNotionEditorialDisplay(properties);
      const key = displayMedia.canonicalNotionShadowHeroKey(remote, SITE_URL);
      const identity = key ? displayMedia.canonicalShadowHeroIdentity(key, await bucket.head(key)) : undefined;
      const values: ReturnType<typeof projectNotionArticleEditorialValues> = display && identity ?
        { heroDisplay:{ image:identity, ...display } } : {};
      return { values, display };
    }
    if (breedProof) {
      const ids = breedProof.readEditorialNotionBreedIds(properties[breedProof.editorialBreedProperty]);
      const breeds = ids && await breedProof.proveEditorialBreedLinks(database, breedSource, { notionIds:ids });
      const values: ReturnType<typeof projectNotionArticleEditorialValues> = breeds ? { relatedBreeds:breeds } : {};
      return { values, breeds };
    }
    if (authorProof) {
      const author = await authorProof.proveEditorialAuthor(database, authorProof.readNotionEditorialAuthor(properties));
      const values: ReturnType<typeof projectNotionArticleEditorialValues> = author ? { author } : {};
      return { values, author };
    }
    if (ogProof && bucket) {
      const ogImage = await ogProof.readNotionArticleOgPointer(remote, bucket);
      return { values: projectNotionArticleEditorialValues(properties, { ogImage }), ogImage };
    }
    if (heroProof) {
      const hero = await heroProof.projectImportedNotionHero(remote);
      if (!hero) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_NOTION_UNREPRESENTABLE");
      return { values: projectNotionArticleEditorialValues(properties, { hero }), hero };
    }
    if (!bodyProof) return { values: projectNotionArticleEditorialValues(properties), convertedBody: undefined };
    const allBlocks = await getPageBlocks(bindings, remote.id, true);
    let blocks = allBlocks;
    if (separateSources) {
      const section = separateSources.readNotionEditorialPublicSources(allBlocks);
      const ids = allBlocks.map(block => block.id);
      if (!section || new Set(ids).size !== ids.length)
        throw Error("NOTION_ARTICLE_FIXTURE_BODY_NOTION_UNREPRESENTABLE");
      const sourceIds = new Set([section.headingId, ...section.ids]);
      blocks = allBlocks.filter(block => !sourceIds.has(block.id));
    }
    const body = bodyProof.projectNotionShadowBody({ blocks, complete: true, includeChecklistText: true });
    if (!body) throw new Error("NOTION_ARTICLE_FIXTURE_BODY_NOTION_UNREPRESENTABLE");
    const convertedBody = convertBodyBlocks(blocks);
    const projected = bodyProof.projectAdminShadowBody(convertedBody);
    const values = projectNotionArticleEditorialValues(properties, { body });
    const [remoteProof, convertedProof] = await Promise.all([
      digestArticleEditorialValues(values),
      projected ? digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { body: projected })) : Promise.resolve({}),
    ]);
    if (!remoteProof.body || !("body" in convertedProof) || convertedProof.body !== remoteProof.body) {
      throw new Error("NOTION_ARTICLE_FIXTURE_BODY_CONVERTER_MISMATCH");
    }
    return { values, convertedBody };
  };
  const articleId = fixture.pair.articleId;
  if (page.id.replaceAll("-", "").toLowerCase() !== fixture.pair.notionPageId || !page.last_edited_time) {
    throw new Error("NOTION_ARTICLE_FIXTURE_IDENTITY_MISMATCH");
  }
  const mapping = await loadMapping(database, page.id);
  if (!mapping || mapping.article_id !== articleId || !mapping.content_hash.startsWith("seo2:"))
    throw new Error("NOTION_ARTICLE_FIXTURE_MAPPING_UNVERIFIED");
  const expectedMapping = { articleId, notionPageId: page.id, contentHash: mapping.content_hash };
  const sharedMapping = { article_id: articleId, notion_page_id: page.id };
  const readAdmin = async (remote: NotionPage) => {
    const article = await getManagedArticleById(articleId);
    if (!article || (fixture.requireUnapprovedDraft && !isUnapprovedNotionPilotDraft(remote)) ||
        !matchesArticleEditorialShadowPair({
      pair: fixture.pair, dataSourceId: bindings.NOTION_ARTICLES_DATA_SOURCE_ID, page: remote,
      article, mapping: sharedMapping,
    })) throw new Error("NOTION_ARTICLE_FIXTURE_IDENTITY_MISMATCH");
    if (sourceProof) {
      const stored=await database.prepare(`
        SELECT sources_json FROM managed_articles
        WHERE id=?1 AND updated_at=?2 AND status='draft' AND published_at IS NULL
      `).bind(articleId,article.updatedAt).first<{sources_json:string}>();
      const sources=sourceProof.readStoredEditorialPublicSources(stored?.sources_json);
      if(!stored||!sources||sourceProof.hasArticleSourceSection(article.blocks))
        throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_ADMIN_UNVERIFIED");
      return {article, sourcePreimage:stored.sources_json, observation:await digestArticleEditorialValues({sources})};
    }
    if (displayProof && displayMedia && bucket) {
      const pointer = await database.prepare(`
        SELECT thumbnail_display_json AS thumbnail, detail_display_json AS detail, image_url AS imageUrl, image_key AS imageKey
        FROM managed_articles WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<import("./article-editorial-fixture-display.ts").StoredEditorialDisplayPointer>();
      const key = displayMedia.canonicalArticleR2Key(pointer?.imageKey);
      const display = pointer && displayProof.readStoredEditorialDisplay(pointer);
      const identity = key && (pointer?.imageUrl === "/media/" + key || pointer?.imageUrl === SITE_URL + "/media/" + key)
        ? displayMedia.canonicalShadowHeroIdentity(key, await bucket.head(key)) : undefined;
      if (!pointer || !display || !identity) throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_ADMIN_UNVERIFIED");
      return { article, displayPreimage:pointer, displayIdentity:identity,
        observation:await digestArticleEditorialValues({ heroDisplay:{ image:identity, ...display } }) };
    }
    if (breedProof) {
      const ids = await breedProof.readEditorialBreedAssignments(database, articleId);
      const breeds = ids && await breedProof.proveEditorialBreedLinks(database, breedSource, { adminIds:ids });
      if (!breeds || JSON.stringify(ids) !== JSON.stringify(breedProof.readEditorialAdminBreedIds(article.relatedBreedIds)))
        throw Error("NOTION_ARTICLE_FIXTURE_BREED_ADMIN_UNVERIFIED");
      return { article, breedPreimage:breeds, observation:await digestArticleEditorialValues({ relatedBreeds:breeds }) };
    }
    if (authorProof) {
      const row = await database.prepare(`
        SELECT author, author_profile_id FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{author:string;author_profile_id:number|null}>();
      const authorPreimage = row && await authorProof.proveEditorialAuthor(database, authorProof.readAdminEditorialAuthor({
        author: row.author, authorProfileId: row.author_profile_id,
      }));
      if (!authorPreimage) throw new Error("NOTION_ARTICLE_FIXTURE_AUTHOR_ADMIN_UNVERIFIED");
      return { article, authorPreimage, observation: await digestArticleEditorialValues({ author: authorPreimage }) };
    }
    if (heroProof && bucket) {
      const row = await database.prepare(`
        SELECT image_url, image_key, image_alt, image_caption, image_credit, image_credit_url FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{
        image_url: string | null; image_key: string | null; image_alt: string | null;
        image_caption: string | null; image_credit: string | null; image_credit_url: string | null;
      }>();
      if (!row) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_ADMIN_UNREPRESENTABLE");
      const image = row.image_url, imageKey = row.image_key;
      const head = imageKey && /^articles\/\d{4}\/[a-f0-9-]{36}\.[a-z0-9]+$/i.test(imageKey)
        ? await bucket.head(imageKey) : undefined;
      const hero = heroProof.projectImportedAdminHero({
        image, imageKey, imageAlt: row.image_alt, imageCaption: row.image_caption,
        imageCredit: row.image_credit, imageCreditUrl: row.image_credit_url,
      }, head ?? undefined);
      if (!hero) throw new Error("NOTION_ARTICLE_FIXTURE_HERO_ADMIN_UNREPRESENTABLE");
      return { article, image, imageKey, hero,
        observation: await digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { hero })),
      };
    }
    if (ogProof && bucket) {
      const row = await database.prepare(`
        SELECT og_image_url, og_image_key FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{ og_image_url: string | null; og_image_key: string | null }>();
      if (!row || !(typeof row.og_image_url === "string" || row.og_image_url === null) ||
          !(typeof row.og_image_key === "string" || row.og_image_key === null))
        throw new Error("NOTION_ARTICLE_FIXTURE_OG_ADMIN_UNVERIFIED");
      const ogImagePreimage = { ogImageUrl: row.og_image_url, ogImageKey: row.og_image_key };
      const ogImage = await ogProof.readAdminArticleOgPointer(ogImagePreimage, bucket);
      const observation = await digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { ogImage }));
      return { article, observation, ogImagePreimage };
    }
    if (bodyProof) {
      // Read exact persisted structure: malformed JSON must not look like the
      // fallback empty structure returned by the normal Admin view adapter.
      const row = await database.prepare(`
        SELECT intro, intro_rich_text_json, blocks_json FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{ intro: string; intro_rich_text_json: string | null; blocks_json: string }>();
      if (!row || typeof row.blocks_json !== "string" ||
          !(row.intro_rich_text_json === null || typeof row.intro_rich_text_json === "string")) {
        throw new Error("NOTION_ARTICLE_FIXTURE_BODY_ADMIN_UNREPRESENTABLE");
      }
      let body;
      try {
        const blocks = JSON.parse(row.blocks_json);
        if (separateSources?.hasArticleSourceSection(blocks))
          throw Error("NOTION_ARTICLE_FIXTURE_BODY_ADMIN_UNREPRESENTABLE");
        body = bodyProof.projectAdminShadowBody({ intro: row.intro,
          introRichText: row.intro_rich_text_json === null ? null : JSON.parse(row.intro_rich_text_json),
          blocks,
        });
      } catch {
        throw new Error("NOTION_ARTICLE_FIXTURE_BODY_ADMIN_UNREPRESENTABLE");
      }
      if (!body) throw new Error("NOTION_ARTICLE_FIXTURE_BODY_ADMIN_UNREPRESENTABLE");
      const observation = await digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { body }));
      return { article, observation };
    }
    if (group === "updatedLabel") {
      const row = await database.prepare(`
        SELECT content_updated_at, show_updated_label FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{ content_updated_at: string | null; show_updated_label: unknown }>();
      if (!row || !(typeof row.content_updated_at === "string" || row.content_updated_at === null) ||
          !(row.show_updated_label === 0 || row.show_updated_label === 1)) {
        throw new Error("NOTION_ARTICLE_FIXTURE_UPDATED_LABEL_ADMIN_UNVERIFIED");
      }
      const updatedLabelPreimage = { date: row.content_updated_at, show: row.show_updated_label } as const;
      const observation = await digestArticleEditorialValues(projectAdminArticleEditorialValues({
        contentUpdatedAt: updatedLabelPreimage.date, showUpdated: updatedLabelPreimage.show === 1,
      }));
      return { article, observation, updatedLabelPreimage };
    }
    if (group === "takeaway") {
      const row = await database.prepare(`
        SELECT takeaway, takeaway_rich_text_json FROM managed_articles
        WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
      `).bind(articleId, article.updatedAt).first<{ takeaway: string; takeaway_rich_text_json: string | null }>();
      if (!row || typeof row.takeaway !== "string" ||
          !(typeof row.takeaway_rich_text_json === "string" || row.takeaway_rich_text_json === null)) {
        throw new Error("NOTION_ARTICLE_FIXTURE_TAKEAWAY_ADMIN_UNVERIFIED");
      }
      let takeawayRichText: unknown;
      try {
        takeawayRichText = row.takeaway_rich_text_json === null ? null : JSON.parse(row.takeaway_rich_text_json);
      } catch {
        throw new Error("NOTION_ARTICLE_FIXTURE_TAKEAWAY_ADMIN_UNVERIFIED");
      }
      const observation = await digestArticleEditorialValues(projectAdminArticleEditorialValues({
        takeaway: row.takeaway, takeawayRichText,
      }));
      return { article, observation, takeawayPreimage: { text: row.takeaway, richJson: row.takeaway_rich_text_json } };
    }
    if (group === "topics") {
      const { readFixtureArticleTopics } = await import("./article-editorial-fixture-topics.ts");
      const topics = await readFixtureArticleTopics(database, articleId);
      const observation = await digestArticleEditorialValues(projectAdminArticleEditorialValues({ topics }));
      const canonical = await digestArticleEditorialValues(projectAdminArticleEditorialValues({ topics: article.topics }));
      if (!observation.topics || canonical.topics !== observation.topics)
        throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_ADMIN_UNVERIFIED");
      return { article, observation, topicPreimage: topics };
    }
    if (!isArticleEditorialFixtureScalar(group)) throw new Error("NOTION_ARTICLE_FIXTURE_GROUP_UNSUPPORTED");
    // Read the exact column: the UI adapter folds empty stored strings into
    // undefined. A checkbox must be a canonical 0/1, not a coerced bad cell.
    const column = articleFixtureScalarColumn(group);
    const row = await database.prepare(`
      SELECT ${column} AS value FROM managed_articles
      WHERE id = ?1 AND updated_at = ?2 AND status = 'draft' AND published_at IS NULL
    `).bind(articleId, article.updatedAt).first<{ value: unknown }>();
    if (!row) throw new Error("NOTION_ARTICLE_FIXTURE_ADMIN_UNVERIFIED");
    const scoped = projectArticleFixtureScalarRow(group, row.value);
    const observation = await digestArticleEditorialValues(scoped);
    return { article, observation, scalarValue: row.value };
  };
  const readSameNotion = async () => {
    const remote = await notionRequest<NotionPage>(bindings, "/pages/" + encodeURIComponent(page.id));
    if (remote.id !== page.id || remote.last_edited_time !== page.last_edited_time)
      throw new Error("NOTION_ARTICLE_FIXTURE_NOTION_CHANGED");
    return remote;
  };
  const initialAdmin = await readAdmin(page);
  const initialNotion = await digestArticleEditorialValues((await readNotionValues(page)).values);
  const plan = planArticleEditorialSync(initialNotion, initialAdmin.observation,
    decodeArticleSeoReceipt(mapping.content_hash).agreedEditorial ?? {}, [group]);
  if (plan.review.length || plan.toNotion.length) throw new Error("NOTION_ARTICLE_FIXTURE_REVIEW_REQUIRED");
  const currentNotion = await readSameNotion();
  const currentAdmin = await readAdmin(currentNotion);
  const { values, convertedBody, hero, ogImage, author, breeds, display, citations } = await readNotionValues(currentNotion);
  const currentNotionObservation = await digestArticleEditorialValues(values);
  const preimages = recheckArticleEditorialPreimages(plan, "toAdmin", currentNotionObservation, currentAdmin.observation);
  if (currentAdmin.article.updatedAt !== initialAdmin.article.updatedAt || preimages.stale.length ||
      currentNotionObservation[group] !== initialNotion[group])
    throw new Error("NOTION_ARTICLE_FIXTURE_PREIMAGE_CHANGED");

  if (verifyOnly && preimages.toWrite.length) throw Error("NOTION_ARTICLE_FIXTURE_BATCH_READBACK_UNVERIFIED");
  let expectedAdminRevision = currentAdmin.article.updatedAt;
  let expectedOgPointer = currentAdmin.ogImagePreimage;
  let expectedTopicIds = currentAdmin.topicPreimage?.map(topic => topic.id);
  let expectedHeroPointer = currentAdmin.hero ? { image: currentAdmin.image, imageKey: currentAdmin.imageKey } : undefined;
  if (preimages.toWrite.length) {
    const precondition = { status: "draft" as const, updatedAt: currentAdmin.article.updatedAt };
    const guard = { notionPageId: page.id, contentHash: mapping.content_hash };
    let updated: ManagedArticle | null;
    if (group === "sources") {
      const previous=currentAdmin.sourcePreimage;
      if(!sourceProof||previous===undefined||!citations)throw Error("NOTION_ARTICLE_FIXTURE_SOURCES_UNVERIFIED");
      const updatedAt=await sourceProof.writeGuardedFixturePublicSources(database,{
        id:articleId,revision:precondition.updatedAt,pageId:page.id,contentHash:mapping.content_hash,editor:SYNC_ACTOR,
        previous,desired:citations,
      });
      updated={...currentAdmin.article,updatedAt,sources:citations};
    } else if (group === "heroDisplay") {
      const previous = currentAdmin.displayPreimage;
      const remote = values.heroDisplay as {image?:string}|undefined;
      if (!displayProof || !previous || !display || !remote?.image || remote.image !== currentAdmin.displayIdentity)
        throw Error("NOTION_ARTICLE_FIXTURE_DISPLAY_IMAGE_MISMATCH");
      const updatedAt = await displayProof.writeGuardedFixtureDisplay(database, {
        articleId, editor:SYNC_ACTOR, revision:precondition.updatedAt, pageId:page.id, contentHash:mapping.content_hash,
        previous, desired:display,
      });
      updated = { ...currentAdmin.article, updatedAt, thumbnailImageDisplay:display.thumbnail, detailImageDisplay:display.detail };
    } else if (group === "relatedBreeds") {
      const previous = currentAdmin.breedPreimage;
      if (!breedProof || !breedSource || !breeds || !previous) throw Error("NOTION_ARTICLE_FIXTURE_BREED_UNVERIFIED");
      const updatedAt = await breedProof.replaceFixtureArticleBreeds(database, articleId, SYNC_ACTOR, {
        ...guard, updatedAt:precondition.updatedAt, sourceId:breedSource, previous, desired:breeds,
      });
      updated = { ...currentAdmin.article, updatedAt, relatedBreedIds:breeds.map(breed => breed.breedId) };
    } else if (group === "author") {
      const previous = currentAdmin.authorPreimage;
      if (!author || !previous) throw new Error("NOTION_ARTICLE_FIXTURE_AUTHOR_UNVERIFIED");
      updated = await updateManagedArticle(articleId, { author: author.byline, authorProfileId: author.profileId },
        SYNC_ACTOR, currentAdmin.article, { ...precondition, fixtureAuthor: { ...guard, previous } });
    } else if (group === "body") {
      const expectedDigest = preimages.toWrite[0]?.expected;
      if (!convertedBody || typeof expectedDigest !== "string") throw new Error("NOTION_ARTICLE_FIXTURE_BODY_NOTION_UNREPRESENTABLE");
      updated = await updateManagedArticle(articleId, convertedBody, SYNC_ACTOR, currentAdmin.article, {
        ...precondition, fixtureBody: { ...guard, expectedDigest },
      });
    } else if (group === "hero") {
      if (!heroProof || !bucket || !hero || !currentAdmin.hero ||
          currentAdmin.image === undefined || currentAdmin.imageKey === undefined)
        throw new Error("NOTION_ARTICLE_FIXTURE_HERO_PREIMAGE_CHANGED");
      const candidate = await prepareHostedInboundHeroFixture(bucket, currentNotion, hero,
        currentAdmin.hero, currentAdmin.imageKey);
      const object = candidate.imageKey ? await bucket.head(candidate.imageKey) : undefined;
      const observed = heroProof.projectImportedAdminHero(candidate, object ?? undefined);
      const observedDigest = observed
        ? (await digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { hero: observed }))).hero
        : undefined;
      if (!observedDigest || observedDigest !== preimages.toWrite[0]?.expected)
        throw new Error("NOTION_ARTICLE_FIXTURE_HERO_POINTER_UNVERIFIED");
      // Download/upload may take time. Re-read both sides and require the
      // earlier same-value/same-pointer Admin preimage before the actual write.
      const latestNotion = await readSameNotion();
      const latestAdmin = await readAdmin(latestNotion);
      const latestDigest = await digestArticleEditorialValues((await readNotionValues(latestNotion)).values);
      if (latestDigest.hero !== currentNotionObservation.hero ||
          latestAdmin.article.updatedAt !== currentAdmin.article.updatedAt ||
          latestAdmin.observation.hero !== currentAdmin.observation.hero ||
          latestAdmin.image !== currentAdmin.image || latestAdmin.imageKey !== currentAdmin.imageKey)
        throw new Error("NOTION_ARTICLE_FIXTURE_HERO_PREIMAGE_CHANGED");
      expectedHeroPointer = { image: candidate.image, imageKey: candidate.imageKey };
      const { image, ...payload } = candidate;
      updated = await updateManagedArticle(articleId, { ...payload, imageUrl: image }, SYNC_ACTOR, currentAdmin.article, {
        ...precondition, fixtureHero: { ...guard, previousImage: currentAdmin.image, previousKey: currentAdmin.imageKey },
      });
    } else if (group === "ogImage") {
      const previous = currentAdmin.ogImagePreimage;
      if (ogImage === undefined || !previous)
        throw new Error("NOTION_ARTICLE_FIXTURE_OG_POINTER_UNVERIFIED");
      // A verified, owned R2 object is referenced in place, not copied,
      // fetched from the URL, or garbage-collected when an override clears.
      expectedOgPointer = { ogImageUrl: ogImage ? "/media/" + ogImage.key : null, ogImageKey: ogImage?.key ?? null };
      updated = await updateManagedArticle(articleId, expectedOgPointer, SYNC_ACTOR, currentAdmin.article,
        { ...precondition, fixtureOgImage: { ...guard, previous } });
    } else if (group === "updatedLabel") {
      const value = values.updatedLabel as { day?: unknown; show?: unknown } | undefined;
      const previous = currentAdmin.updatedLabelPreimage;
      if (!value || !previous || typeof value.show !== "boolean" ||
          !(value.day === null || typeof value.day === "string")) {
        throw new Error("NOTION_ARTICLE_FIXTURE_UPDATED_LABEL_NOTION_UNVERIFIED");
      }
      updated = await updateManagedArticle(articleId, { contentUpdatedAt: value.day, showUpdated: value.show },
        SYNC_ACTOR, currentAdmin.article, { ...precondition, fixtureUpdatedLabel: { ...guard, previous } });
    } else if (group === "takeaway") {
      const value = values.takeaway;
      const previous = currentAdmin.takeawayPreimage;
      if (!previous || !(value === null || typeof value === "string"))
        throw new Error("NOTION_ARTICLE_FIXTURE_TAKEAWAY_NOTION_UNVERIFIED");
      updated = await updateManagedArticle(articleId, { takeaway: value ?? "" }, SYNC_ACTOR, currentAdmin.article,
        { ...precondition, fixtureTakeaway: { ...guard, previous } });
    } else if (group === "topics") {
      const labels = notionTopicNames(currentNotion);
      const previous = currentAdmin.topicPreimage;
      if (!labels || !previous || JSON.stringify(labels) !== JSON.stringify(values.topics))
        throw new Error("NOTION_ARTICLE_FIXTURE_TOPICS_NOTION_UNVERIFIED");
      const topicIds = await resolveNotionArticleTopicIds(database, labels);
      const sameSource = await readSameNotion();
      const lastSource = await digestArticleEditorialValues(projectNotionArticleEditorialValues(sameSource.properties ?? {}));
      if (lastSource.topics !== currentNotionObservation.topics)
        throw new Error("NOTION_ARTICLE_FIXTURE_PREIMAGE_CHANGED");
      const desired = topicIds.map((id, i) => ({ id, label: labels[i], isActive: true as const }));
      expectedTopicIds = [...topicIds].sort((a, b) => a - b);
      updated = await updateManagedArticle(articleId, { topicIds }, SYNC_ACTOR, currentAdmin.article,
        { ...precondition, fixtureTopics: { ...guard, previous, desired } });
    } else {
      const value = values[group];
      const previousValue = currentAdmin.scalarValue;
      if (typeof previousValue !== "string" && typeof previousValue !== "number")
        throw new Error("NOTION_ARTICLE_FIXTURE_ADMIN_UNVERIFIED");
      if (group === "noindex" ? typeof value !== "boolean" : value !== null && typeof value !== "string")
        throw new Error("NOTION_ARTICLE_FIXTURE_NOTION_INCOMPLETE");
      updated = await updateManagedArticle(articleId, { [articleFixtureScalarInputKey(group)]: value ?? "" }, SYNC_ACTOR, currentAdmin.article, {
        ...precondition, fixtureScalar: { ...guard, group, previousValue },
      });
    }
    if (!updated) throw new Error("NOTION_ARTICLE_FIXTURE_WRITE_UNCONFIRMED");
    expectedAdminRevision = updated.updatedAt;
  }

  const freshNotionPage = await readSameNotion();
  const freshNotion = await digestArticleEditorialValues((await readNotionValues(freshNotionPage)).values);
  const freshAdmin = await readAdmin(freshNotionPage);
  const verified = verifyArticleEditorialReadback(plan, "toAdmin", freshNotion, freshAdmin.observation);
  if (freshAdmin.article.updatedAt !== expectedAdminRevision ||
      (expectedOgPointer && (freshAdmin.ogImagePreimage?.ogImageUrl !== expectedOgPointer.ogImageUrl ||
        freshAdmin.ogImagePreimage?.ogImageKey !== expectedOgPointer.ogImageKey)) ||
      (expectedHeroPointer && (freshAdmin.image !== expectedHeroPointer.image || freshAdmin.imageKey !== expectedHeroPointer.imageKey)) ||
      (expectedTopicIds && JSON.stringify(freshAdmin.topicPreimage?.map(topic => topic.id)) !== JSON.stringify(expectedTopicIds)) ||
      verified.unverified.length ||
      !Object.hasOwn(verified.confirmedEqual, group)) throw new Error("NOTION_ARTICLE_FIXTURE_READBACK_UNVERIFIED");
  if (verifyOnly) {
    const baseline = decodeArticleSeoReceipt(mapping.content_hash).agreedEditorial ?? {};
    if (!Object.hasOwn(baseline, group) || baseline[group] !== verified.confirmedEqual[group])
      throw Error("NOTION_ARTICLE_FIXTURE_BATCH_READBACK_UNVERIFIED");
    return "unchanged";
  }
  const receipt = await commitVerifiedArticleEditorialReceipt({ database, expectedMapping, readback: {
    notion: { pageId: freshNotionPage.id, observation: freshNotion },
    admin: { articleId, updatedAt: freshAdmin.article.updatedAt, observation: freshAdmin.observation },
    groups: [group],
  } });
  if (receipt.status !== "updated" && receipt.status !== "unchanged")
    throw new Error("NOTION_ARTICLE_FIXTURE_RECEIPT_UNVERIFIED");
  return preimages.toWrite.length ? "updated" : "unchanged";
}

type InboundFixtureGroup = InboundEditorialFixture["group"];
type InboundFixtureGroupResult = "updated" | "unchanged" | "review" | "unverified" | "notAttempted";

/** Shared, draft-only ingress. An unrepresentable group does not block or
 * acknowledge independent edits; identity, transport and races still stop it.
 */
async function syncInboundEditorialFixtureBatch(
  database: D1Database, bindings: NotionSyncBindings, page: NotionPage,
  fixture: Readonly<{ pair: InboundEditorialFixture["pair"]; groups: readonly InboundFixtureGroup[];
    requireUnapprovedDraft?: boolean }>,
): Promise<{ outcome: "verified" | "partial" | "unverified"; groups: Partial<Record<InboundFixtureGroup, InboundFixtureGroupResult>> }> {
  const { ARTICLE_EDITORIAL_GROUPS } = await import("./article-editorial-sync-plan.ts");
  const groups = [...fixture.groups];
  if (!groups.length || new Set(groups).size !== groups.length ||
      groups.some(group => !ARTICLE_EDITORIAL_GROUPS.includes(group))) {
    throw Error("NOTION_ARTICLE_FIXTURE_BATCH_GROUPS_INVALID");
  }
  const pair = { ...fixture.pair };
  const pageSnapshot = structuredClone(page);
  const requireUnapprovedDraft = fixture.requireUnapprovedDraft;
  const separateSources = groups.includes("sources");
  const results = Object.fromEntries(groups.map(group => [group, "notAttempted"])) as Partial<Record<InboundFixtureGroup, InboundFixtureGroupResult>>;
  for (const group of groups) {
    try {
      results[group] = await syncInboundEditorialFixture(database, bindings, pageSnapshot, { pair, group, requireUnapprovedDraft, separateSources });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      // These errors mean this group's format could not be represented
      // without changing its meaning. Each following group still rechecks the
      // exact Notion revision, Admin draft and mapping before its own write.
      const needsGroupReview = code === "NOTION_ARTICLE_FIXTURE_REVIEW_REQUIRED" ||
        (group === "body" && (
          code === "NOTION_ARTICLE_FIXTURE_BODY_NOTION_UNREPRESENTABLE" ||
          code === "NOTION_ARTICLE_FIXTURE_BODY_ADMIN_UNREPRESENTABLE" ||
          code === "NOTION_ARTICLE_FIXTURE_BODY_CONVERTER_MISMATCH"
        )) || (group === "hero" && (
          code === "NOTION_ARTICLE_FIXTURE_HERO_NOTION_UNREPRESENTABLE" ||
          code === "NOTION_ARTICLE_FIXTURE_HERO_ADMIN_UNREPRESENTABLE" ||
          code === "NOTION_ARTICLE_FIXTURE_HERO_HOST_UNSUPPORTED"
        ));
      if (needsGroupReview) {
        results[group] = "review";
        continue;
      }
      results[group] = "unverified";
      break;
    }
  }

  // Verify again after the last write, so a later editor update cannot make
  // a stale earlier per-field receipt pass the whole check.
  const [finalRevision, finalMapping] = await Promise.all([
    getManagedArticleById(pair.articleId), loadMapping(database, pageSnapshot.id),
  ]);
  for (const group of groups) {
    if (results[group] !== "updated" && results[group] !== "unchanged") continue;
    try {
      await syncInboundEditorialFixture(database, bindings, pageSnapshot, { pair, group, requireUnapprovedDraft, separateSources }, true);
    } catch {
      results[group] = "unverified";
    }
  }
  const [endingRevision, endingMapping] = await Promise.all([
    getManagedArticleById(pair.articleId), loadMapping(database, pageSnapshot.id),
  ]);
  if (!finalRevision || !endingRevision || finalRevision.updatedAt !== endingRevision.updatedAt ||
      endingRevision.status !== "draft" || endingRevision.publishedAt !== null ||
      !finalMapping || !endingMapping || finalMapping.article_id !== pair.articleId ||
      endingMapping.article_id !== pair.articleId || finalMapping.content_hash !== endingMapping.content_hash) {
    for (const group of groups) if (results[group] === "updated" || results[group] === "unchanged")
      results[group] = "unverified";
  }
  const verified = groups.filter(group => results[group] === "updated" || results[group] === "unchanged").length;
  return { outcome: verified === groups.length ? "verified" : verified ? "partial" : "unverified", groups: results };
}

async function syncOneNotionPage(
  database: D1Database,
  bindings: NotionSyncBindings,
  page: NotionPage,
  changedPropertyIds?: readonly string[],
  eventType?: string,
  fixture?: InboundEditorialFixture,
): Promise<"created" | "updated" | "unchanged" | "shadowObserved"> {
  if (fixture) return syncInboundEditorialFixture(database, bindings, page, fixture);
  if (bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR) {
    const shadow = await import("@/lib/notion-article-editorial-shadow");
    const pair = shadow.parseArticleEditorialShadowPair(bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR);
    if (pair && page.id.replaceAll("-", "").toLowerCase() === pair.notionPageId) {
      await observeInboundEditorialShadow(database, bindings, page, pair, shadow);
      return "shadowObserved";
    }
  }
  // An in-flight editor writeback is not a valid Notion import baseline.
  // Check schema existence to keep legacy imports safe while the article outbox is only an unnumbered proposal.
  const journalTable = await database.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'article_notion_editorial_outbox'",
  ).first<{ name: string }>();
  if (journalTable) {
    const pending = await database.prepare(
      "SELECT article_id FROM article_notion_editorial_outbox WHERE notion_page_id = ? LIMIT 1",
    ).bind(page.id).first<{ article_id: number }>();
    if (pending) throw new Error("NOTION_EDITORIAL_WRITEBACK_PENDING");
  }
  // Preserve the existing inbound projection; the article-specific protection
  // is independent of the old profile V3 rollout.
  const staged=bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text";
  if((staged||articleEditorWritebackEnabled(bindings))&&!articlePageOwned(bindings,page))throw Error("NOTION_ARTICLE_TARGET_UNSAFE");
  if(staged){const pending=await database.prepare("SELECT article_id FROM article_notion_sync m JOIN managed_articles a ON a.id=m.article_id WHERE m.notion_page_id LIKE 'first-copy:%' AND (CAST(m.article_id AS TEXT)=? OR a.slug=?) LIMIT 1").bind(richTextProperty(page,"Psipedia ID"),richTextProperty(page,"Slug")).first();if(pending)throw Error("NOTION_EDITORIAL_WRITEBACK_PENDING");}
  const mapping = await loadMapping(database, page.id);
  const previousReceipt=mapping?decodeArticleSeoReceipt(mapping.content_hash):null;
  const previousSeo = previousReceipt?.seo ?? null;
  const mirroredPromoIds=new Set(previousReceipt?.promoIds??[]);
  const mappedExisting = mapping ? await getManagedArticleById(Number(mapping.article_id)) : null;
  if(staged&&mapping&&mappedExisting&&richTextProperty(page,"Psipedia ID")!==String(mappedExisting.id))throw Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  const matchingPublished = mappedExisting?.status === "published" &&
    richTextProperty(page,"Psipedia ID") === String(mappedExisting.id) &&
    richTextProperty(page,"Slug") === mappedExisting.slug;
  let signedFields = articleSignedNotionFields(page, changedPropertyIds, eventType, staged, matchingPublished);
  if (mappedExisting?.status === "published" && signedFields?.size && !matchingPublished)
    throw new Error("NOTION_ARTICLE_IDENTITY_CONFLICT");
  // A verified edit to editorial content in Notion wins on that exact field,
  // not on the entire article. Unsigned sweeps apply changed Notion revisions.
  const scopedPublishedEdit = mayApplyPublishedNotionEdit({
    published: mappedExisting?.status === "published",
    matchesIdentity: matchingPublished,
    activeNotionPage: !page.archived && !page.in_trash,
    notionState: selectProperty(page,"Stav"),
    signedFields,
  });
  const legacyUnapprovedReady = !scopedPublishedEdit && selectProperty(page, "Stav") === "Ready"
    && !checkboxProperty(page, "Odoslať na Psipedia")
    && richTextProperty(page, "Sync chyba").includes("Prepojený článok už nie je Draft");
  // Never treat a delayed webhook or a periodic scan as permission to erase
  // an Admin save whose editorial receipt has not been confirmed.
  if(articleEditorWritebackEnabled(bindings)&&mapping&&mappedExisting&&hasPendingAdminArticleRevision(mappedExisting,mapping.last_synced_at)){
    throw Error("NOTION_EDITORIAL_WRITEBACK_PENDING");
  }
  // Existing mapped articles do not require the old manual send checkbox.
  if (mappedExisting?.status === "draft" && !articleEditorWritebackEnabled(bindings) && !checkboxProperty(page, "Odoslať na Psipedia")) return "unchanged";
  if (mappedExisting && signedFields && signedFields.size === 0) return "unchanged";
  // A past-due scheduled article is public but intentionally remains "scheduled"
  // in D1. A verified Ready link can edit that already public article without
  // changing either system's publication state or opting a draft into import.
  const dueScheduledPublishedMapping = Boolean(mappedExisting?.status === "scheduled"
    && effectiveArticleStatus(mappedExisting.status, mappedExisting.publishedAt) === "published"
    && !page.archived && !page.in_trash
    && richTextProperty(page, "Psipedia ID") === String(mappedExisting.id)
    && (selectProperty(page, "Stav") === "Publikované"
      || (selectProperty(page, "Stav") === "Ready"
        && richTextProperty(page, "Slug") === mappedExisting.slug)));
  // Candidates discovered through the new error retry cannot create drafts,
  // edit future schedules, or fall back to another article identity.
  if (!eventType && selectProperty(page, "Stav") === "Ready"
    && !checkboxProperty(page, "Odoslať na Psipedia")
    && richTextProperty(page, "Sync chyba") === "ARTICLE_STATUS_REVIEW_REQUIRED"
    && !dueScheduledPublishedMapping) return "unchanged";
  // Unapproved legacy Ready rows must never create a new draft or publish.
  if (legacyUnapprovedReady && (!mapping || mappedExisting?.status !== "published")) {
    return "unchanged";
  }
  // Review-only Notion drafts must not be treated as failed syncs. A public
  // canonical counterpart is the sole exception to their review-state gate.
  if (selectProperty(page, "Stav") === "Na kontrolu") {
    if (mapping && !mappedExisting) throw new Error("ARTICLE_MAPPING_ORPHAN");
    if (mapping && mappedExisting?.status !== "published") return "unchanged";
    if (!mapping) {
      const slug = richTextProperty(page, "Slug").trim();
      const published = slug ? await database.prepare(
        "SELECT id FROM managed_articles WHERE slug = ? AND status = 'published' LIMIT 1",
      ).bind(slug).first<{ id: number }>() : null;
      if (!published) return "unchanged";
    }
  }
  const blocks = await getPageBlocks(bindings, page.id);
  // Legacy article placements require the canonical mapped article for a
  // correct fallback; do not parse a mapped page without that context.
  const explicitSeo = signedFields
    ? articleSeoSignedChangedFields(page, changedPropertyIds ?? []) : undefined;
  if((staged || scopedPublishedEdit)&&signedFields){
    const fields:Record<string,[string,"title"|"rich_text"]>={title:["Názov","title"],excerpt:["Perex","rich_text"],socialCaption:["Popis na sociálne siete","rich_text"],imageCredit:["Kredit fotografie","rich_text"]};
    for(const key of signedFields){const field=fields[key];if(field){const raw=propertyRecord(page,field[0]);if(!raw||raw.type!==field[1]||raw.has_more===true||!Array.isArray(raw[field[1]])||(raw[field[1]] as unknown[]).length>=25)throw Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");notionEditorialPropertyText(raw,field[1]);}}
  }
  const proposed = notionPageToManagedArticleInput(
    page, blocks, mappedExisting ?? undefined, previousSeo, explicitSeo,
    signedFields?.has("imageCredit") ?? false,
  );
  const existing: ManagedArticle | null = mappedExisting
    ?? (mapping ? null : await findUnmappedCanonicalArticle(database, page, proposed));
  if (mapping && !existing) {
    throw new Error("Notion záznam je prepojený na chýbajúci článok v Psipedii.");
  }
  const explicitBreedPlacementChange = Boolean(existing && mapping &&
    signedFields?.has("category") &&
    isBreedArticlePlacementChange(existing, proposed) &&
    notionArticleBreedPlacement(existing) && notionArticleBreedPlacement(proposed));
  // An hourly poll is not evidence that a human intentionally changed placement.
  // Without a signed category edit, never acknowledge a mismatched breed category.
  if (existing && isBreedArticlePlacementChange(existing, proposed) &&
      !explicitBreedPlacementChange) {
    throw new Error("NOTION_ARTICLE_CATEGORY_EXPLICIT_CHANGE_REQUIRED");
  }
  if (existing && (existing.slug !== proposed.slug ||
      (existing.portalSection !== proposed.portalSection && !explicitBreedPlacementChange))) {
    throw new Error("ARTICLE_IDENTITY_REVIEW_REQUIRED");
  }
  const stagedScheduled=Boolean((staged||articleEditorWritebackEnabled(bindings))&&mapping&&existing?.status==="scheduled"&&articleEditorialPageApproved(bindings,existing.status,page));
  if (existing && existing.status !== "draft" && existing.status !== "published"
    && !dueScheduledPublishedMapping&&!stagedScheduled) {
    throw new Error("ARTICLE_STATUS_REVIEW_REQUIRED");
  }
  if (!existing && selectProperty(page, "Stav") === "Na kontrolu") return "unchanged";
  if(!(articleEditorWritebackEnabled(bindings)&&mapping&&existing))
    validateSyncGate(page, existing?.status === "published" || dueScheduledPublishedMapping||stagedScheduled);

  const sourcePayload = notionPageToManagedArticleInput(
    page, blocks, existing ?? undefined, previousSeo, explicitSeo,
    signedFields?.has("imageCredit") ?? false,
  );
  // Do not look up unrelated remote relations for a scoped update. Stale
  // Notion mappings must not block a change to an independent article field.
  const preserveBreedIds = existing && !signedFields?.has("relatedBreedIds") &&
    ((mapping && signedFields !== null) || existing.relatedBreedIds.length > 0);
  sourcePayload.relatedBreedIds = preserveBreedIds
    ? existing.relatedBreedIds : await resolveNotionArticleBreedIds(database, page, existing?.relatedBreedIds);
  let topicReceipt=previousReceipt?.topicNames;
  let inboundTopicIds:number[]|undefined;
  // Legacy rows without a topic receipt must not interpret an old empty
  // Notion property as an explicit clear. A signed edit or confirmed change
  // against a verified receipt may set or clear assignments.
  if(staged){
    const explicit=signedFields?.has("topicIds")===true;
    let names:string[]|undefined;
    try{names=notionTopicNames(page);}catch(error){if(explicit)throw error;}
    if(names===undefined&&explicit)throw Error("NOTION_ARTICLE_TOPIC_SCHEMA_MISMATCH");
    const changed=names!==undefined&&topicReceipt!==undefined&&JSON.stringify(names)!==JSON.stringify(topicReceipt);
    if(names!==undefined&&(!existing||explicit||signedFields===null&&changed)){
      inboundTopicIds=await resolveNotionArticleTopicIds(database,names);
      topicReceipt=names;
    }else if(names!==undefined&&existing&&JSON.stringify(names)===JSON.stringify(articleTopicNames(existing)))topicReceipt=names;
  }
  const articleModes = existing && mapping
    ? await readNotionFieldAuthorities(database,"articles") : {};
  // Keep the legacy source projection used in stored receipts. For D1 writes,
  // use the separate Perex cell on import or after a scoped property edit.
  // A sweep or unrelated edit cannot replace an existing canonical excerpt.
  const perex = richTextProperty(page, "Perex").trim();
  const explicitPerexEdit = signedFields?.has("excerpt");
  const perexProperty = propertyRecord(page, "Perex");
  const completePerex = perexProperty?.type === "rich_text" && perexProperty.has_more !== true
    && Array.isArray(perexProperty.rich_text);
  if (explicitPerexEdit && !completePerex) {
    throw new Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
  }
  const inboundPayload = {
    ...sourcePayload,
    ...(inboundTopicIds!==undefined?{topicIds:inboundTopicIds}:{}),
    excerpt: explicitPerexEdit || !existing
      ? (completePerex ? perex : sourcePayload.excerpt)
      : existing.excerpt,
  };
  const metadata = notionArticleMetadata(page, signedFields);
  Object.assign(inboundPayload, metadata, {
    // On a sweep, an empty legacy property does not clear an Admin value.
    imageCaption: metadata.imageCaption === undefined ? existing?.imageCaption : metadata.imageCaption,
    contentUpdatedAt: metadata.contentUpdatedAt === undefined ? existing?.contentUpdatedAt : metadata.contentUpdatedAt,
    showUpdated: metadata.showUpdated ?? existing?.showUpdated ?? false,
  });
  const authorityPayload = existing && mapping && signedFields === null
    ? applyArticleAuthority(inboundPayload,existing,articleModes) : inboundPayload;
  let basePayload = existing && mapping && signedFields !== null
    ? (staged?preserveNotionUnrepresentableStyles(articleApplySignedFields(inboundPayload,existing,signedFields),existing,{}):articleApplySignedFields(inboundPayload, existing, signedFields))
    : existing && mapping
      ? preserveNotionUnrepresentableStyles(authorityPayload, existing, articleModes)
      : authorityPayload;
  // Notion manifests bypass the Admin's published-article-only picker.
  // Resolve related article blocks against the currently public canonical URL.
  await assertPublishedRelatedBlocks(
    basePayload.blocks ?? [],
    basePayload.slug ?? "",
    async (slug) => {
      const published = await getPublishedArticle(slug);
      return published ? articleHref(published) : null;
    },
    SITE_URL,
  );
  const notionImageSourceUrl = urlProperty(page, "Hlavný obrázok URL");
  const notionImageFileIdentity = notionArticleMainImageSource(page).fileIdentity;
  const notionImageAlt = richTextProperty(page, "Alt text obrázka");
  const notionImageCreditUrl = urlProperty(page, "Zdroj obrázka");
  const contentHash = await sha256(JSON.stringify({
    payload: { ...sourcePayload, relatedBreedIds: [] },
    ...notionArticleBreedFingerprint(page),
    notionImageSourceUrl,
    ...(notionImageFileIdentity ? { notionImageFileIdentity } : {}),
    notionImageAlt,
    notionImageCreditUrl,
  }));
  // A missed topic webhook may be recovered from the confirmed topic delta
  // alone when all other remote content still matches the acknowledged hash.
  if(staged&&existing&&mapping&&signedFields===null&&inboundTopicIds!==undefined&&decodeArticleSeoReceipt(mapping.content_hash).hash===contentHash){
    signedFields=new Set<ArticleAuthorityKey>(["topicIds"]);
    basePayload=articleApplySignedFields(inboundPayload,existing,signedFields);
  }
  const now = new Date().toISOString();

  if (legacyUnapprovedReady) {
    // Metadata-only repair: keep the opt-in false and public content intact.
    if (!mapping || !existing || existing.status !== "published"
      || richTextProperty(page, "Psipedia ID") !== String(existing.id)) {
      throw new Error("ARTICLE_LEGACY_READY_IDENTITY_REVIEW_REQUIRED");
    }
    if (decodeArticleSeoReceipt(mapping.content_hash).hash !== contentHash) {
      throw new Error("ARTICLE_LEGACY_READY_CONTENT_REVIEW_REQUIRED");
    }
    const receiptTime = Date.parse(mapping.last_synced_at);
    const adminTime = Date.parse(existing.updatedAt);
    if (existing.updatedBy !== SYNC_ACTOR
      && (!Number.isFinite(receiptTime) || !Number.isFinite(adminTime)
        || adminTime > receiptTime)) {
      // Receipt-only repair is not permission to overwrite or acknowledge a newer Admin edit.
      return "unchanged";
    }
    await upsertMapping(database, page, existing.id, contentHash, now,previousReceipt?.promoIds,topicReceipt,previousReceipt?.agreedEditorial);
    await updateNotionSyncState(bindings, page.id, {
      state: "Synchronizované", articleId: existing.id, syncedAt: now,
    });
    return "unchanged";
  }

  if (existing) {
    // An echoed body event, or a background scan of a mapped article, must
    // not replay content. Actual mapped Notion user edits arrive by webhook.
    if(articleEditorWritebackEnabled(bindings)&&mapping&&(
      !eventType || eventType==="page.content_updated"&&decodeArticleSeoReceipt(mapping.content_hash).hash===contentHash
    )){
      if (!eventType && decodeArticleSeoReceipt(mapping.content_hash).hash === contentHash &&
          inboundTopicIds===undefined) {
        try {
          await repairConfirmedDraftSlugDiagnostic(database, bindings, page, contentHash,
            existing.slug, existing.portalSection, Boolean(journalTable));
        } catch {
          // A receipt-only repair is optional; a transient read/PATCH error
          // is not a new editorial conflict and must not overwrite the diagnostic.
          console.warn("NOTION_ARTICLE_SLUG_DIAGNOSTIC_RETRY_FAILED", { notionPageId: page.id });
        }
      }
      return "unchanged";
    }
    if (!signedFields && mapping && decodeArticleSeoReceipt(mapping.content_hash).hash === contentHash && inboundTopicIds===undefined) {
      // No new Notion edit: do not overwrite or acknowledge a newer Admin
      // revision. A subsequent Notion edit can flow in normally.
      const receiptTime = Date.parse(mapping.last_synced_at);
      const adminTime = Date.parse(existing.updatedAt);
      if (existing.updatedBy !== SYNC_ACTOR &&
        (!Number.isFinite(receiptTime) || !Number.isFinite(adminTime) || adminTime > receiptTime)) {
        return "unchanged";
      }
      if (selectProperty(page, "Sync stav") === "Synchronizované"
        && richTextProperty(page, "Psipedia ID") === String(existing.id)) {
        // The first safe read of an old hash-only row establishes the raw SEO
        // baseline without treating legacy empty Notion fields as clears.
        if (!previousSeo||JSON.stringify(previousReceipt?.topicNames)!==JSON.stringify(topicReceipt)) await upsertMapping(database, page, existing.id, contentHash, now,previousReceipt?.promoIds,topicReceipt,previousReceipt?.agreedEditorial);
        return "unchanged"; // No metadata-only writeback loop.
      }
      await upsertMapping(database, page, existing.id, contentHash, now,previousReceipt?.promoIds,topicReceipt,previousReceipt?.agreedEditorial);
      await updateNotionSyncState(bindings, page.id, {
        state: "Synchronizované",
        articleId: existing.id,
        syncedAt: now,
      });
      return "unchanged";
    }

    // A changed Notion revision can update editorial fields regardless of prior Admin edits.
    if (existing.status === "published" || dueScheduledPublishedMapping||stagedScheduled) {
      // The article remains public with its original URL, assets, topic
      // relations, author and moderation state. Only Notion editorial fields
      // (body, intro, title, excerpt, SEO and social caption) flow inbound.
      const publishedPayload: ManagedArticleInput = {
        ...existing,
        ...basePayload,
        status: existing.status,
        publishedAt: existing.publishedAt,
        slug: existing.slug,
        category: explicitBreedPlacementChange ? basePayload.category : existing.category,
        portalSection: explicitBreedPlacementChange ? basePayload.portalSection : existing.portalSection,
        portalSubpage: explicitBreedPlacementChange ? basePayload.portalSubpage : existing.portalSubpage,
        newsCategory: explicitBreedPlacementChange ? basePayload.newsCategory : existing.newsCategory,
        accent: existing.accent,
        author: existing.author,
        authorProfileId: existing.authorProfileId,
        relatedBreedIds: signedFields?.has("relatedBreedIds")
          ? (basePayload.relatedBreedIds ?? existing.relatedBreedIds) : existing.relatedBreedIds,
        sections: existing.sections,
        sources: existing.sources,
        takeaway: existing.takeaway,
        takeawayRichText: existing.takeawayRichText,
        imageUrl: existing.image,
        imageKey: existing.imageKey,
        // The published image stays in place. Keep its attribution unless a
        // webhook explicitly reports an edit to the credit text.
        imageCredit: signedFields?.has("imageCredit") ? basePayload.imageCredit : existing.imageCredit,
        imageCreditUrl: existing.imageCreditUrl,
        contentUpdatedAt: scopedPublishedEdit && !signedFields?.has("contentUpdatedAt")
          ? existing.contentUpdatedAt
          : propertyRecord(page, ARTICLE_NOTION_METADATA.contentUpdatedAt) ? basePayload.contentUpdatedAt : now,
        blocks: staged&&signedFields&&!signedFields.has("blocks")?existing.blocks:staged?preserveArticlePromoBlocks((existing.blocks??[]).filter(block=>!mirroredPromoIds.has(block.id)),basePayload.blocks??[]):preserveArticlePromoBlocks(existing.blocks ?? [], basePayload.blocks ?? []),
      };
      if (scopedPublishedEdit && signedFields?.has("imageCreditUrl")) {
        const source = propertyRecord(page, "Zdroj obrázka");
        if (source?.type !== "url" || (source.url !== null && typeof source.url !== "string"))
          throw new Error("NOTION_ARTICLE_PROPERTY_INCOMPLETE");
        const raw = urlProperty(page, "Zdroj obrázka");
        const valid = raw ? sanitizeEditorialHref(raw, false) : "";
        if (raw && !valid) throw new Error("NOTION_ARTICLE_IMAGE_SOURCE_INVALID");
        publishedPayload.imageCreditUrl = valid || null;
      }
      const preparedHero=(staged||scopedPublishedEdit)&&signedFields&&(signedFields.has("imageUrl")||signedFields.has("imageAlt"))
        ?await prepareV3SignedArticleHero(bindings,page,publishedPayload,existing,signedFields):{payload:publishedPayload,uploadedKey:null,replacedKeys:[]};
      let updated:Awaited<ReturnType<typeof updateManagedArticle>>;
      try {
        if (scopedPublishedEdit) {
          const latest = await notionRequest<NotionPage>(bindings,"/pages/"+encodeURIComponent(page.id));
          const latestBlocks = await getPageBlocks(bindings,page.id);
          if (latest.id !== page.id || latest.archived || latest.in_trash || latest.last_edited_time !== page.last_edited_time ||
              JSON.stringify(latest.properties) !== JSON.stringify(page.properties) ||
              JSON.stringify(latestBlocks) !== JSON.stringify(blocks)) throw new Error("NOTION_ARTICLE_EDITORIAL_CHANGED_DURING_SYNC");
          const replacedHero = signedFields?.has("imageUrl") &&
            (preparedHero.payload.imageUrl !== existing.image || preparedHero.payload.imageKey !== existing.imageKey);
          if (replacedHero) {
            // Do not attribute a replacement image to the previous photographer.
            if (!signedFields?.has("imageCredit")) preparedHero.payload.imageCredit = null;
            if (!signedFields?.has("imageCreditUrl")) preparedHero.payload.imageCreditUrl = null;
            if (!signedFields?.has("imageCaption")) preparedHero.payload.imageCaption = null;
            if (!signedFields?.has("imageAlt")) preparedHero.payload.imageAlt = null;
          }
        }
        updated = await updateManagedArticle(existing.id, preparedHero.payload, SYNC_ACTOR, existing, {
        updatedAt: existing.updatedAt,
        // Guard the stored lifecycle as well as updated_at. Past-due scheduled
        // content edits must not turn into a reschedule or an accidental publish.
        status: existing.status==="scheduled" ? "scheduled" : undefined,
        ...(scopedPublishedEdit ? { status: "published" as const } : {}),
        allowPastDueScheduledContentEdit: existing.status==="scheduled"&&effectiveArticleStatus(existing.status,existing.publishedAt)==="published",
        keepEmptyContentUpdatedAt: publishedPayload.contentUpdatedAt === null,
      });
      }catch(error){await cleanupImageKeys(bindings.BUCKET,[preparedHero.uploadedKey]);throw error;}
      if (!updated){await cleanupImageKeys(bindings.BUCKET,[preparedHero.uploadedKey]);throw new Error("ARTICLE_PUBLISHED_UPDATE_FAILED");}
      // A signed property event reads the whole Notion page, but deliberately
      // does not write its body. If a body edit arrived first in Notion and
      // its webhook arrives later, the full snapshot must not mark it as an
      // echo. Keep the prior digest until the signed body write has landed.
      const acknowledgedHash = articleEditorWritebackEnabled(bindings) &&
        signedFields && !signedFields.has("blocks") && previousReceipt &&
        (sourcePayload.intro !== updated.intro ||
          JSON.stringify(sourcePayload.introRichText ?? null) !== JSON.stringify(updated.introRichText ?? null) ||
          JSON.stringify(sourcePayload.blocks ?? []) !== JSON.stringify(updated.blocks ?? [])) ? previousReceipt.hash : contentHash;
      await upsertMapping(database, page, updated.id, acknowledgedHash, now,previousReceipt?.promoIds,topicReceipt,previousReceipt?.agreedEditorial);
      await updateNotionSyncState(bindings, page.id, {
        state: "Synchronizované", articleId: updated.id, syncedAt: now,
      });
      return "updated";
    }
    const preservedPayload: ManagedArticleInput = {
      ...basePayload,
      // The Notion parser supplies creation defaults for these Admin fields.
      // An existing draft must keep its editorial data during a periodic import.
      accent: existing.accent,
      author: existing.author,
      authorProfileId: existing.authorProfileId,
      takeaway: existing.takeaway,
      takeawayRichText: existing.takeawayRichText,
      sections: existing.sections,
      sources: existing.sources,
      contentUpdatedAt: basePayload.contentUpdatedAt === undefined ? existing.contentUpdatedAt : basePayload.contentUpdatedAt,
      blocks: staged&&signedFields&&!signedFields.has("blocks")?existing.blocks:staged?preserveArticlePromoBlocks((existing.blocks??[]).filter(block=>!mirroredPromoIds.has(block.id)),basePayload.blocks??[]):preserveArticlePromoBlocks(existing.blocks ?? [], basePayload.blocks ?? []),
    };
    const previouslyClearedOg = previousSeo?.ogImageUrl === "" &&
      !urlProperty(page, SEO.ogImageUrl.name) &&
      !existing.seo?.ogImage && !existing.ogImageKey;
    let prepared = signedFields ? {
      payload: {
        ...preservedPayload,
        imageUrl: existing.image,
        imageKey: existing.imageKey,
        imageAlt: existing.imageAlt,
        imageCreditUrl: existing.imageCreditUrl,
        ogImageUrl: signedFields.has("ogImageUrl") ? preservedPayload.ogImageUrl : existing.seo?.ogImage,
        ogImageKey: signedFields.has("ogImageUrl") ? null : existing.ogImageKey,
      }, uploadedKey: null, replacedKeys: [],
    } : await prepareNotionMainImage(bindings, page, preservedPayload, existing,
      articleSeoExplicitClears(page, previousSeo).has("ogImageUrl") || previouslyClearedOg);
    if(staged&&signedFields&&(signedFields.has("imageUrl")||signedFields.has("imageAlt")))
      prepared=await prepareV3SignedArticleHero(bindings,page,prepared.payload,existing,signedFields);
    let updated: Awaited<ReturnType<typeof updateManagedArticle>> | null = null;
    try {
      updated = await updateManagedArticle(existing.id, prepared.payload, SYNC_ACTOR, existing, {
        updatedAt: existing.updatedAt,
        status: "draft",
        keepEmptyContentUpdatedAt: prepared.payload.contentUpdatedAt === null,
      });
    } catch (error) {
      await cleanupImageKeys(bindings.BUCKET, [prepared.uploadedKey]);
      throw error;
    }
    if (!updated) {
      await cleanupImageKeys(bindings.BUCKET, [prepared.uploadedKey]);
      throw new Error("Prepojený článok sa nepodarilo aktualizovať.");
    }
    await cleanupImageKeys(bindings.BUCKET, prepared.replacedKeys);
    await upsertMapping(database, page, updated.id, contentHash, now,previousReceipt?.promoIds,topicReceipt,previousReceipt?.agreedEditorial);
    await updateNotionSyncState(bindings, page.id, {
      state: "Synchronizované",
      articleId: updated.id,
      syncedAt: now,
    });
    return "updated";
  }

  if ((selectProperty(page, "Stav") !== "Ready" && selectProperty(page, "Stav") !== "Draft") || !checkboxProperty(page, "Odoslať na Psipedia")) {
    throw new Error("ARTICLE_CREATE_REQUIRES_READY_OR_DRAFT");
  }
  if(staged){
    const similarity=await findSimilarArticles(database,basePayload).catch(()=>null);
    const duplicate=similarity?strongArticleDuplicate(similarity):null;
    if(duplicate)console.warn("ARTICLE_POSSIBLE_DUPLICATE",{notionPageId:page.id,candidateId:duplicate.id});
    if(!similarity||similarity.incomplete)console.warn("ARTICLE_SIMILARITY_SCAN_INCOMPLETE",{notionPageId:page.id});
  }
  const prepared = await prepareNotionMainImage(bindings, page, basePayload);
  let created: Awaited<ReturnType<typeof createManagedArticle>> | null = null;
  try {
    created = await createManagedArticle(prepared.payload, SYNC_ACTOR);
    await upsertMapping(database, page, created.id, contentHash, now,undefined,topicReceipt);
  } catch (error) {
    if (created) {
      try {
        await deleteManagedArticle(created.id);
      } catch {
        // Keep the original sync failure as the primary error.
      }
    }
    await cleanupImageKeys(bindings.BUCKET, [prepared.uploadedKey]);
    if (isArticleSlugConflict(error)) {
      // The concurrent winner owns the content and Notion acknowledgement.
      // Do not write a losing conflict over that exact committed receipt.
      if (!created && await confirmedSamePageDraftReceipt(database, bindings, page,
        contentHash, prepared.payload.slug ?? "", prepared.payload.portalSection ?? "", false).catch(() => null)) {
        return "unchanged";
      }
      throw new Error(ARTICLE_SLUG_SYNC_ERROR);
    }
    throw error;
  }

  await updateNotionSyncState(bindings, page.id, {
    state: "Synchronizované",
    articleId: created.id,
    syncedAt: now,
  });
  return "created";
}

export async function runNotionArticleSyncSweep(args: {
  database: D1Database;
  bindings: NotionSyncBindings;
  targetPageId?: string;
  changedPropertyIds?: readonly string[];
  eventType?: string;
}): Promise<NotionArticleSyncSummary> {
  const summary: NotionArticleSyncSummary = {
    enabled: (args.bindings.NOTION_MIGRATION_PAUSED ?? "false") === "false" && flagEnabled(args.bindings.NOTION_ARTICLE_SYNC_ENABLED),
    scanned: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
  };
  if (!summary.enabled) return summary;

  let pages: NotionPage[];
  if (args.targetPageId !== undefined) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(args.targetPageId))
      throw new Error("NOTION_ARTICLE_TARGET_INVALID");
    const page = await notionRequest<NotionPage>(args.bindings, "/pages/" + encodeURIComponent(args.targetPageId));
    const dataSourceId = args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID?.trim() ?? "";
    if (page.id !== args.targetPageId || page.archived || page.in_trash
      || page.parent?.type !== "data_source_id" || !dataSourceId
      || page.parent.data_source_id?.replaceAll("-", "").toLowerCase() !== dataSourceId.replaceAll("-", "").toLowerCase())
      throw new Error("NOTION_ARTICLE_TARGET_UNSAFE");
    pages = [page];
  } else {
    pages = await listReadyNotionPages(args.bindings);
    if(args.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      try{
        const older=await rotateNotionDiscovery<NotionPage>({
          database:args.database,bindings:args.bindings,agenda:"articles",
          sourceId:args.bindings.NOTION_ARTICLES_DATA_SOURCE_ID!,limit:20,
          filter:{or:[
            {and:[{property:"Stav",select:{equals:"Ready"}},
              {property:"Odoslať na Psipedia",checkbox:{equals:true}}]},
            {and:[{property:"Stav",select:{equals:"Draft"}},
              {property:"Odoslať na Psipedia",checkbox:{equals:true}}]},
            {property:"Stav",select:{equals:"Publikované"}},
            {property:"Stav",select:{equals:"Na kontrolu"}},
          ]},
        });
        // Visit older candidates first so the existing 20-write cap cannot
        // indefinitely starve them. The editorial approval gate is unchanged.
        pages=mergeNotionDiscovery(older,pages);
      }catch{
        summary.failed++;
        console.warn("NOTION_DISCOVERY_ROTATION_FAILED",{agenda:"articles"});
      }
    }
  }
  // A single optional staging pair, not a second Notion connector or queue.
  // Non-targeted sweeps must not process the opted-in pair through old writes.
  const pilot = args.bindings.NOTION_ARTICLE_EDITORIAL_PILOT_PAIR
    ? (await import("@/lib/notion-article-editorial-shadow"))
      .parseArticleEditorialShadowPair(args.bindings.NOTION_ARTICLE_EDITORIAL_PILOT_PAIR)
    : null;
  for (const page of pages) {
    if (summary.created + summary.updated >= MAX_EDITORIAL_UPDATES_PER_SWEEP) break;
    if (await notionPageMustSkipInboundSync(args.database, page.id)) {
      // Only a verified target can distinguish a lifecycle hold from an empty scan.
      if (args.targetPageId === page.id) summary.targetGuarded = true;
      summary.unchanged += 1;
      continue;
    }
    summary.scanned += 1;
    try {
      if (pilot && page.id.replaceAll("-", "").toLowerCase() === pilot.notionPageId) {
        const fields: Readonly<Record<string, InboundFixtureGroup>> = {
          "Názov": "title", "Perex": "excerpt", "Popis na sociálne siete": "socialCaption",
          "SEO title": "seoTitle", "Meta description": "metaDescription",
          "Hlavné kľúčové slovo": "focusKeyword", "Noindex": "noindex",
          "OG title": "ogTitle", "OG popis": "ogDescription",
          "Titulný obrázok": "hero", "Hlavný obrázok URL": "hero",
          "Popis fotografie": "hero", "Alt text obrázka": "hero",
          "Kredit fotografie": "hero", "Zdroj obrázka": "hero",
          "OG obrázok": "ogImage", "Canonical URL": "canonicalOverride",
          "To najdôležitejšie": "takeaway", "Témy článku": "topics",
          "Prepojené plemená": "relatedBreeds",
          "Autor profil ID": "author", "Redakčný autor": "author",
          "Dátum poslednej aktualizácie": "updatedLabel", "Zobraziť aktualizáciu": "updatedLabel",
        };
        const propertyEdits = args.changedPropertyIds ?? [];
        const groups = new Set<InboundFixtureGroup>(["body", "seoTitle", "hero"]);
        const supportedPropertyEdit = args.eventType === "page.properties_updated" && propertyEdits.length > 0 &&
          propertyEdits.every(id => {
            const matches = Object.entries(page.properties ?? {}).filter(([, value]) =>
              typeof value === "object" && value !== null && "id" in value && value.id === id);
            if (matches.length !== 1 || !Object.hasOwn(fields, matches[0][0])) return false;
            groups.add(fields[matches[0][0]]);
            return true;
          });
        if (args.targetPageId !== page.id || args.bindings.NOTION_ARTICLE_EDITORIAL_SHADOW_PAIR ||
            !isUnapprovedNotionPilotDraft(page) ||
            (args.eventType !== "page.content_updated" && !supportedPropertyEdit)) {
          summary.reviewRequired = (summary.reviewRequired ?? 0) + 1;
          continue;
        }
        try {
          const rawBlocks = await getBlockChildren(args.bindings, page.id, true);
          const sources = await import("./article-editorial-fixture-sources.ts");
          // Include even a malformed recognized section so neither prose nor
          // sources can acknowledge it. An absent heading is not a clear.
          if (sources.hasNotionEditorialPublicSourceHeading(rawBlocks)) groups.add("sources");
        } catch {
          summary.failed += 1;
          continue;
        }
        const result = await syncInboundEditorialFixtureBatch(args.database, args.bindings, page, {
          pair: pilot, groups: [...groups], requireUnapprovedDraft: true,
        });
        if (result.outcome !== "verified") {
          if (Object.values(result.groups).includes("unverified")) summary.failed += 1;
          else summary.reviewRequired = (summary.reviewRequired ?? 0) + 1;
        } else if (Object.values(result.groups).includes("updated")) summary.updated += 1;
        else summary.unchanged += 1;
        continue;
      }
      const result = await syncOneNotionPage(args.database, args.bindings, page,
        args.changedPropertyIds, args.eventType);
      // The durable inbox treats reviewRequired as a held event, not a transfer.
      if (result === "shadowObserved") summary.reviewRequired = (summary.reviewRequired ?? 0) + 1;
      else summary[result] += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const requiresReview =
        message.startsWith("ARTICLE_DUPLICATE_REVIEW_REQUIRED:") ||
        message === "ARTICLE_IDENTITY_REVIEW_REQUIRED" ||
        message.startsWith("ARTICLE_IDENTITY_REVIEW_REQUIRED:") ||
        message === "ARTICLE_MAPPING_REVIEW_REQUIRED" ||
        message === "ARTICLE_LEGACY_READY_IDENTITY_REVIEW_REQUIRED" ||
        message === "ARTICLE_LEGACY_READY_CONTENT_REVIEW_REQUIRED";
      if (requiresReview) {
        summary.reviewRequired = (summary.reviewRequired ?? 0) + 1;
      } else {
        summary.failed += 1;
      }
      // The content-writeback outbox is authoritative while unfinished.
      // Do not overwrite its Notion status with an import-sweep error.
      if (message === "NOTION_EDITORIAL_WRITEBACK_PENDING") continue;
      if(args.bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&message==="NOTION_ARTICLE_TARGET_UNSAFE")continue;
      if (!requiresReview) {
        console.error(JSON.stringify({
          event: "notion_article_sync_failed",
          notionPageId: page.id,
          error: message,
        }));
      }
      // A repeated diagnostic PATCH changes last_edited_time and emits another webhook.
      if (selectProperty(page, "Sync stav") === "Chyba" &&
          richTextProperty(page, "Sync chyba") === message.slice(0, 1900)) continue;
      try {
        await updateNotionSyncState(args.bindings, page.id, {
          state: "Chyba",
          error: message,
        });
      } catch (writeBackError) {
        console.error(JSON.stringify({
          event: "notion_article_sync_writeback_failed",
          notionPageId: page.id,
          error: writeBackError instanceof Error ? writeBackError.message : String(writeBackError),
        }));
      }
    }
  }
  await recordNotionTransfer(args.database,"articles","NOTION_TO_ADMIN",summary.created+summary.updated);
  return summary;
}
