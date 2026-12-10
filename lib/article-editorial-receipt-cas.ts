import {
  ARTICLE_EDITORIAL_GROUPS,
  planArticleEditorialSync,
  type ArticleEditorialGroup,
  type EditorialObservation,
} from "./article-editorial-sync-plan.ts";
import { decodeArticleSeoReceipt } from "./notion-article-seo-receipt.ts";

type MappingExpectation = Readonly<{
  articleId: number;
  /** Exact persisted ID, not a slug, name, or a separately normalized ID. */
  notionPageId: string;
  contentHash: string;
}>;

export type EditorialLifecycleWitness =
  | Readonly<{ status: "draft"; publishedAt: null }>
  | Readonly<{ status: "scheduled" | "published"; publishedAt: string }>;

export type VerifiedEditorialReadback = Readonly<{
  notion: Readonly<{ pageId: string; observation: EditorialObservation }>;
  admin: Readonly<{
    articleId: number;
    updatedAt: string;
    observation: EditorialObservation;
    // Older pilot callers explicitly remain restricted to never-published drafts.
    lifecycle?: EditorialLifecycleWitness;
  }>;
  /** Only groups whose expected digest was already confirmed by the caller. */
  groups: readonly ArticleEditorialGroup[];
}>;

type CommitReceiptResult =
  | { status: "updated"; groups: readonly ArticleEditorialGroup[] }
  | { status: "unchanged"; groups: readonly ArticleEditorialGroup[] }
  | { status: "conflict" | "unverified" | "legacy-receipt" };

const notionPageId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const receiptPrefix = "seo2:";
const guardedPair = `
  WHERE notion_page_id = ?1 AND article_id = ?2 AND content_hash = ?3
    AND EXISTS (
      SELECT 1 FROM managed_articles
      WHERE id = ?2 AND updated_at = ?4 AND status = ?5 AND published_at IS ?6
    )
    AND NOT EXISTS (
      SELECT 1 FROM article_notion_editorial_outbox
      WHERE notion_page_id = ?1 OR article_id = ?2
    )
`;

/**
 * An internal receipt persistence primitive, not a transfer runner. The caller
 * must pass separately read, semantically verified provider observations from
 * after the operation. Neither planned writes nor one provider's preview prove
 * equality. This advances only the bounded common baseline, never either
 * article, publication, legacy receipt timestamp, or synchronization status.
 */
export async function commitVerifiedArticleEditorialReceipt(args: {
  database: Pick<D1Database, "prepare">;
  expectedMapping: MappingExpectation;
  readback: VerifiedEditorialReadback;
}): Promise<CommitReceiptResult> {
  const { database, expectedMapping: mapping, readback } = args;
  const { groups, notion, admin } = readback;
  const lifecycle = admin.lifecycle === undefined ? { status: "draft", publishedAt: null } : admin.lifecycle;
  if (!Number.isSafeInteger(mapping.articleId) || mapping.articleId < 1 ||
      !notionPageId.test(mapping.notionPageId) || notion.pageId !== mapping.notionPageId ||
      admin.articleId !== mapping.articleId || typeof admin.updatedAt !== "string" ||
      !admin.updatedAt.trim()) return { status: "unverified" };
  if (!lifecycle || (lifecycle.status === "draft"
    ? lifecycle.publishedAt !== null
    : (lifecycle.status !== "scheduled" && lifecycle.status !== "published") ||
      typeof lifecycle.publishedAt !== "string" || !Number.isFinite(Date.parse(lifecycle.publishedAt)))) {
    return { status: "unverified" };
  }
  if (!groups.length) return { status: "unverified" };

  // Do not turn old hash-only mappings into an SEO acknowledgement with
  // fabricated raw cells. The previous trusted receipt format must exist.
  if (!mapping.contentHash.startsWith(receiptPrefix)) return { status: "legacy-receipt" };
  const existing = decodeArticleSeoReceipt(mapping.contentHash);
  const oldCommon = existing.agreedEditorial ?? {};
  const selected = new Set(groups);
  const { confirmedEqual } = planArticleEditorialSync(notion.observation, admin.observation, oldCommon, groups);
  const confirmed = ARTICLE_EDITORIAL_GROUPS.filter(group => selected.has(group) &&
    Object.hasOwn(confirmedEqual, group));
  if (confirmed.length !== selected.size) return { status: "unverified" };

  const guard = [mapping.notionPageId, mapping.articleId, mapping.contentHash, admin.updatedAt,
    lifecycle.status, lifecycle.publishedAt] as const;
  if (confirmed.every(group => Object.hasOwn(oldCommon, group) && oldCommon[group] === confirmedEqual[group])) {
    // Even an idempotent result must prove that this receipt and the read-back
    // Admin revision are still current and no competing journal owns the pair.
    const exists = await database.prepare("SELECT 1 AS verified FROM article_notion_sync" + guardedPair)
      .bind(...guard).first<{ verified: number }>();
    return exists?.verified === 1 ? { status: "unchanged", groups: confirmed } : { status: "conflict" };
  }

  const agreedEditorial = Object.fromEntries(ARTICLE_EDITORIAL_GROUPS.flatMap(group => {
    if (Object.hasOwn(confirmedEqual, group)) return [[group, confirmedEqual[group]]];
    if (Object.hasOwn(oldCommon, group)) return [[group, oldCommon[group]]];
    return [];
  }));
  // Preserve the rest of the validated envelope, including legacy SEO/promo/
  // topic data and any future metadata unrelated to the common digest map.
  const stored = JSON.parse(mapping.contentHash.slice(receiptPrefix.length));
  const next = receiptPrefix + JSON.stringify({ ...stored, agreedEditorial });
  decodeArticleSeoReceipt(next);
  const updated = await database.prepare("UPDATE article_notion_sync SET content_hash = ?7" + guardedPair)
    .bind(...guard, next).run();
  if (!updated.success || (updated.meta?.changes !== 1 && updated.meta?.changes !== 0)) {
    throw new Error("NOTION_ARTICLE_EDITORIAL_RECEIPT_WRITE_UNCONFIRMED");
  }
  return updated.meta.changes === 1 ? { status: "updated", groups: confirmed } : { status: "conflict" };
}
