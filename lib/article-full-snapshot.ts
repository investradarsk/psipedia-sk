import type { ManagedArticle, ManagedArticleInput } from "./article-store";

/**
 * Canonical whole-article transfer model. Every input field is present;
 * null, empty string, false and [] are data, not omitted patch instructions.
 * This module does not consult previous content, approval state or a hash.
 * Runtime adapters must serialize jobs per identity and suppress their own
 * generated events. Do not activate an adapter before migration.
 */
export type ArticleFullSnapshot = Required<ManagedArticleInput>;

export function articleFullSnapshot(article: ManagedArticle): ArticleFullSnapshot {
  return {
    slug: article.slug,
    title: article.title,
    excerpt: article.excerpt,
    category: article.category,
    portalSection: article.portalSection,
    portalSubpage: article.portalSubpage ?? null,
    newsCategory: article.newsCategory ?? null,
    status: article.status,
    accent: article.accent,
    author: article.author,
    authorProfileId: article.authorProfileId,
    intro: article.intro,
    introRichText: article.introRichText,
    takeaway: article.takeaway,
    takeawayRichText: article.takeawayRichText,
    sections: article.sections ?? [],
    blocks: article.blocks ?? [],
    sources: article.sources ?? [],
    imageUrl: article.image ?? null,
    imageKey: article.imageKey,
    imageDisplay: article.imageDisplay ?? "auto",
    imageFocusX: article.imageFocusX ?? null,
    imageFocusY: article.imageFocusY ?? null,
    thumbnailImageDisplay: article.thumbnailImageDisplay ?? null,
    detailImageDisplay: article.detailImageDisplay ?? null,
    imageAlt: article.imageAlt ?? null,
    imageCaption: article.imageCaption ?? null,
    imageCredit: article.imageCredit ?? null,
    imageCreditUrl: article.imageCreditUrl ?? null,
    readingMinutes: article.readingMinutes,
    publishedAt: article.publishedAt,
    contentUpdatedAt: article.contentUpdatedAt,
    showUpdated: article.showUpdated,
    socialCaption: article.socialCaption,
    seoTitle: article.seo?.title ?? "",
    metaDescription: article.seo?.description ?? "",
    canonicalUrl: article.seo?.canonicalUrl ?? "",
    noindex: article.seo?.noindex ?? false,
    focusKeyword: article.seo?.focusKeyword ?? "",
    ogTitle: article.seo?.ogTitle ?? "",
    ogDescription: article.seo?.ogDescription ?? "",
    ogImageUrl: article.seo?.ogImage ?? null,
    ogImageKey: article.ogImageKey,
    relatedBreedIds: [...article.relatedBreedIds],
    topicIds: article.topics.map(topic => topic.id),
  };
}

// A compile-time exhaustive record: adding an input key requires a mapping.
export const ARTICLE_FULL_SNAPSHOT_KEYS = {
  slug: true, title: true, excerpt: true, category: true, portalSection: true,
  portalSubpage: true, newsCategory: true, status: true, accent: true,
  author: true, authorProfileId: true, intro: true, introRichText: true,
  takeaway: true, takeawayRichText: true, sections: true, blocks: true, sources: true,
  imageUrl: true, imageKey: true, imageDisplay: true, imageFocusX: true, imageFocusY: true,
  thumbnailImageDisplay: true, detailImageDisplay: true, imageAlt: true,
  imageCaption: true, imageCredit: true, imageCreditUrl: true, readingMinutes: true,
  publishedAt: true, contentUpdatedAt: true, showUpdated: true, socialCaption: true,
  seoTitle: true, metaDescription: true, canonicalUrl: true, noindex: true,
  focusKeyword: true, ogTitle: true, ogDescription: true, ogImageUrl: true,
  ogImageKey: true, relatedBreedIds: true, topicIds: true,
} as const satisfies Record<keyof ManagedArticleInput, true>;

/** Technical completeness, never a comparison with an older revision. */
export function assertCompleteArticleSnapshot(value: unknown): asserts value is ArticleFullSnapshot {
  if (!value || typeof value !== "object") throw Error("ARTICLE_SNAPSHOT_UNREADABLE");
  const row = value as Record<string, unknown>;
  for (const key of Object.keys(ARTICLE_FULL_SNAPSHOT_KEYS)) {
    if (!Object.hasOwn(row, key) || row[key] === undefined) {
      throw Error("ARTICLE_SNAPSHOT_MISSING_FIELD:" + key);
    }
  }
  if (!["draft", "scheduled", "published"].includes(String(row.status))) {
    throw Error("ARTICLE_SNAPSHOT_INVALID_STATUS");
  }
  for (const key of ["sections", "blocks", "sources", "relatedBreedIds", "topicIds"]) {
    if (!Array.isArray(row[key])) throw Error("ARTICLE_SNAPSHOT_INVALID_LIST:" + key);
  }
  for (const key of ["slug", "title", "excerpt", "category", "portalSection", "accent",
    "author", "intro", "takeaway", "socialCaption", "seoTitle", "metaDescription",
    "canonicalUrl", "focusKeyword", "ogTitle", "ogDescription"]) {
    if (typeof row[key] !== "string") throw Error("ARTICLE_SNAPSHOT_INVALID_TEXT:" + key);
  }
  for (const key of ["showUpdated", "noindex"]) {
    if (typeof row[key] !== "boolean") throw Error("ARTICLE_SNAPSHOT_INVALID_BOOLEAN:" + key);
  }
  if (typeof row.readingMinutes !== "number" || !Number.isFinite(row.readingMinutes)) {
    throw Error("ARTICLE_SNAPSHOT_INVALID_READING_MINUTES");
  }
}

export type ArticleSnapshotJob =
  | { source: "admin"; articleId: number }
  | { source: "notion"; notionPageId: string };

export type ArticleSnapshotAdapters = {
  readAdmin(articleId: number): Promise<ArticleFullSnapshot>;
  readNotion(notionPageId: string): Promise<ArticleFullSnapshot>;
  replaceNotion(articleId: number, snapshot: ArticleFullSnapshot): Promise<void>;
  replaceAdmin(notionPageId: string, snapshot: ArticleFullSnapshot): Promise<void>;
};

/**
 * Exactly one fresh source read and one destination replacement.
 * No destination read, no equality test, no per-field acknowledgement.
 * Any failure is thrown to the durable queue for retry. A later successful
 * delivery wins; an unreadable source never becomes an empty payload.
 */
export async function transferFullArticle(
  job: ArticleSnapshotJob,
  adapters: ArticleSnapshotAdapters,
): Promise<void> {
  if (job.source === "admin") {
    if (!Number.isSafeInteger(job.articleId) || job.articleId <= 0) throw Error("ARTICLE_ID_INVALID");
    const snapshot = await adapters.readAdmin(job.articleId);
    assertCompleteArticleSnapshot(snapshot);
    await adapters.replaceNotion(job.articleId, snapshot);
  } else {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(job.notionPageId)) {
      throw Error("NOTION_ARTICLE_ID_INVALID");
    }
    const snapshot = await adapters.readNotion(job.notionPageId);
    assertCompleteArticleSnapshot(snapshot);
    await adapters.replaceAdmin(job.notionPageId, snapshot);
  }
}
