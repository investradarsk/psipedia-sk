/**
 * Versioned baseline for the raw Notion SEO fields, stored inside the existing
 * article_notion_sync.content_hash TEXT column. No schema migration is needed.
 *
 * Older 64-char hashes remain readable but do not authorize clearing SEO.
 * An acknowledged sync upgrades its receipt, so future raw-empty transitions
 * (including Noindex true -> false) can be distinguished from legacy blanks.
 */
import { ARTICLE_NOTION_SEO_PROPERTIES as SEO } from "./notion-article-seo-properties";
import type { ArticleNotionSeoKey, ArticleSeoRemoteValues } from "./notion-article-seo-properties";

import { ARTICLE_EDITORIAL_GROUPS, type EditorialObservation } from "./article-editorial-sync-plan";

export type PublicSourceAppendWitness = {
  articleId: number; pageId: string; blockId: string; version: string; sourceDigest: string;
};

function readSourceAppendWitness(raw: unknown): PublicSourceAppendWitness | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("NOTION_ARTICLE_SOURCE_WITNESS_INVALID");
  const { articleId, pageId, blockId, version, sourceDigest } = raw as Partial<PublicSourceAppendWitness>;
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if (Object.keys(raw).length !== 5 || typeof articleId !== "number" || !Number.isSafeInteger(articleId) || articleId < 1 ||
      typeof pageId !== "string" || !uuid.test(pageId) || typeof blockId !== "string" || !uuid.test(blockId) ||
      typeof version !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(version) ||
      !Number.isFinite(Date.parse(version)) || typeof sourceDigest !== "string" || !/^[a-f0-9]{64}$/.test(sourceDigest))
    throw Error("NOTION_ARTICLE_SOURCE_WITNESS_INVALID");
  return { articleId, pageId, blockId, version, sourceDigest };
}

export type ArticleSeoReceipt = {
  hash: string;
  seo: ArticleSeoRemoteValues | null;
  promoIds?: string[];
  topicNames?: string[];
  /** A shared two-sided baseline, not the digest of a single Notion page. */
  agreedEditorial?: EditorialObservation;
  publicSourceAppend?: PublicSourceAppendWitness;
};
const PREFIX = "seo2:";

function verifiedEditorialBaseline(value: unknown): EditorialObservation | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("NOTION_ARTICLE_EDITORIAL_RECEIPT_INVALID");
  }
  const input = value as Record<string, unknown>;
  const known = new Set<string>(ARTICLE_EDITORIAL_GROUPS);
  if (Object.keys(input).some(group => !known.has(group))) {
    throw new Error("NOTION_ARTICLE_EDITORIAL_RECEIPT_INVALID");
  }
  const result: Partial<Record<typeof ARTICLE_EDITORIAL_GROUPS[number], string | null>> = {};
  // Stable order makes re-encoding an existing receipt deterministic for CAS.
  for (const group of ARTICLE_EDITORIAL_GROUPS) {
    if (!Object.hasOwn(input, group)) continue;
    const digest = input[group];
    if (digest !== null && (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))) {
      throw new Error("NOTION_ARTICLE_EDITORIAL_RECEIPT_INVALID");
    }
    result[group] = digest;
  }
  return result;
}

function safeValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Returns only fields genuinely present, never synthesizes missing columns. */
export function articleSeoRemoteValues(page: {properties?: Record<string, unknown>}): ArticleSeoRemoteValues {
  const result: ArticleSeoRemoteValues = {};
  for (const field of Object.keys(SEO) as ArticleNotionSeoKey[]) {
    const { name, type } = SEO[field];
    if (!Object.hasOwn(page.properties ?? {}, name)) continue;
    const raw = page.properties?.[name];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
    }
    const record = raw as Record<string, unknown>;
    if (record.type && record.type !== type) throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
    if (type === "checkbox") {
      if (typeof record.checkbox !== "boolean") throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
      result[field] = record.checkbox;
    } else if (type === "url") {
      if (record.url !== null && typeof record.url !== "string") {
        throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
      }
      result[field] = safeValue(record.url);
    } else {
      if (!Array.isArray(record.rich_text)) throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
      result[field] = record.rich_text.map(item => {
        if (!item || typeof item !== "object") throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
        const node = item as Record<string, unknown>;
        if (typeof node.plain_text === "string") return node.plain_text;
        const text = node.text;
        if (text && typeof text === "object" &&
            typeof (text as Record<string, unknown>).content === "string") {
          return (text as Record<string, string>).content;
        }
        throw new Error("NOTION_ARTICLE_SEO_TYPE_MISMATCH");
      }).join("").trim();
    }
  }
  return result;
}

/** Reads old hash-only receipts conservatively (no clear evidence). */
export function decodeArticleSeoReceipt(value: string): ArticleSeoReceipt {
  if (!value.startsWith(PREFIX)) return { hash: value, seo: null };
  try {
    const payload: unknown = JSON.parse(value.slice(PREFIX.length));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw Error();
    const decoded = payload as Record<string, unknown>;
    if (typeof decoded.hash !== "string" || !/^[0-9a-f]{64}$/i.test(decoded.hash) ||
        !decoded.seo || typeof decoded.seo !== "object" || Array.isArray(decoded.seo)) throw Error();
    const seo: ArticleSeoRemoteValues = {};
    for (const field of Object.keys(SEO) as ArticleNotionSeoKey[]) {
      const entry = (decoded.seo as Record<string, unknown>)[field];
      if (entry === undefined) continue;
      if ((field === "noindex" && typeof entry !== "boolean") ||
          (field !== "noindex" && typeof entry !== "string")) throw Error();
      (seo as Record<string, unknown>)[field] = entry;
    }
    const promoIds=decoded.promoIds;
    if(promoIds!==undefined&&(!Array.isArray(promoIds)||promoIds.length>250||promoIds.some(id=>typeof id!=="string"||!id)||new Set(promoIds).size!==promoIds.length))throw Error();
    const topicNames=decoded.topicNames;
    if(topicNames!==undefined&&(!Array.isArray(topicNames)||topicNames.length>=25||topicNames.some(name=>typeof name!=="string"||!name.trim())||new Set(topicNames).size!==topicNames.length))throw Error();
    const agreedEditorial = verifiedEditorialBaseline(decoded.agreedEditorial);
    const publicSourceAppend = readSourceAppendWitness(decoded.publicSourceAppend);
    return { hash: decoded.hash, seo, ...(publicSourceAppend ? { publicSourceAppend } : {}), ...(agreedEditorial !== undefined ? { agreedEditorial } : {}), ...(promoIds!==undefined?{promoIds:promoIds as string[]}:{}),...(topicNames!==undefined?{topicNames:(topicNames as string[]).sort()}:{}) };
  } catch {
    throw new Error("NOTION_ARTICLE_SEO_RECEIPT_INVALID");
  }
}

export function encodeArticleSeoReceipt(hash: string, page: {
  properties?: Record<string, unknown>
}, promoIds?:readonly string[],topicNames?:readonly string[], agreedEditorial?: EditorialObservation, publicSourceAppend?: PublicSourceAppendWitness): string {
  if(promoIds!==undefined&&(promoIds.length>250||promoIds.some(id=>typeof id!=="string"||!id)||new Set(promoIds).size!==promoIds.length))throw Error("NOTION_ARTICLE_PROMO_RECEIPT_INVALID");
  if (!/^[0-9a-f]{64}$/i.test(hash)) throw new Error("NOTION_ARTICLE_SEO_RECEIPT_INVALID");
  if(topicNames!==undefined&&(topicNames.length>=25||topicNames.some(name=>!name.trim())||new Set(topicNames).size!==topicNames.length))throw Error("NOTION_ARTICLE_TOPIC_RECEIPT_INVALID");
  const editorial = verifiedEditorialBaseline(agreedEditorial);
  const sourceProof = readSourceAppendWitness(publicSourceAppend);
  return PREFIX + JSON.stringify({ hash, ...(sourceProof ? { publicSourceAppend: sourceProof } : {}), ...(editorial !== undefined ? { agreedEditorial: editorial } : {}), seo: articleSeoRemoteValues(page), ...(promoIds!==undefined?{promoIds:[...promoIds]}:{}),...(topicNames!==undefined?{topicNames:[...topicNames].sort()}:{}) });
}

