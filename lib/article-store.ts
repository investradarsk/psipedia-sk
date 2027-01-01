import { auditedArticleGroup, effectiveBreedArticleCtes } from "./audited-breed-article-relations.ts";
import { findSimilarArticles, strongArticleDuplicate } from "./article-similarity-review.ts";
import { publicationV3Enabled } from "./publication-readiness-v3.ts";
import { isIsoDay } from "./article-publication-dates.ts";
import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { env } from "cloudflare:workers";
import { cache } from "react";
import { normalizeSmartImageMode, normalizeImageFocus, type SmartImageMode } from "@/lib/smart-image";
import { hasCompletePublicPhotoCredit } from "@/lib/public-editorial-guard";
import { normalizeImageDisplayConfig, readImageDisplayConfig, type ImageDisplayConfig } from "@/lib/image-display";
import { articles as seedArticles, type Article, type ArticleSection, type ArticleSource } from "@/lib/content";
import {
  getPortalSubpage,
  isArticlePortalSection,
  type ArticlePortalSection,
} from "@/lib/portal";
import { isNewsCategory, type NewsCategorySlug } from "@/lib/news";
import { newsQuerySlug, newsSearchLike } from "@/lib/news-archive";
import { ARTICLE_ARCHIVE_PAGE_SIZE, archiveArticleMatches, buildArticleArchiveFilter, type ArticleArchiveState } from "@/lib/article-archive";
import { getManagedPortalSection, getManagedPortalSubpage } from "@/lib/section-store";
import { articleDraftFacebookScheduleQueries } from "./facebook-article-web-schedule.ts";
import { articleCategoryForPortalPlacement } from "@/lib/article-subsection-taxonomy";
import {
  articleBlockSources,
  legacyArticleBlocks,
  normalizeArticleBlocks,
  publicArticleBlocks,
  type ArticleBlock,
} from "@/lib/article-blocks";
import {
  ArticlePublishIntegrityError,
  assessArticleContentQa,
  blockerIssues,
  type ArticleQaIssue,
} from "@/lib/article-content-qa";
import { getEditorialAuthorProfile, resolveArticleAuthorSelection } from "@/lib/editorial-authors";
import {
  editorialRichTextPlainText,
  legacyRichTextToDocument,
  normalizeEditorialRichText,
  type EditorialRichTextDocument,
} from "@/lib/editorial-content";
import { normalizeEditorialExternalVideo } from "@/lib/editorial-video";
import { buildArticleAdminListQuery, type ArticleAdminDirection, type ArticleAdminSort, type ArticleAdminStatus, type ArticleFacebookShareFilter } from "@/lib/article-admin-query";
import { articleEffectiveStatusSql } from "@/lib/article-effective-status";
import type { AdminListAvailability } from "@/lib/admin-list-query";
import {
  getArticleTopicsByArticleId,
  replaceArticleTopicStatements,
  replaceArticleTopicStatementsBySlug,
  validateArticleTopicIds,
  type ArticleTopic,
} from "@/lib/article-topics";

export type ArticleStatus = "draft" | "scheduled" | "published";

export class ArticleUpdateConflictError extends Error {
  constructor() {
    super("Článok sa medzičasom zmenil. Obnov editor a skontroluj nové údaje pred uložením.");
    this.name = "ArticleUpdateConflictError";
  }
}

export class ArticleRescheduleConflictError extends Error {
  constructor() {
    super("Článok sa medzičasom zmenil alebo už nie je dostupný na plánovanie. Obnov detail a skús to znova.");
    this.name = "ArticleRescheduleConflictError";
  }
}

export type ManagedArticle = Article & {
  id: number;
  portalSection: ArticlePortalSection;
  status: ArticleStatus;
  imageKey: string | null;
  ogImageKey: string | null;
  readingMinutes: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  contentUpdatedAt: string | null;
  showUpdated: boolean;
  socialCaption: string;
  createdBy: string;
  updatedBy: string;
  relatedBreedIds: number[];
  topics: ArticleTopic[];
  authorProfileId: number | null;
  introRichText: EditorialRichTextDocument;
  takeawayRichText: EditorialRichTextDocument;
};

export type ManagedArticleSummary = Pick<
  ManagedArticle,
  | "id"
  | "slug"
  | "title"
  | "excerpt"
  | "category"
  | "portalSection"
  | "newsCategory"
  | "status"
  | "accent"
  | "image"
  | "imageDisplay"
  | "imageFocusX"
  | "imageFocusY"
  | "thumbnailImageDisplay"
  | "detailImageDisplay"
  | "updatedAt"
>;

export type ManagedArticleSummaryPage = {
  articles: ManagedArticleSummary[];
  counts: {
    total: number;
    published: number;
    scheduled: number;
    draft: number;
  };
  resultCount: number;
  availability: AdminListAvailability;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type ManagedArticleInput = {
  slug?: string;
  title?: string;
  excerpt?: string;
  category?: string;
  portalSection?: string;
  portalSubpage?: string | null;
  newsCategory?: string | null;
  status?: string;
  accent?: string;
  author?: string;
  authorProfileId?: number | null;
  intro?: string;
  introRichText?: EditorialRichTextDocument | null;
  takeaway?: string;
  takeawayRichText?: EditorialRichTextDocument | null;
  sections?: ArticleSection[];
  blocks?: ArticleBlock[];
  sources?: ArticleSource[];
  imageUrl?: string | null;
  imageKey?: string | null;
  imageDisplay?: SmartImageMode;
  imageFocusX?: number | null;
  imageFocusY?: number | null;
  thumbnailImageDisplay?: ImageDisplayConfig | null;
  detailImageDisplay?: ImageDisplayConfig | null;
  imageAlt?: string | null;
  imageCaption?: string | null;
  imageCredit?: string | null;
  imageCreditUrl?: string | null;
  readingMinutes?: number;
  publishedAt?: string | null;
  contentUpdatedAt?: string | null;
  showUpdated?: boolean;
  socialCaption?: string;
  seoTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  noindex?: boolean;
  focusKeyword?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImageUrl?: string | null;
  ogImageKey?: string | null;
  relatedBreedIds?: number[];
  topicIds?: number[];
};

type ArticleRow = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  portal_section: string;
  portal_subpage: string | null;
  news_category: string | null;
  status: string;
  accent: string;
  author: string;
  author_profile_id: number | null;
  intro: string;
  intro_rich_text_json: string | null;
  takeaway: string;
  takeaway_rich_text_json: string | null;
  sources_json: string;
  blocks_json: string;
  image_url: string | null;
  image_key: string | null;
  image_display: string;
  image_focus_x: number | null;
  image_focus_y: number | null;
  thumbnail_display_json?: string | null;
  detail_display_json?: string | null;
  image_alt: string | null;
  image_caption: string | null;
  image_credit: string | null;
  image_credit_url: string | null;
  reading_minutes: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  created_by: string;
  updated_by: string;
  content_updated_at: string | null;
  show_updated_label: number;
  social_caption?: string;
  seo_title: string;
  meta_description: string;
  canonical_url: string;
  noindex: number;
  focus_keyword: string;
  og_title: string;
  og_description: string;
  og_image_url: string | null;
  og_image_key: string | null;
};

type ArticleSummaryRow = {
  id?: number;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  portal_section: string;
  portal_subpage: string | null;
  news_category: string | null;
  status: string;
  accent: string;
  image_url: string | null;
  image_alt?: string | null;
  updated_at: string;  image_display: string;
  image_focus_x: number | null;
  image_focus_y: number | null;
  thumbnail_display_json?: string | null;
  detail_display_json?: string | null;

  published_at: string;
  reading_minutes: number;
};

type ArticleIndexRow = ArticleSummaryRow & {
  noindex: number;
  canonical_url: string;
};

type HomepageArticleRow = {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  portal_section: string;
  news_category: string | null;
  accent: string;
  image_url: string | null;
  image_alt?: string | null;
  reading_minutes: number;
  published_at: string;  image_display: string;
  image_focus_x: number | null;
  image_focus_y: number | null;
  thumbnail_display_json?: string | null;
  detail_display_json?: string | null;

};

type ArticleCountRow = {
  total: number;
  published: number;
  scheduled: number;
  draft: number;
};

type RuntimeBindings = {
  DB?: D1Database;
};

const ARTICLE_CATEGORIES = ["Výcvik", "Zdravie", "Výživa", "Život so psom", "Plemená"] as const;

function getD1Binding() {
  const runtime = env as unknown as RuntimeBindings;
  return runtime.DB && typeof runtime.DB.prepare === "function" ? runtime.DB : null;
}

function requireD1Binding() {
  const database = getD1Binding();
  if (!database) {
    throw new Error("Databáza redakcie zatiaľ nie je pripojená.");
  }
  return database;
}

async function ensureArticleStore(database: D1Database) {
  void database;
  // Production schema changes are applied by Wrangler migrations during
  // deployment. Never mutate or probe the schema from a page request: an
  // interrupted migration must not turn the whole admin into Worker 1101.
}

function parseJsonArray<T>(value: string, fallback: T[]) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function parseRichTextDocument(value: string | null | undefined, legacyValue: string) {
  if (value) {
    try {
      const normalized = normalizeEditorialRichText(JSON.parse(value));
      if (normalized) return normalized;
    } catch {
      // Fail closed to the escaped legacy text representation.
    }
  }
  return legacyRichTextToDocument(legacyValue);
}

function parseReadingMinutes(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 5;
}

function formatSlovakDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  const months = [
    "januára",
    "februára",
    "marca",
    "apríla",
    "mája",
    "júna",
    "júla",
    "augusta",
    "septembra",
    "októbra",
    "novembra",
    "decembra",
  ];
  return `${date.getUTCDate()}. ${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function rowToManagedArticle(row: ArticleRow, relatedBreedIds: number[] = [], topics: ArticleTopic[] = []): ManagedArticle {
  const createdAt = typeof row.created_at === "string" && row.created_at
    ? row.created_at
    : new Date(0).toISOString();
  const updatedAt = typeof row.updated_at === "string" && row.updated_at
    ? row.updated_at
    : createdAt;
  const publishedAt = typeof row.published_at === "string" && row.published_at
    ? row.published_at
    : createdAt;
  const sections: ArticleSection[] = [];
  const sources = parseJsonArray<ArticleSource>(row.sources_json, []);
  const storedBlocks = parseJsonArray<ArticleBlock>(row.blocks_json ?? "[]", []);
  const blocks = normalizeArticleBlocks(storedBlocks);
  const introRichText = parseRichTextDocument(row.intro_rich_text_json, row.intro);
  const takeawayRichText = parseRichTextDocument(row.takeaway_rich_text_json, row.takeaway);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category as Article["category"],
    portalSection: isArticlePortalSection(row.portal_section) ? row.portal_section : "clanky",
    portalSubpage: row.portal_subpage || undefined,
    newsCategory: row.news_category && isNewsCategory(row.news_category) ? row.news_category : undefined,
    date: formatSlovakDate(publishedAt),
    dateIso: publishedAt.slice(0, 10),
    updatedDate: formatSlovakDate(row.content_updated_at || updatedAt),
    updatedDateIso: (row.content_updated_at || updatedAt).slice(0, 10),
    readTime: `${row.reading_minutes} min`,
    image: row.image_url ?? undefined,
    imageDisplay: normalizeSmartImageMode(row.image_display),
    imageFocusX: row.image_focus_x ?? null,
    imageFocusY: row.image_focus_y ?? null,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    imageAlt: row.image_alt || undefined,
    imageCaption: row.image_caption || undefined,
    imageCredit: row.image_credit || undefined,
    imageCreditUrl: row.image_credit_url || undefined,
    accent: "forest" as const,
    author: row.author,
    authorProfileId: row.author_profile_id ?? null,
    intro: row.intro,
    introRichText,
    takeaway: row.takeaway,
    takeawayRichText,
    sections,
    sources,
    blocks,
    status: row.status === "published" ? "published" : row.status === "scheduled" ? "scheduled" : "draft",
    imageKey: row.image_key,
    ogImageKey: row.og_image_key ?? null,
    readingMinutes: row.reading_minutes,
    createdAt,
    updatedAt,
    publishedAt: row.published_at,
    contentUpdatedAt: row.content_updated_at ?? null,
    showUpdated: Boolean(row.show_updated_label),
    socialCaption: row.social_caption ?? "",
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    relatedBreedIds,
    topics,
    seo: {
      title: row.seo_title || undefined,
      description: row.meta_description || undefined,
      canonicalUrl: row.canonical_url || undefined,
      noindex: Boolean(row.noindex),
      focusKeyword: row.focus_keyword || undefined,
      ogTitle: row.og_title || undefined,
      ogDescription: row.og_description || undefined,
      ogImage: row.og_image_url || undefined,
    },
  };
}

function rowToManagedArticleSummary(row: ArticleSummaryRow): ManagedArticleSummary {
  return {
    id: row.id ?? 0,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category as Article["category"],
    portalSection: isArticlePortalSection(row.portal_section) ? row.portal_section : "clanky",
    newsCategory: row.news_category && isNewsCategory(row.news_category) ? row.news_category : undefined,
    status: row.status === "published" ? "published" : row.status === "scheduled" ? "scheduled" : "draft",
    accent: "forest" as const,
    image: row.image_url ?? undefined,
    imageDisplay: normalizeSmartImageMode(row.image_display),
    imageFocusX: row.image_focus_x ?? null,
    imageFocusY: row.image_focus_y ?? null,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    updatedAt: row.updated_at,
  };
}

function rowToPublishedArticleSummary(row: ArticleSummaryRow): Article {
  const publishedAt = row.published_at || row.updated_at || new Date(0).toISOString();
  return {
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category as Article["category"],
    portalSection: isArticlePortalSection(row.portal_section) ? row.portal_section : "clanky",
    portalSubpage: row.portal_subpage || undefined,
    newsCategory: row.news_category && isNewsCategory(row.news_category) ? row.news_category : undefined,
    date: formatSlovakDate(publishedAt),
    dateIso: publishedAt.slice(0, 10),
    publishedAtIso: row.published_at || undefined,
    updatedDate: formatSlovakDate(row.updated_at || publishedAt),
    updatedDateIso: (row.updated_at || publishedAt).slice(0, 10),
    readTime: `${row.reading_minutes} min`,
    image: row.image_url ?? undefined,
    imageAlt: row.image_alt?.trim() || undefined,
    imageDisplay: normalizeSmartImageMode(row.image_display),
    imageFocusX: row.image_focus_x ?? null,
    imageFocusY: row.image_focus_y ?? null,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    accent: "forest" as const,
    author: "Redakcia Psipedia",
    intro: "",
    takeaway: "",
    sections: [],
    sources: [],
    blocks: [],
  };
}

function rowToPublishedArticleIndex(row: ArticleIndexRow): Article {
  const article = rowToPublishedArticleSummary(row);
  return { ...article, seo: { noindex: Boolean(row.noindex), canonicalUrl: row.canonical_url || undefined } };
}

function rowToHomepageArticle(row: HomepageArticleRow): Article {
  const publishedAt = row.published_at || new Date(0).toISOString();
  return {
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category as Article["category"],
    portalSection: isArticlePortalSection(row.portal_section) ? row.portal_section : "clanky",
    newsCategory: row.news_category && isNewsCategory(row.news_category) ? row.news_category : undefined,
    date: formatSlovakDate(publishedAt),
    dateIso: publishedAt.slice(0, 10),
    updatedDate: formatSlovakDate(publishedAt),
    updatedDateIso: publishedAt.slice(0, 10),
    readTime: `${row.reading_minutes} min`,
    image: row.image_url ?? undefined,
    imageAlt: row.image_alt?.trim() || undefined,
    imageDisplay: normalizeSmartImageMode(row.image_display),
    imageFocusX: row.image_focus_x ?? null,
    imageFocusY: row.image_focus_y ?? null,
    thumbnailImageDisplay: readImageDisplayConfig(row.thumbnail_display_json, "thumbnail"),
    detailImageDisplay: readImageDisplayConfig(row.detail_display_json, "detail"),
    accent: "forest" as const,
    author: "Redakcia Psipedia",
    intro: "",
    takeaway: "",
    sections: [],
    sources: [],
  };
}

export function slugifyArticleTitle(value: string) {
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (normalized.length <= 90) return normalized;

  const candidate = normalized.slice(0, 90);
  const lastWordBoundary = candidate.lastIndexOf("-");
  return (lastWordBoundary >= 60 ? candidate.slice(0, lastWordBoundary) : candidate)
    .replace(/-+$/g, "");
}

async function relatedTargetQaIssues(
  database: D1Database,
  blocks: ArticleBlock[],
): Promise<ArticleQaIssue[]> {
  const issues: ArticleQaIssue[] = [];
  const now = new Date().toISOString();

  for (const block of blocks) {
    if (block.type !== "related" || !block.href.startsWith("/")) continue;
    const target = block.href.split(/[?#]/, 1)[0];
    const match = target.match(/^\/(clanky|steniatka|starostlivost|aktivity|novinky|recenzie)\/([^/]+)\/?$/);
    if (!match) {
      issues.push({
        code: "RELATED_TARGET_NOT_CANONICAL",
        field: "blocks.related",
        blockId: block.id,
        severity: "WARNING",
        message: "Súvisiaci cieľ nemá podporovaný canonical tvar.",
        suggestedAction: "Vyber publikovaný článok alebo existujúcu podsekciu portálu.",
      });
      continue;
    }

    const [, section, slug] = match;
    const managedSubpage = section !== "clanky" && section !== "novinky"
      ? await getManagedPortalSubpage(section as ArticlePortalSection, slug)
      : null;
    if (managedSubpage) continue;

    const row = await database.prepare(`
      SELECT id FROM managed_articles
      WHERE slug = ? AND portal_section = ?
        AND (status = 'published' OR (status = 'scheduled' AND published_at <= ?))
      LIMIT 1
    `).bind(slug, section, now).first<{ id: number }>();

    if (!row) {
      issues.push({
        code: "RELATED_TARGET_UNAVAILABLE",
        field: "blocks.related",
        blockId: block.id,
        severity: "WARNING",
        message: "Súvisiaci cieľ neexistuje ako verejne dostupný publikovaný článok ani podsekcia.",
        suggestedAction: "Vyber existujúci publikovaný canonical cieľ alebo blok odstráň.",
      });
    }
  }

  return issues;
}

function normalizeArticleSeoTitle(value?: string) { return boundedArticleText(value, 180); }

function boundedArticleText(value: string | undefined, limit: number) {
  return value?.trim().slice(0, limit) ?? "";
}

const articleSeoTextLimits = { metaDescription: 320, focusKeyword: 160, ogTitle: 180, ogDescription: 320 } as const;

function checkInlineArticleExcerptLength(excerpt: string) {
  if (excerpt.length > 700) throw new Error("Krátky popis môže mať najviac 700 znakov.");
}

function normalizeManagedArticleIntro(payload: ManagedArticleInput) {
  const supplied = normalizeEditorialRichText(payload.introRichText);
  const intro = payload.intro?.trim() || editorialRichTextPlainText(supplied);
  return { intro, introRichText: supplied ?? legacyRichTextToDocument(intro) };
}

function normalizeManagedArticleBlocks(payload: ManagedArticleInput) {
  return publicArticleBlocks(normalizeArticleBlocks(payload.blocks ?? legacyArticleBlocks(payload.sections ?? [], payload.sources ?? [])), {
    hasImageCredit: hasCompletePublicPhotoCredit(payload.imageCredit, payload.imageCreditUrl),
  });
}

function normalizeArticleContentUpdatedAt(value: string | null | undefined, show: boolean | undefined, keepEmpty: boolean) {
  return value ? new Date(value).toISOString() : show && !keepEmpty ? new Date().toISOString() : null;
}

function normalizeManagedArticleTakeaway(payload: ManagedArticleInput) {
  const supplied = normalizeEditorialRichText(payload.takeawayRichText);
  const takeaway = payload.takeaway?.trim() || editorialRichTextPlainText(supplied);
  return { takeaway, takeawayRichText: supplied ?? legacyRichTextToDocument(takeaway) };
}

async function normalizeInput(
  payload: ManagedArticleInput,
  database: D1Database,
  existingAuthorProfileId: number | null = null,
  allowPastDueScheduledContentEdit = false,
  keepEmptyContentUpdatedAt = false,
) {
  const title = payload.title?.trim() ?? "";
  const slug = slugifyArticleTitle(payload.slug?.trim() || title);
  const excerpt = payload.excerpt?.trim() ?? "";
  const { intro, introRichText } = normalizeManagedArticleIntro(payload);
  const { takeaway, takeawayRichText } = normalizeManagedArticleTakeaway(payload);
  let authorSelection: { authorProfileId: number | null; author: string };

  if (payload.authorProfileId !== undefined) {
    authorSelection = await resolveArticleAuthorSelection(database, {
      authorProfileId: payload.authorProfileId,
      legacyAuthor: payload.author,
    });
  } else if (existingAuthorProfileId) {
    const existingProfile = await getEditorialAuthorProfile(database, existingAuthorProfileId, false);
    const legacyAuthor = payload.author?.trim() || "";
    authorSelection = existingProfile && (!legacyAuthor || legacyAuthor === existingProfile.displayName)
      ? { authorProfileId: existingProfile.id, author: existingProfile.displayName }
      : { authorProfileId: null, author: legacyAuthor || existingProfile?.displayName || "Redakcia Psipedia" };
  } else {
    authorSelection = await resolveArticleAuthorSelection(database, {
      legacyAuthor: payload.author,
    });
  }

  const author = authorSelection.author;
  const status: ArticleStatus = payload.status === "published" ? "published" : payload.status === "scheduled" ? "scheduled" : "draft";
  // On any canonical Admin/Notion write, keep D1 free of Notion-only prose.
  // Photo credits are retained until a complete public attribution exists.
  const canonicalBlocks = normalizeManagedArticleBlocks(payload);
  const staticQaIssues = assessArticleContentQa({ ...payload, blocks: canonicalBlocks });
  const portalSection: ArticlePortalSection = payload.portalSection && isArticlePortalSection(payload.portalSection)
    ? payload.portalSection
    : "clanky";
  const managedSubpage = portalSection !== "clanky" && portalSection !== "novinky" && payload.portalSubpage
    ? await getManagedPortalSubpage(portalSection, payload.portalSubpage)
    : null;
  const portalSubpage = managedSubpage ? payload.portalSubpage ?? null : null;
  const newsCategory: NewsCategorySlug | null = portalSection === "novinky"
    ? payload.newsCategory && isNewsCategory(payload.newsCategory) ? payload.newsCategory : "zo-sveta"
    : null;
  const submittedCategory = ARTICLE_CATEGORIES.includes(payload.category as (typeof ARTICLE_CATEGORIES)[number])
    ? (payload.category as Article["category"])
    : null;
  // Canonical portal placement owns the legacy category for newly edited records.
  // General /clanky records retain their deliberately selected editorial category.
  const category = portalSection === "clanky" || !(portalSubpage || portalSection === "novinky")
    ? submittedCategory
    : articleCategoryForPortalPlacement(portalSection, portalSubpage ?? "");
  const accent = "forest" as const;
  const readingMinutes = Math.min(60, Math.max(1, Math.round(Number(payload.readingMinutes) || 5)));
  const publishedAt = payload.publishedAt ? new Date(payload.publishedAt).toISOString() : null;
  const contentUpdatedAt = normalizeArticleContentUpdatedAt(payload.contentUpdatedAt, payload.showUpdated, keepEmptyContentUpdatedAt);
  const sections: ArticleSection[] = [];
  const blocks = canonicalBlocks;
  const relatedBreedIds=[...new Set((payload.relatedBreedIds??[]).map(Number).filter((id)=>Number.isSafeInteger(id)&&id>0))].slice(0,50);
  const blockSources = articleBlockSources(blocks);
  const sources = (blockSources.length ? blockSources : payload.sources ?? [])
    .map((source) => ({ label: source.label?.trim() ?? "", url: source.url?.trim() ?? "", ...(source.accessedAt ? { accessedAt: source.accessedAt } : {}) }))
    .filter((source) => source.label || source.url);

  if (!title) throw new Error("Doplň názov článku.");
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Adresa článku nie je platná.");
  if (portalSection !== "clanky" && getPortalSubpage(portalSection, slug)) {
    throw new Error("Túto adresu už používa podsekcia portálu. Uprav adresu článku.");
  }
  if (!category) throw new Error("Vyber tému článku.");
  if (portalSection === "steniatka" && !portalSubpage) throw new Error("Vyber oblasť v sekcii Šteniatka.");
  if (portalSection === "starostlivost" && !portalSubpage) throw new Error("Vyber oblasť v sekcii Zdravie a starostlivosť.");
  if (portalSection === "aktivity" && !portalSubpage) throw new Error("Vyber oblasť v sekcii Výcvik a aktivity.");
  if (portalSection === "recenzie" && !portalSubpage) throw new Error("Vyber oblasť v sekcii Recenzie a testy.");
  if (status === "scheduled" && (!publishedAt
    || (new Date(publishedAt).getTime() <= Date.now() && !allowPastDueScheduledContentEdit))) {
    throw new Error("Pre plánované publikovanie vyber budúci dátum a čas.");
  }
  if (status === "published" && publishedAt && new Date(publishedAt).getTime() > Date.now()) throw new Error("Budúci dátum použi cez tlačidlo Naplánovať publikovanie.");

  for (const block of blocks) {
    if (block.type === "embed" && block.url && !normalizeEditorialExternalVideo({ url: block.url, title: block.title, caption: block.caption })) {
      throw new Error("Video musí byť bezpečný HTTPS odkaz na YouTube alebo Vimeo.");
    }
  }

  if (status === "published" || status === "scheduled") {
    const qaIssues = [...staticQaIssues, ...await relatedTargetQaIssues(database, blocks)];
    if (blockerIssues(qaIssues).length) throw new ArticlePublishIntegrityError(qaIssues);
  }

  const imageUrl = payload.imageUrl?.trim() || null;
  const imageDisplay = normalizeSmartImageMode(payload.imageDisplay);
  const imageFocusX = normalizeImageFocus(payload.imageFocusX);
  const imageFocusY = normalizeImageFocus(payload.imageFocusY);
  const thumbnailImageDisplay = normalizeImageDisplayConfig(payload.thumbnailImageDisplay, "thumbnail");
  const detailImageDisplay = normalizeImageDisplayConfig(payload.detailImageDisplay, "detail");
  const imageAlt = payload.imageAlt?.trim().slice(0, 400) || null;
  const imageCaption = payload.imageCaption?.trim().slice(0, 600) || null;
  const imageCredit = payload.imageCredit?.trim().slice(0, 240) || null;
  const imageCreditUrl = payload.imageCreditUrl?.trim() || null;
  const ogImageUrl = payload.ogImageUrl?.trim() || null;
  if (
    imageUrl &&
    !imageUrl.startsWith("/media/") &&
    !imageUrl.startsWith("/images/") &&
    !/^https:\/\//i.test(imageUrl)
  ) {
    throw new Error("Adresa titulného obrázka nie je platná.");
  }
  if (ogImageUrl && !ogImageUrl.startsWith("/media/") && !ogImageUrl.startsWith("/images/") && !/^https:\/\//i.test(ogImageUrl)) throw new Error("Adresa Open Graph obrázka nie je platná.");
  if (imageCreditUrl) {
    try {
      const parsed = new URL(imageCreditUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error();
    } catch {
      throw new Error("URL zdroja fotografie musí byť platná webová adresa.");
    }
  }
  const canonicalUrl = payload.canonicalUrl?.trim() ?? "";
  if (canonicalUrl) {
    try {
      const parsed = new URL(canonicalUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error();
    } catch {
      throw new Error("Canonical URL musí byť úplná platná webová adresa.");
    }
  }

  return {
    slug,
    title,
    excerpt,
    category,
    portalSection,
    portalSubpage,
    newsCategory,
    status,
    accent,
    author,
    authorProfileId: authorSelection.authorProfileId,
    intro,
    introRichText,
    takeaway,
    takeawayRichText,
    sections,
    sources,
    blocks,
    imageUrl,
    imageKey: payload.imageKey?.trim() || null,
    imageDisplay,
    imageFocusX,
    imageFocusY,
    thumbnailImageDisplay,
    detailImageDisplay,
    imageAlt,
    imageCaption,
    imageCredit,
    imageCreditUrl,
    readingMinutes,
    publishedAt,
    contentUpdatedAt,
    showUpdated: Boolean(payload.showUpdated),
    socialCaption: typeof payload.socialCaption === "string" ? boundedArticleText(payload.socialCaption, 15000) : "",
    seoTitle: normalizeArticleSeoTitle(payload.seoTitle),
    metaDescription: boundedArticleText(payload.metaDescription, articleSeoTextLimits.metaDescription),
    canonicalUrl,
    noindex: Boolean(payload.noindex),
    focusKeyword: boundedArticleText(payload.focusKeyword, articleSeoTextLimits.focusKeyword),
    ogTitle: boundedArticleText(payload.ogTitle, articleSeoTextLimits.ogTitle),
    ogDescription: boundedArticleText(payload.ogDescription, articleSeoTextLimits.ogDescription),
    ogImageUrl,
    ogImageKey: payload.ogImageKey?.trim() || null,
    relatedBreedIds,
  };
}

const PUBLIC_ARTICLE_SUMMARY_COLUMNS = `slug, title, excerpt, category, portal_section, portal_subpage,
  news_category, accent, image_url, reading_minutes, published_at, updated_at`;

/** Public read compatibility with pre-migration 0119 D1 and isolated test fixtures. */
const articleImageProjectionCache = new WeakMap<D1Database, { imageColumns: string; altColumn: string }>();
const DEFAULT_IMAGE_PROJECTION = "'auto' AS image_display, NULL AS image_focus_x, NULL AS image_focus_y";
async function articleImageProjection(database: D1Database, includeAlt = true): Promise<string> {
  const previous = articleImageProjectionCache.get(database);
  if (previous) return previous.imageColumns + (includeAlt ? `, ${previous.altColumn}` : "");
  // Cache completed schema metadata, never a D1 promise owned by another request.
  let projection = DEFAULT_IMAGE_PROJECTION;
  let altColumn = "NULL AS image_alt";
  try {
    const columns = await database.prepare("PRAGMA table_info('managed_articles')").all<{ name: string }>();
    const available = new Set((columns.results ?? []).map(column => column.name));
    if (["image_display", "image_focus_x", "image_focus_y"].every(name => available.has(name))) {
      projection = "image_display, image_focus_x, image_focus_y";
    }
    altColumn = available.has("image_alt") ? "image_alt" : altColumn;
    projection += available.has("thumbnail_display_json") ? ", thumbnail_display_json" : ", NULL AS thumbnail_display_json";
    projection += available.has("detail_display_json") ? ", detail_display_json" : ", NULL AS detail_display_json";
  } catch {
    // An old fixture or a staged production rollout may not have the new columns.
    // Do not retain a fallback after a transient failed probe.
    return projection + ", NULL AS thumbnail_display_json, NULL AS detail_display_json" + (includeAlt ? ", NULL AS image_alt" : "");
  }
  articleImageProjectionCache.set(database, { imageColumns: projection, altColumn });
  return projection + (includeAlt ? `, ${altColumn}` : "");
}

export async function getPublishedArticleSummaries(options: {
  portalSection?: ArticlePortalSection;
  portalSubpage?: string;
  newsCategory?: NewsCategorySlug;
  newsQuery?: string;
  category?: Article["category"];
  slugs?: readonly string[];
  limit?: number;
  offset?: number;
} = {}): Promise<Article[]> {
  const slugs = options.slugs ? new Set(options.slugs) : null;
  if (slugs?.size === 0) return [];
  const newsQuery = options.newsQuery?.trim().slice(0, 100) ?? "";
  const newsSlug = newsQuerySlug(newsQuery);
  const foldedNewsQuery = newsQuery.toLocaleLowerCase("sk");
  const database = getD1Binding();
  const limit = Math.max(1, Math.min(500, Math.trunc(options.limit ?? 120)));
  const offset = options.offset === undefined ? undefined : Math.max(0, Math.trunc(options.offset));
  if (!database) return seedArticles
    .filter((article) => !options.portalSection || article.portalSection === options.portalSection)
    .filter((article) => !options.portalSubpage || article.portalSubpage === options.portalSubpage)
    .filter((article) => !options.newsCategory || article.newsCategory === options.newsCategory)
    .filter((article) => !newsQuery || [article.title, article.excerpt].some((value) => value.toLocaleLowerCase("sk").includes(foldedNewsQuery)) || (Boolean(newsSlug) && article.slug.includes(newsSlug)))
    .filter((article) => !options.category || article.category === options.category)
    .filter((article) => !slugs || slugs.has(article.slug))
    .slice(offset ?? 0, (offset ?? 0) + limit);
  await ensureArticleStore(database);
  const conditions = ["(status = 'published' OR (status = 'scheduled' AND published_at <= ?))"];
  const bindings: unknown[] = [new Date().toISOString()];
  if (slugs) {
    conditions.push("slug IN (SELECT value FROM json_each(?))");
    bindings.push(JSON.stringify([...slugs]));
  }
  if (options.portalSection) {
    conditions.push("portal_section = ?");
    bindings.push(options.portalSection);
  }
  if (options.category) {
    conditions.push("category = ?");
    bindings.push(options.category);
  }
  if (options.portalSubpage) {
    conditions.push("portal_subpage = ?");
    bindings.push(options.portalSubpage);
  }
  if (options.newsCategory) {
    conditions.push("news_category = ?");
    bindings.push(options.newsCategory);
  }
  if (newsQuery) {
    conditions.push("(title LIKE ? ESCAPE '!' OR excerpt LIKE ? ESCAPE '!' OR slug LIKE ? ESCAPE '!')");
    bindings.push(newsSearchLike(newsQuery), newsSearchLike(newsQuery), newsSearchLike(newsSlug || newsQuery));
  }
  const result = await database
    .prepare(`SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${await articleImageProjection(database)}
      FROM managed_articles
      WHERE ${conditions.join(" AND ")}
      ORDER BY published_at DESC, updated_at DESC, id DESC
      LIMIT ?${offset === undefined ? "" : " OFFSET ?"}`)
    .bind(...bindings, limit, ...(offset === undefined ? [] : [offset]))
    .all<ArticleSummaryRow>();
  return result.results.map(rowToPublishedArticleSummary);
}

/** Full published magazine archive: search and legacy topic selection before
 * SQL LIMIT/OFFSET. The projection deliberately stays lightweight. */
export async function getPublishedArticleArchivePage(state: ArticleArchiveState) {
  const pageSize = ARTICLE_ARCHIVE_PAGE_SIZE;
  const offset = (state.page - 1) * pageSize;
  const database = getD1Binding();
  if (!database) {
    const matches = seedArticles.filter((article) => archiveArticleMatches(article, state));
    return { articles: matches.slice(offset, offset + pageSize), total: matches.length, pageSize };
  }
  await ensureArticleStore(database);
  const { where, bindings } = buildArticleArchiveFilter(state, new Date().toISOString());
  const imageColumns = await articleImageProjection(database);
  const [count, rows] = await Promise.all([
    database.prepare(`SELECT COUNT(*) AS count FROM managed_articles WHERE ${where}`).bind(...bindings).first<{count: number}>(),
    database.prepare(`SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${imageColumns}
      FROM managed_articles WHERE ${where}
      ORDER BY published_at DESC, updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(...bindings, pageSize, offset).all<ArticleSummaryRow>(),
  ]);
  return { articles: rows.results.map(rowToPublishedArticleSummary), total: Number(count?.count ?? 0), pageSize };
}

/**
 * Published breed articles for the atlas. FCI membership comes only from the
 * explicit public relation or an exact editorially reviewed fallback;
 * fuzzy title matches never establish a group.
 * ROW_NUMBER limits each group inside SQLite rather than loading the archive.
 */
export async function getPublishedBreedArticleGroupTeasers(
  limitPerGroup = 3,
): Promise<Record<number, Article[]>> {
  const database = getD1Binding();
  if (!database) return {};
  await ensureArticleStore(database);
  const safeLimit = Math.max(1, Math.min(3, Math.trunc(limitPerGroup)));
  const imageColumns = await articleImageProjection(database);
  const rows = await database.prepare(`
    WITH ${effectiveBreedArticleCtes}, ranked AS (
      SELECT a.*, linked.fci_group,
        ROW_NUMBER() OVER (
          PARTITION BY linked.fci_group
          ORDER BY a.published_at DESC, a.id DESC
        ) AS article_rank
      FROM effective_breed_article_groups linked
      JOIN managed_articles a ON a.id = linked.article_id
      WHERE a.category = 'Plemená'
        AND a.portal_section = 'clanky'
        AND (a.status = 'published' OR (a.status = 'scheduled' AND a.published_at <= ?))
    )
    SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${imageColumns}, fci_group
    FROM ranked
    WHERE article_rank <= ?
    ORDER BY fci_group, article_rank
  `).bind(new Date().toISOString(), safeLimit).all<ArticleSummaryRow & { fci_group: number }>();
  const groups: Record<number, Article[]> = {};
  for (const row of rows.results) {
    const group = Number(row.fci_group);
    if (!Number.isSafeInteger(group) || group < 1 || group > 10) continue;
    (groups[group] ??= []).push(rowToPublishedArticleSummary(row));
  }
  return groups;
}

export type BreedArticleArchivePage = { articles: Article[]; total: number; page: number; pageSize: number };

/** An indexed, paginated archive; group facets remain non-indexable. */
export async function getPublishedBreedArticleArchivePage(options: {
  fciGroup?: number;
  query?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<BreedArticleArchivePage> {
  const page = Math.max(1, Math.min(1000, Math.trunc(options.page ?? 1)));
  const pageSize = Math.max(1, Math.min(30, Math.trunc(options.pageSize ?? 18)));
  const query = options.query?.trim().slice(0, 100) ?? "";
  const database = getD1Binding();
  if (!database) {
    const all = seedArticles.filter(article => article.category === "Plemená" && article.portalSection === "clanky")
      .filter(article => !query || `${article.title} ${article.excerpt}`.toLocaleLowerCase("sk").includes(query.toLocaleLowerCase("sk")));
    const matching = options.fciGroup ? all.filter((article) => auditedArticleGroup(article.slug) === options.fciGroup) : all;
    return { articles: matching.slice((page - 1) * pageSize, page * pageSize),
      total: matching.length, page, pageSize };
  }
  await ensureArticleStore(database);
  const now = new Date().toISOString();
  const validGroup = options.fciGroup !== undefined &&
    Number.isInteger(options.fciGroup) && options.fciGroup >= 1 && options.fciGroup <= 10
    ? options.fciGroup : undefined;
  const groupCondition = validGroup
    ? `AND EXISTS (
        SELECT 1 FROM effective_breed_article_groups g
        WHERE g.article_id = a.id AND g.fci_group = ?
      )` : "";
  const args: (string | number)[] = [now, ...(validGroup ? [validGroup] : []), ...(query ? [`%${query}%`, `%${query}%`] : [])];
  const searchCondition = query ? "AND (a.title LIKE ? OR a.excerpt LIKE ?)" : "";
  const where = `a.category = 'Plemená' AND a.portal_section = 'clanky'
    AND (a.status = 'published' OR (a.status = 'scheduled' AND a.published_at <= ?))
    ${groupCondition}
    ${searchCondition}`;
  const groupCtes = validGroup ? `WITH ${effectiveBreedArticleCtes}` : "";
  const count = await database.prepare(`${groupCtes} SELECT COUNT(*) AS count FROM managed_articles a WHERE ${where}`)
    .bind(...args).first<{ count: number }>();
  const imageColumns = await articleImageProjection(database);
  const rows = await database.prepare(`
    ${groupCtes} SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${imageColumns}
    FROM managed_articles a WHERE ${where}
    ORDER BY a.published_at DESC, a.updated_at DESC, a.id DESC
    LIMIT ? OFFSET ?
  `).bind(...args, pageSize, (page - 1) * pageSize).all<ArticleSummaryRow>();
  return { articles: rows.results.map(rowToPublishedArticleSummary),
    total: Number(count?.count ?? 0), page, pageSize };
}

export async function getAllPublishedArticleSummaries(options: {
  portalSection?: ArticlePortalSection;
  category?: Article["category"];
} = {}): Promise<Article[]> {
  const database = getD1Binding();
  if (!database) return seedArticles
    .filter((article) => !options.portalSection || article.portalSection === options.portalSection)
    .filter((article) => !options.category || article.category === options.category);
  await ensureArticleStore(database);
  const conditions = ["(status = 'published' OR (status = 'scheduled' AND published_at <= ?))"];
  const bindings: unknown[] = [new Date().toISOString()];
  if (options.portalSection) {
    conditions.push("portal_section = ?");
    bindings.push(options.portalSection);
  }
  if (options.category) {
    conditions.push("category = ?");
    bindings.push(options.category);
  }
  const result = await database
    .prepare(`SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${await articleImageProjection(database)}
      FROM managed_articles
      WHERE ${conditions.join(" AND ")}
      ORDER BY published_at DESC, updated_at DESC, id DESC`)
    .bind(...bindings)
    .all<ArticleSummaryRow>();
  return result.results.map(rowToPublishedArticleSummary);
}

/** Backwards-compatible public listing. It intentionally returns summaries, never article bodies. */
export async function getPublishedArticles(): Promise<Article[]> {
  return getPublishedArticleSummaries();
}

export async function getPublishedArticleIndex(
  limit = 2000,
  options: { portalSection?: ArticlePortalSection } = {},
): Promise<Article[]> {
  const safeLimit = Math.max(1, Math.min(5000, Math.trunc(limit)));
  const database = getD1Binding();
  if (!database) return seedArticles
    .filter((article) => !options.portalSection || (article.portalSection ?? "clanky") === options.portalSection)
    .slice(0, safeLimit);
  // Apply the section predicate in D1 before LIMIT. Otherwise a large volume
  // of non-news articles can crowd recent news out of /news-sitemap.xml.
  const portalFilter = options.portalSection ? " AND portal_section = ?" : "";
  const bindings = options.portalSection
    ? [new Date().toISOString(), options.portalSection, safeLimit]
    : [new Date().toISOString(), safeLimit];
  const result = await database.prepare(`SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${await articleImageProjection(database)}, noindex, canonical_url
    FROM managed_articles
    WHERE (status = 'published' OR (status = 'scheduled' AND published_at <= ?))${portalFilter}
    ORDER BY published_at DESC, updated_at DESC, id DESC
    LIMIT ?`)
    .bind(...bindings)
    .all<ArticleIndexRow>();
  return result.results.map(rowToPublishedArticleIndex);
}

export async function getHomepageArticles(): Promise<Article[]> {
  const database = getD1Binding();
  if (!database) {
    const news = seedArticles.filter((article) => article.portalSection === "novinky").slice(0, 3);
    const guides = seedArticles.filter((article) => article.portalSection !== "novinky").slice(0, 3);
    return [...news, ...guides];
  }
  await ensureArticleStore(database);
  const result = await database.prepare(`
    WITH ranked AS (
      SELECT slug, title, excerpt, category, portal_section, news_category, accent, image_url, ${await articleImageProjection(database)},
        reading_minutes, published_at,
        ROW_NUMBER() OVER (
          PARTITION BY CASE WHEN portal_section = 'novinky' THEN 0 ELSE 1 END
          ORDER BY published_at DESC, updated_at DESC, id DESC
        ) AS homepage_rank
      FROM managed_articles
      WHERE status = 'published' OR (status = 'scheduled' AND published_at <= ?)
    )
    SELECT slug, title, excerpt, category, portal_section, news_category, accent, image_url, image_display, image_focus_x, image_focus_y, thumbnail_display_json, detail_display_json, image_alt,
      reading_minutes, published_at
    FROM ranked
    WHERE homepage_rank <= 3
    ORDER BY published_at DESC
  `).bind(new Date().toISOString()).all<HomepageArticleRow>();
  return result.results.map(rowToHomepageArticle);
}

export type PublishedArticle = Article & { topics: ArticleTopic[] };

const getPublishedArticleUncached = async (slug: string): Promise<PublishedArticle | null> => {
  const database = getD1Binding();
  if (!database) {
    const seedArticle = seedArticles.find((article) => article.slug === slug);
    return seedArticle ? { ...seedArticle, topics: [] } : null;
  }
  await ensureArticleStore(database);
  const row = await retryTransientPublicRead(async () => database
    .prepare(`SELECT id, slug, title, excerpt, category, portal_section, portal_subpage, news_category,
      status, accent, author, author_profile_id, intro, intro_rich_text_json, takeaway, takeaway_rich_text_json, sources_json, blocks_json,
      image_url, image_key, ${await articleImageProjection(database, false)}, image_alt, image_caption, image_credit, image_credit_url, reading_minutes, created_at, updated_at, published_at, created_by,
      updated_by, content_updated_at, show_updated_label, seo_title, meta_description,
      canonical_url, noindex, focus_keyword, og_title, og_description, og_image_url, og_image_key
      FROM managed_articles
      WHERE slug = ? AND (status = 'published' OR (status = 'scheduled' AND published_at <= ?))
      LIMIT 1`)
    .bind(slug, new Date().toISOString())
    .first<ArticleRow>(), { stage: "article_detail" });
  if (!row) return null;

  let topics: ArticleTopic[] = [];
  try {
    topics = await getArticleTopicsByArticleId(database, row.id);
  } catch (error) {
    console.error("Published article topics read failed", {
      articleSlug: slug,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return rowToManagedArticle(row, [], topics);
};

/** React request memoization shares the detail query between metadata and page render. */
export const getPublishedArticle = cache(getPublishedArticleUncached);

export async function getPublishedArticleAuthorProfile(article: Pick<Article, "authorProfileId">) {
  const authorProfileId = article.authorProfileId ?? null;
  if (!authorProfileId) return null;
  const database = getD1Binding();
  if (!database) return null;
  return getEditorialAuthorProfile(database, authorProfileId, true);
}

export async function getRelatedPublishedArticles(article: Article, limit = 3): Promise<Article[]> {
  const safeLimit = Math.max(1, Math.min(6, Math.trunc(limit)));
  const database = getD1Binding();
  if (!database) {
    const others = seedArticles.filter((item) => item.slug !== article.slug);
    return others.sort((first, second) => {
      const rank = (candidate: Article) =>
        candidate.portalSection === article.portalSection
          ? article.portalSubpage && candidate.portalSubpage === article.portalSubpage ? 0 : 1
          : candidate.category === article.category ? 2 : 3;
      return rank(first) - rank(second);
    }).slice(0, safeLimit);
  }
  const now = new Date().toISOString();
  const result = await database.prepare(`SELECT ${PUBLIC_ARTICLE_SUMMARY_COLUMNS}, ${await articleImageProjection(database)}
    FROM managed_articles
    WHERE slug <> ?
      AND (status = 'published' OR (status = 'scheduled' AND published_at <= ?))
    ORDER BY CASE
      WHEN portal_section = ? AND ? = 'novinky' AND news_category = ? THEN 0
      WHEN portal_section = ? AND ? <> '' AND portal_subpage = ? THEN 0
      WHEN portal_section = ? THEN 1
      WHEN category = ? THEN 2
      ELSE 3
    END, published_at DESC, updated_at DESC, id DESC
    LIMIT ?`)
    .bind(
      article.slug, now,
      article.portalSection ?? "clanky", article.portalSection ?? "clanky", article.newsCategory ?? "",
      article.portalSection ?? "clanky", article.portalSubpage ?? "", article.portalSubpage ?? "",
      article.portalSection ?? "clanky", article.category, safeLimit,
    )
    .all<ArticleSummaryRow>();
  return result.results.map(rowToPublishedArticleSummary);
}

export async function listManagedArticleSummaries(options: {
  page?: number;
  pageSize?: number;
  portalSection?: ArticlePortalSection;
  query?: string;
  status?: ArticleAdminStatus;
  sort?: ArticleAdminSort;
  direction?: ArticleAdminDirection;
  topicId?: number | null;
  facebookShareFilter?: ArticleFacebookShareFilter;
  publishedFrom?: string;
  publishedBefore?: string;
} = {}): Promise<ManagedArticleSummaryPage> {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const filters = {
    query: options.query?.trim().slice(0, 120) ?? "",
    status: options.status ?? "all",
    portalSection: options.portalSection ?? "all",
    sort: options.sort ?? "updated",
    direction: options.direction ?? "desc",
    topicId: options.topicId ?? null,
    publishedFrom: options.publishedFrom,
    publishedBefore: options.publishedBefore,
    page: options.page ?? 1,
    pageSize: options.pageSize ?? 50,
  } as const;
  const now = new Date().toISOString();
  const buildQuery = (listFilters: typeof filters) =>
    buildArticleAdminListQuery(listFilters, options.portalSection, now, options.facebookShareFilter);
  const filteredQuery = buildQuery(filters);
  const globalWhere = options.portalSection ? "WHERE portal_section = ?" : "";
  const globalBindings = options.portalSection ? [options.portalSection] : [];
  // The page read is independent of total counts on valid URLs; run it
  // alongside the existing batched counters and refetch only when clamped.
  const loadPage = (query: ReturnType<typeof buildArticleAdminListQuery>) =>
    database.prepare(`
      SELECT id, slug, title, excerpt, category, portal_section, news_category,
        ${articleEffectiveStatusSql()} AS status, accent, image_url, image_display, image_focus_x, image_focus_y, thumbnail_display_json, detail_display_json, updated_at
      FROM managed_articles
      ${query.where}
      ORDER BY ${query.orderBy}
      LIMIT ? OFFSET ?
    `).bind(now, ...query.bindings, query.pageSize, query.offset).all<ArticleSummaryRow>();
  // On an unfiltered list, the global counter already counts the exact
  // same rows (including any fixed portal section). Skip a second full COUNT.
  // Search, effective status and topic filters still require their own count.
  const reuseGlobalCount = !filters.query && filters.status === "all" && !filters.topicId
    && !filters.publishedFrom && !filters.publishedBefore && !options.facebookShareFilter;
  const countStatements = [
    ...(!reuseGlobalCount
      ? [database.prepare(`SELECT COUNT(*) AS total FROM managed_articles ${filteredQuery.where}`)
        .bind(...filteredQuery.bindings)]
      : []),
    database.prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN effective_status = 'published' THEN 1 ELSE 0 END), 0) AS published,
        COALESCE(SUM(CASE WHEN effective_status = 'scheduled' THEN 1 ELSE 0 END), 0) AS scheduled,
        COALESCE(SUM(CASE WHEN effective_status = 'draft' THEN 1 ELSE 0 END), 0) AS draft
      FROM (
        SELECT portal_section, ${articleEffectiveStatusSql()} AS effective_status
        FROM managed_articles
      ) AS article_statuses
      ${globalWhere}
    `).bind(now, ...globalBindings),
  ];
  const [countResults, requestedResult] = await Promise.all([
    database.batch(countStatements),
    loadPage(filteredQuery),
  ]);
  const countResult = countResults[countResults.length - 1];
  const filteredCountResult = reuseGlobalCount ? countResult : countResults[0];
  const resultCount = Number((filteredCountResult.results?.[0] as { total?: number } | undefined)?.total ?? 0);
  const rawCounts = (countResult.results?.[0] ?? null) as unknown as ArticleCountRow | null;
  const counts = {
    total: Number(rawCounts?.total ?? 0),
    published: Number(rawCounts?.published ?? 0),
    scheduled: Number(rawCounts?.scheduled ?? 0),
    draft: Number(rawCounts?.draft ?? 0),
  };
  const totalPages = Math.max(1, Math.ceil(resultCount / filteredQuery.pageSize));
  const page = Math.min(filteredQuery.page, totalPages);
  const listResult = page === filteredQuery.page
    ? requestedResult
    : await loadPage(buildQuery({ ...filters, page }));
  return {
    articles: listResult.results.map(rowToManagedArticleSummary),
    counts,
    resultCount,
    availability: resultCount > 0 ? "OK" : "EMPTY",
    pagination: {
      page,
      pageSize: filteredQuery.pageSize,
      total: resultCount,
      totalPages,
    },
  };
}
export async function getManagedArticleById(id: number) {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const [articleResult, relationsResult] = await database.batch([
    database.prepare("SELECT * FROM managed_articles WHERE id = ? LIMIT 1").bind(id),
    database.prepare("SELECT breed_id AS id FROM breed_article_relations WHERE article_id=? ORDER BY breed_id").bind(id),
  ]);
  const row = (articleResult.results?.[0] ?? null) as unknown as ArticleRow | null;
  if (!row) return null;
  const relatedBreedIds = (relationsResult.results as Array<{ id: number }>).map((item) => item.id);
  const topics = await getArticleTopicsByArticleId(database, id);
  return rowToManagedArticle(row, relatedBreedIds, topics);
}

async function syncArticleBreeds(database:D1Database,articleId:number,breedIds:number[],editorEmail:string){const now=new Date().toISOString();const statements=[database.prepare("DELETE FROM breed_article_relations WHERE article_id=?").bind(articleId)];for(const breedId of breedIds)statements.push(database.prepare("INSERT OR IGNORE INTO breed_article_relations (breed_id,article_id,created_at,created_by) SELECT id,?,?,? FROM managed_breeds WHERE id=?").bind(articleId,now,editorEmail,breedId));await database.batch(statements);}

/** Same final gate for publish, schedule and calendar reschedule.
 * Published and already-due scheduled content stays editable; no retroactive
 * duplicate block on ordinary repairs of an existing public article. */
async function assertArticlePublicationV3(database:D1Database,input:Awaited<ReturnType<typeof normalizeInput>>,existing?:ManagedArticle,notionContentSync=false){
  if (input.status !== "published" && input.status !== "scheduled") return;
  // Do not block unrelated edits to legacy articles that are already public,
  // or to an unchanged schedule. New publication still needs a real excerpt.
  if (input.excerpt.length < 20 && !(existing?.status === input.status
    && (notionContentSync || existing.excerpt.trim() === input.excerpt)
    && (input.status === "published" || existing.publishedAt === input.publishedAt))) {
    throw new Error("Na publikovanie musí mať perex aspoň 20 znakov.");
  }
  if (!publicationV3Enabled()) return;
  const alreadyPublic=existing?.status==="published"||
    existing?.status==="scheduled"&&!!existing.publishedAt&&Date.parse(existing.publishedAt)<=Date.now();
  if(alreadyPublic)return;
  const report=await findSimilarArticles(database,{...input,id:existing?.id}).catch(()=>null);
  if(!report||report.incomplete)console.warn("ARTICLE_SIMILARITY_SCAN_INCOMPLETE",{articleId:existing?.id});
  const duplicate=report?strongArticleDuplicate(report):null;
  if(duplicate)console.warn("ARTICLE_POSSIBLE_DUPLICATE",{articleId:existing?.id,candidateId:duplicate.id});
}

/** Reuse the canonical publication validator for a status-only bulk action.
 * Read exactly the confirmed revision; the eventual mutation retains its CAS. */
export async function assertSavedArticleBulkPublication(database:D1Database,id:number,expectedUpdatedAt:string){
  if(!publicationV3Enabled())return;
  const row=await database.prepare("SELECT * FROM managed_articles WHERE id=? AND updated_at=? LIMIT 1").bind(id,expectedUpdatedAt).first<ArticleRow>();
  if(!row)throw new ArticleUpdateConflictError();
  const article=rowToManagedArticle(row);
  const payload:ManagedArticleInput={
    ...article,status:"published",publishedAt:null,imageUrl:article.image??null,
    blocks:article.blocks??[],sources:article.sources,authorProfileId:article.authorProfileId,
    canonicalUrl:article.seo?.canonicalUrl??"",relatedBreedIds:article.relatedBreedIds,
  };
  const normalized=await normalizeInput(payload,database,article.authorProfileId);
  await assertArticlePublicationV3(database,normalized,article);
}
/** Schedule a reviewed saved draft and its approved Facebook post in the same D1 transaction. */
export async function scheduleArticleDraftBeforeFacebook(id: number, publishedAt: string, expectedUpdatedAt: string, editor: string,
  facebook: {id:string; version:number; scheduledAt:string; caption:string}) {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const existing = await getManagedArticleById(id);
  if (!existing) return null;
  if (existing.status !== "draft" || existing.publishedAt || existing.updatedAt !== expectedUpdatedAt) {
    throw new ArticleRescheduleConflictError();
  }
  if (existing.portalSection !== "clanky" &&
      !(await getManagedPortalSection(existing.portalSection))?.visible) {
    throw new Error("Rubrika článku nie je verejne dostupná.");
  }
  const normalized = await normalizeInput({
    ...existing, status: "scheduled", publishedAt, imageUrl: existing.image ?? null,
    canonicalUrl: existing.seo?.canonicalUrl, ogImageUrl: existing.seo?.ogImage,
  }, database, existing.authorProfileId, false, true);
  await assertArticlePublicationV3(database, normalized, existing);
  if (normalized.slug !== existing.slug || normalized.portalSection !== existing.portalSection
      || normalized.portalSubpage !== (existing.portalSubpage ?? null)) {
    throw new Error("Pred naplánovaním skontroluj a ulož adresu a rubriku článku.");
  }
  // Optimistic version, reviewed revision and timing are checked at the write.
  // This operation never touches article content, source links, photos or the manual FB marker.
  const nowMs = Date.now();
  if (Date.parse(publishedAt) <= nowMs) throw new Error("Vyber neskorší čas na Facebooku.");
  const version = new Date(Math.max(nowMs, Date.parse(existing.updatedAt) + 1)).toISOString();
  const queries = articleDraftFacebookScheduleQueries({
    id, version: expectedUpdatedAt, websiteAt: publishedAt, facebookAt: facebook.scheduledAt,
    updatedAt: version, editor, postId: facebook.id, postVersion: facebook.version, caption: facebook.caption,
  });
  const result = await database.batch(queries.map(query=>database.prepare(query.sql).bind(...query.bindings)));
  if (!result.every(value=>value.success&&value.results.length===1)) {
    throw new Error("Koncept sa medzičasom zmenil alebo jeho aktuálna verzia čaká na schválenie. Obnov detail.");
  }
  return { id, status: "scheduled" as const, publishedAt, updatedAt: version };
}

export async function createManagedArticle(payload: ManagedArticleInput, editorEmail: string) {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const input = await normalizeInput(payload, database);
  await assertArticlePublicationV3(database,input);
  const topicIds = await validateArticleTopicIds(database, payload.topicIds ?? []);
  const now = new Date().toISOString();
  const publishedAt = input.status === "published" ? input.publishedAt ?? now : input.status === "scheduled" ? input.publishedAt : null;

  const articleStatement = database.prepare(`
    INSERT INTO managed_articles (
      slug, title, excerpt, category, portal_section, portal_subpage, news_category, status, accent, author, author_profile_id,
      intro, intro_rich_text_json, takeaway, takeaway_rich_text_json, sources_json, blocks_json, image_url, image_key, image_display, image_focus_x, image_focus_y, thumbnail_display_json, detail_display_json,
      image_alt, image_caption, image_credit, image_credit_url,
      reading_minutes, social_caption, created_at, updated_at, published_at, created_by, updated_by,
      content_updated_at, show_updated_label, seo_title, meta_description, canonical_url, noindex,
      focus_keyword, og_title, og_description, og_image_url, og_image_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *
  `).bind(
    input.slug,
    input.title,
    input.excerpt,
    input.category,
    input.portalSection,
    input.portalSubpage,
    input.newsCategory,
    input.status,
    input.accent,
    input.author,
    input.authorProfileId,
    input.intro,
    JSON.stringify(input.introRichText),
    input.takeaway,
    JSON.stringify(input.takeawayRichText),
    JSON.stringify(input.sources),
    JSON.stringify(input.blocks),
    input.imageUrl,
    input.imageKey,
    input.imageDisplay,
    input.imageFocusX,
    input.imageFocusY,
    input.thumbnailImageDisplay ? JSON.stringify(input.thumbnailImageDisplay) : null,
    input.detailImageDisplay ? JSON.stringify(input.detailImageDisplay) : null,
    input.imageAlt,
    input.imageCaption,
    input.imageCredit,
    input.imageCreditUrl,
    input.readingMinutes,
    input.socialCaption ?? "",
    now,
    now,
    publishedAt,
    editorEmail,
    editorEmail,
    input.contentUpdatedAt,
    input.showUpdated ? 1 : 0,
    input.seoTitle,
    input.metaDescription,
    input.canonicalUrl,
    input.noindex ? 1 : 0,
    input.focusKeyword,
    input.ogTitle,
    input.ogDescription,
    input.ogImageUrl,
    input.ogImageKey,
  );

  const [articleResult] = await database.batch([
    articleStatement,
    ...replaceArticleTopicStatementsBySlug(database, input.slug, topicIds, now),
  ]);
  const result = (articleResult.results?.[0] ?? null) as unknown as ArticleRow | null;
  if (!result) throw new Error("Článok sa nepodarilo vytvoriť.");
  await syncArticleBreeds(database, result.id, input.relatedBreedIds, editorEmail);
  const topics = await getArticleTopicsByArticleId(database, result.id);
  return rowToManagedArticle(result, input.relatedBreedIds, topics);
}

/** Narrow row edit for both Articles and Puppies (both use managed_articles).
 * Preserve title/slug, lexical rich content, hero media, publication, SEO,
 * topic and breed relations, and reject concurrent edits with updated_at CAS. */
export async function updateManagedArticleInlineExcerpt(
  id: number, excerptInput: string, expectedUpdatedAt: string, editorEmail: string,
) {
  if (!Number.isSafeInteger(id) || id < 1 || typeof expectedUpdatedAt !== "string" ||
      !expectedUpdatedAt.trim() || typeof excerptInput !== "string") {
    throw new Error("Neplatná verzia alebo popis článku.");
  }
  const excerpt = excerptInput.trim();
  checkInlineArticleExcerptLength(excerpt);
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const current = await database.prepare("SELECT id, status, updated_at FROM managed_articles WHERE id=? LIMIT 1")
    .bind(id).first<{ id: number; status: string; updated_at: string }>();
  if (!current) return null;
  if (current.updated_at !== expectedUpdatedAt) throw new ArticleUpdateConflictError();
  const previousMillis = Date.parse(current.updated_at);
  const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousMillis) ? previousMillis + 1 : 0)).toISOString();
  const result = await database.prepare(`UPDATE managed_articles
    SET excerpt=?, updated_at=?, updated_by=?
    WHERE id=? AND updated_at=? AND status=? RETURNING id`)
    .bind(excerpt, updatedAt, editorEmail, id, expectedUpdatedAt, current.status)
    .first<{ id: number }>();
  if (!result) throw new ArticleUpdateConflictError();
  return getManagedArticleById(result.id);
}

// Keep the narrow writer on the same bound database as ordinary Admin edits.
type FixtureScalarGuard = {
  notionPageId: string; contentHash: string;
  group: import("./article-editorial-fixture-scalars.ts").ArticleEditorialFixtureScalar;
  previousValue: string | number;
};

async function updateManagedArticleFixtureScalar(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureScalarGuard & { updatedAt: string }, existing: ManagedArticle,
) {
  const { group } = guard;
  const { articleFixtureScalarColumn, articleFixtureScalarInputKey } = await import("./article-editorial-fixture-scalars.ts");
  const column = articleFixtureScalarColumn(group);
  const inputKey = articleFixtureScalarInputKey(group);
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      !Object.hasOwn(payload, inputKey) || Object.keys(payload).length !== 1) throw new ArticleUpdateConflictError();

  const candidate = payload[inputKey];
  let value: string | number;
  if (group === "noindex") {
    if (typeof candidate !== "boolean") throw new Error("NOTION_ARTICLE_FIXTURE_SCALAR_INVALID");
    value = candidate ? 1 : 0;
  } else if (group === "canonicalOverride") {
    const { projectArticleCanonicalOverride } = await import("./seo-canonical-url.ts");
    if (typeof candidate !== "string" || projectArticleCanonicalOverride(candidate) === undefined)
      throw new Error("NOTION_ARTICLE_FIXTURE_CANONICAL_UNSAFE");
    value = candidate;
  } else {
    if (typeof candidate !== "string" || candidate.includes("\0") || (group === "title" && !candidate))
      throw new Error("NOTION_ARTICLE_FIXTURE_SCALAR_INVALID");
    if (group === "excerpt") checkInlineArticleExcerptLength(candidate);
    const normalized = group === "seoTitle" ? normalizeArticleSeoTitle(candidate)
      : group === "title" || group === "excerpt" ? candidate.trim()
      : boundedArticleText(candidate, group === "socialCaption" ? 15000 : articleSeoTextLimits[group]);
    // Never truncate silently. A blank draft perex/SEO value is a real clear;
    // a title remains required and cannot erase the separately stored slug.
    if (candidate !== normalized) throw new Error("NOTION_ARTICLE_FIXTURE_SCALAR_INVALID");
    value = normalized;
  }

  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, `${column} = ?7`,
    [value], undefined, { column, value: guard.previousValue });
  const next = { ...existing, updatedAt, updatedBy: editor };
  if (group === "title" || group === "excerpt" || group === "socialCaption") return { ...next, [group]: String(value) };
  const key = group === "seoTitle" ? "title" : group === "metaDescription" ? "description"
    : group === "canonicalOverride" ? "canonicalUrl" : group;
  return { ...next, seo: { ...existing.seo, [key]: group === "noindex" ? candidate : candidate || undefined } };
}

async function writeGuardedFixtureArticle(
  database: D1Database, id: number, editor: string,
  guard: { updatedAt: string; notionPageId: string; contentHash: string },
  updatedAt: string,
  set: import("./article-editorial-fixture-scalars.ts").ArticleEditorialFixtureScalarAssignment |
    "intro = ?7, intro_rich_text_json = ?8, blocks_json = ?9" | typeof fixtureHeroSet | typeof fixtureUpdatedLabelSet | typeof fixtureTakeawaySet | typeof fixtureOgImageSet | typeof fixtureAuthorSet,
  values: readonly (string | number | null)[],
  heroPreimage?: { image: string | null; imageKey: string | null },
  scalarPreimage?: {
    column: ReturnType<typeof import("./article-editorial-fixture-scalars.ts").articleFixtureScalarColumn>;
    value: string | number;
  },
  updatedLabelPreimage?: FixtureUpdatedLabelPreimage,
  takeawayPreimage?: FixtureTakeawayPreimage,
  ogImagePreimage?: import("./article-editorial-fixture-og.ts").StoredArticleOgPointer,
  authorPreimage?: import("./article-editorial-fixture-author.ts").EditorialAuthorPair,
) {
  const result = await database.prepare(`
    UPDATE managed_articles SET ${set}, updated_at = ?1, updated_by = ?2
    WHERE id = ?3 AND updated_at = ?4 AND status = 'draft' AND published_at IS NULL
      ${heroPreimage ? 'AND image_url IS ?13 AND image_key IS ?14' : ''}
      ${scalarPreimage ? `AND ${scalarPreimage.column} IS ?8` : ''}
      ${updatedLabelPreimage ? 'AND content_updated_at IS ?9 AND show_updated_label IS ?10' : ''}
      ${takeawayPreimage ? 'AND takeaway IS ?9 AND takeaway_rich_text_json IS ?10' : ''}
      ${ogImagePreimage ? 'AND og_image_url IS ?9 AND og_image_key IS ?10' : ''}
      ${authorPreimage ? `AND author_profile_id IS ?9 AND author IS ?10
        AND (?9 IS NULL OR EXISTS (SELECT 1 FROM editorial_author_profiles WHERE id = ?9 AND is_active = 1 AND display_name IS ?10))
        AND (?7 IS NULL OR EXISTS (SELECT 1 FROM editorial_author_profiles WHERE id = ?7 AND is_active = 1 AND display_name IS ?8))` : ''}
      AND EXISTS (
        SELECT 1 FROM article_notion_sync
        WHERE article_id = ?3 AND notion_page_id = ?5 AND content_hash = ?6
      )
      AND NOT EXISTS (
        SELECT 1 FROM article_notion_editorial_outbox WHERE article_id = ?3 OR notion_page_id = ?5
      )
  `).bind(updatedAt, editor, id, guard.updatedAt, guard.notionPageId, guard.contentHash, ...values,
    ...(heroPreimage ? [heroPreimage.image, heroPreimage.imageKey] : []),
    ...(scalarPreimage ? [scalarPreimage.value] : []),
    ...(updatedLabelPreimage ? [updatedLabelPreimage.date, updatedLabelPreimage.show] : []),
    ...(takeawayPreimage ? [takeawayPreimage.text, takeawayPreimage.richJson] : []),
    ...(ogImagePreimage ? [ogImagePreimage.ogImageUrl, ogImagePreimage.ogImageKey] : []),
    ...(authorPreimage ? [authorPreimage.profileId, authorPreimage.byline] : [])).run();
  if (!result.success || result.meta.changes !== 1) throw new ArticleUpdateConflictError();
}

async function updateManagedArticleFixtureBody(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: { updatedAt: string; notionPageId: string; contentHash: string; expectedDigest: string },
  existing: ManagedArticle,
) {
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      typeof payload.intro !== "string" || !Object.hasOwn(payload, "introRichText") ||
      !Array.isArray(payload.blocks) || Object.keys(payload).length !== 3) throw new ArticleUpdateConflictError();
  const { projectAdminShadowBody } = await import("./article-editorial-shadow-media.ts");
  const { digestArticleEditorialValues, projectAdminArticleEditorialValues } = await import("./article-editorial-projection.ts");
  const { intro, introRichText } = normalizeManagedArticleIntro(payload);
  const blocks = normalizeManagedArticleBlocks({ ...payload,
    imageCredit: existing.imageCredit, imageCreditUrl: existing.imageCreditUrl,
  });
  const candidate = { intro, introRichText, blocks };
  const body = projectAdminShadowBody(candidate);
  const projected = body ? await digestArticleEditorialValues(projectAdminArticleEditorialValues({}, { body })) : {};
  if (!projected.body || projected.body !== guard.expectedDigest)
    throw new Error("NOTION_ARTICLE_FIXTURE_BODY_STORAGE_UNREPRESENTABLE");
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt,
    "intro = ?7, intro_rich_text_json = ?8, blocks_json = ?9",
    [intro, JSON.stringify(introRichText), JSON.stringify(blocks)]);
  return { ...existing, ...candidate, updatedAt, updatedBy: editor };
}

const fixtureHeroSet = "image_url = ?7, image_key = ?8, image_alt = ?9, image_caption = ?10, image_credit = ?11, image_credit_url = ?12";
type FixtureHeroPrecondition = {
  notionPageId: string; contentHash: string;
  previousImage: string | null; previousKey: string | null;
};

async function updateManagedArticleFixtureHero(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureHeroPrecondition & { updatedAt: string }, existing: ManagedArticle,
) {
  const keys = ["imageUrl", "imageKey", "imageAlt", "imageCaption", "imageCredit", "imageCreditUrl"] as const;
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      Object.keys(payload).length !== keys.length ||
      keys.some(key => !Object.hasOwn(payload, key) || !(payload[key] === null || typeof payload[key] === "string"))) {
    throw new ArticleUpdateConflictError();
  }
  const { imageUrl, imageKey, imageAlt, imageCaption, imageCredit, imageCreditUrl } = payload;
  if (!(imageKey === null && imageUrl === null ||
      typeof imageKey === "string" && /^articles\/\d{4}\/[a-f0-9-]{36}\.(?:jpg|jpeg|png|webp|avif)$/i.test(imageKey) &&
      imageUrl === "/media/" + imageKey)) throw new ArticleUpdateConflictError();
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, fixtureHeroSet,
    keys.map(key => payload[key] ?? null), { image: guard.previousImage, imageKey: guard.previousKey });
  return { ...existing, image: imageUrl ?? undefined, imageKey: imageKey ?? null,
    imageAlt: imageAlt ?? undefined, imageCaption: imageCaption ?? undefined,
    imageCredit: imageCredit ?? undefined, imageCreditUrl: imageCreditUrl ?? undefined,
    updatedAt, updatedBy: editor };
}

const fixtureUpdatedLabelSet = "content_updated_at = ?7, show_updated_label = ?8";
type FixtureUpdatedLabelPreimage = { date: string | null; show: 0 | 1 };
type FixtureUpdatedLabelGuard = { notionPageId: string; contentHash: string; previous: FixtureUpdatedLabelPreimage };

async function updateManagedArticleFixtureUpdatedLabel(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureUpdatedLabelGuard & { updatedAt: string }, existing: ManagedArticle,
) {
  const { contentUpdatedAt: day, showUpdated } = payload;
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      Object.keys(payload).length !== 2 || typeof showUpdated !== "boolean" ||
      !(day === null || typeof day === "string" && isIsoDay(day)))
    throw new Error("NOTION_ARTICLE_FIXTURE_UPDATED_LABEL_INVALID");
  // A cleared date is still null with the display checkbox checked. Do not
  // invent today's date or ever repurpose the article publication timestamp.
  const contentUpdatedAt = normalizeArticleContentUpdatedAt(day, showUpdated, true);
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, fixtureUpdatedLabelSet,
    [contentUpdatedAt, showUpdated ? 1 : 0], undefined, undefined, guard.previous);
  return { ...existing, contentUpdatedAt, showUpdated, updatedAt, updatedBy: editor };
}

const fixtureTakeawaySet = "takeaway = ?7, takeaway_rich_text_json = ?8";
type FixtureTakeawayPreimage = { text: string; richJson: string | null };
type FixtureTakeawayGuard = { notionPageId: string; contentHash: string; previous: FixtureTakeawayPreimage };

async function updateManagedArticleFixtureTakeaway(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureTakeawayGuard & { updatedAt: string }, existing: ManagedArticle,
) {
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      typeof payload.takeaway !== "string" || Object.keys(payload).length !== 1)
    throw new Error("NOTION_ARTICLE_FIXTURE_TAKEAWAY_INVALID");
  const { projectAdminPlainTakeaway } = await import("./article-editorial-projection.ts");
  const fields = normalizeManagedArticleTakeaway(payload);
  const candidate = projectAdminPlainTakeaway(fields.takeaway, fields.takeawayRichText);
  if (candidate === undefined || (candidate ?? "") !== payload.takeaway)
    throw new Error("NOTION_ARTICLE_FIXTURE_TAKEAWAY_STORAGE_UNREPRESENTABLE");
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, fixtureTakeawaySet,
    [fields.takeaway, JSON.stringify(fields.takeawayRichText)], undefined, undefined, undefined, guard.previous);
  return { ...existing, ...fields, updatedAt, updatedBy: editor };
}

type FixtureTopicGuard = {
  notionPageId: string; contentHash: string;
  previous: readonly import("./article-editorial-fixture-topics.ts").FixtureArticleTopicRef[];
  desired: readonly import("./article-editorial-fixture-topics.ts").FixtureArticleTopicRef[];
};

const fixtureOgImageSet = "og_image_url = ?7, og_image_key = ?8";
type FixtureOgImageGuard = {
  notionPageId: string; contentHash: string;
  previous: import("./article-editorial-fixture-og.ts").StoredArticleOgPointer;
};

async function updateManagedArticleFixtureOgImage(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureOgImageGuard & { updatedAt: string }, existing: ManagedArticle,
) {
  const { ogImageUrl, ogImageKey } = payload;
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      Object.keys(payload).length !== 2 || !Object.hasOwn(payload, "ogImageUrl") || !Object.hasOwn(payload, "ogImageKey"))
    throw new ArticleUpdateConflictError();
  const { canonicalArticleR2Key } = await import("./article-editorial-shadow-media.ts");
  if (!(ogImageUrl === null && ogImageKey === null) &&
      !(typeof ogImageKey === "string" && canonicalArticleR2Key(ogImageKey) === ogImageKey &&
        ogImageUrl === "/media/" + ogImageKey)) throw new Error("NOTION_ARTICLE_FIXTURE_OG_POINTER_UNSAFE");

  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, fixtureOgImageSet,
    [ogImageUrl ?? null, ogImageKey ?? null], undefined, undefined, undefined, undefined, guard.previous);
  return { ...existing, seo: { ...existing.seo, ogImage: ogImageUrl ?? undefined },
    ogImageKey: ogImageKey ?? null, updatedAt, updatedBy: editor };
}

const fixtureAuthorSet = "author_profile_id = ?7, author = ?8";
type FixtureAuthorGuard = {
  notionPageId: string; contentHash: string;
  previous: import("./article-editorial-fixture-author.ts").EditorialAuthorPair;
};

async function updateManagedArticleFixtureAuthor(
  database: D1Database, id: number, payload: ManagedArticleInput, editor: string,
  guard: FixtureAuthorGuard & { updatedAt: string }, existing: ManagedArticle,
) {
  const { readAdminEditorialAuthor, proveEditorialAuthor } = await import("./article-editorial-fixture-author.ts");
  if (existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
      Object.keys(payload).length !== 2 || !Object.hasOwn(payload,"authorProfileId") || !Object.hasOwn(payload,"author"))
    throw new ArticleUpdateConflictError();
  const next = await proveEditorialAuthor(database, readAdminEditorialAuthor({
    authorProfileId: payload.authorProfileId, author: payload.author,
  }));
  if (!next) throw new Error("NOTION_ARTICLE_FIXTURE_AUTHOR_UNVERIFIED");
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(guard.updatedAt) + 1)).toISOString();
  await writeGuardedFixtureArticle(database, id, editor, guard, updatedAt, fixtureAuthorSet,
    [next.profileId, next.byline], undefined, undefined, undefined, undefined, undefined, guard.previous);
  return { ...existing, author: next.byline, authorProfileId: next.profileId, updatedAt, updatedBy: editor };
}

export async function updateManagedArticle(
  id: number,
  payload: ManagedArticleInput,
  editorEmail: string,
  existingArticle?: ManagedArticle,
  schedulingPrecondition?: {
    updatedAt: string;
    status?: "draft" | "scheduled" | "published";
    allowPastDueScheduledContentEdit?: boolean;
    keepEmptyContentUpdatedAt?: boolean;
    fixtureScalar?: FixtureScalarGuard;
    fixtureBody?: { notionPageId: string; contentHash: string; expectedDigest: string };
    fixtureHero?: FixtureHeroPrecondition;
    fixtureUpdatedLabel?: FixtureUpdatedLabelGuard;
    fixtureTakeaway?: FixtureTakeawayGuard;
    fixtureTopics?: FixtureTopicGuard;
    fixtureOgImage?: FixtureOgImageGuard;
    fixtureAuthor?: FixtureAuthorGuard;
  },
) {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  const existing = existingArticle ?? await getManagedArticleById(id);
  if (!existing) return null;
  if (schedulingPrecondition?.fixtureAuthor) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureOgImage ||
        schedulingPrecondition.fixtureTopics || schedulingPrecondition.fixtureTakeaway || schedulingPrecondition.fixtureUpdatedLabel ||
        schedulingPrecondition.fixtureHero || schedulingPrecondition.fixtureBody || schedulingPrecondition.fixtureScalar)
      throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureAuthor(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureAuthor,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureOgImage) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureTopics || schedulingPrecondition.fixtureTakeaway ||
        schedulingPrecondition.fixtureUpdatedLabel || schedulingPrecondition.fixtureHero || schedulingPrecondition.fixtureBody ||
        schedulingPrecondition.fixtureScalar) throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureOgImage(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureOgImage,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureTopics) {
    const { desired, ...guard } = schedulingPrecondition.fixtureTopics;
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureUpdatedLabel || schedulingPrecondition.fixtureHero ||
        schedulingPrecondition.fixtureBody || schedulingPrecondition.fixtureScalar || schedulingPrecondition.fixtureTakeaway ||
        existing.id !== id || existing.status !== "draft" || existing.publishedAt !== null ||
        !Array.isArray(payload.topicIds) || Object.keys(payload).length !== 1 ||
        payload.topicIds.length !== desired.length || payload.topicIds.some((topicId, i) => topicId !== desired[i]?.id))
      throw new ArticleUpdateConflictError();
    const { replaceFixtureArticleTopics } = await import("./article-editorial-fixture-topics.ts");
    const updatedAt = await replaceFixtureArticleTopics({
      database, articleId: id, editor: editorEmail, guard: { ...guard, updatedAt: schedulingPrecondition.updatedAt }, desired,
    });
    const topics = await getArticleTopicsByArticleId(database, id);
    return { ...existing, topics, updatedAt, updatedBy: editorEmail };
  }
  if (schedulingPrecondition?.fixtureTakeaway) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureUpdatedLabel || schedulingPrecondition.fixtureHero ||
        schedulingPrecondition.fixtureBody || schedulingPrecondition.fixtureScalar) throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureTakeaway(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureTakeaway,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureUpdatedLabel) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureHero ||
        schedulingPrecondition.fixtureBody || schedulingPrecondition.fixtureScalar) throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureUpdatedLabel(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureUpdatedLabel,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureHero) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureBody || schedulingPrecondition.fixtureScalar)
      throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureHero(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureHero,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureBody) {
    if (schedulingPrecondition.status !== "draft" || schedulingPrecondition.fixtureScalar)
      throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureBody(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureBody,
    }, existing);
  }
  if (schedulingPrecondition?.fixtureScalar) {
    if (schedulingPrecondition.status !== "draft") throw new ArticleUpdateConflictError();
    return updateManagedArticleFixtureScalar(database, id, payload, editorEmail, {
      updatedAt: schedulingPrecondition.updatedAt, ...schedulingPrecondition.fixtureScalar,
    }, existing);
  }

  // Allow content-only edits of an already-public scheduled article. The
  // persisted publication timestamp must be identical and the caller must
  // protect both the row version and the stored scheduled state (CAS).
  const allowPastDueScheduledContentEdit = schedulingPrecondition?.allowPastDueScheduledContentEdit === true
    && schedulingPrecondition.status === "scheduled"
    && existing.status === "scheduled"
    && payload.status === "scheduled"
    && !!existing.publishedAt
    && payload.publishedAt === existing.publishedAt
    && Date.parse(existing.publishedAt) <= Date.now();
  const input = await normalizeInput(payload, database, existing.authorProfileId, allowPastDueScheduledContentEdit,
    schedulingPrecondition?.keepEmptyContentUpdatedAt === true);
  await assertArticlePublicationV3(database,input,existing,editorEmail === "notion-sync@psipedia.sk");
  const topicIds = payload.topicIds === undefined ? undefined : await validateArticleTopicIds(database, payload.topicIds);
  // Give every successful update a version newer than the one read.
  const previousMillis = Date.parse(existing.updatedAt);
  const now = new Date(Math.max(Date.now(), Number.isFinite(previousMillis) ? previousMillis + 1 : 0)).toISOString();
  const publishedAt = input.status === "published"
    ? input.publishedAt ?? existing.publishedAt ?? now
    : input.status === "scheduled"
      ? input.publishedAt
      : input.publishedAt ?? existing.publishedAt;
  const imageAlt = payload.imageAlt === undefined ? existing.imageAlt ?? null : input.imageAlt;
  const imageCaption = payload.imageCaption === undefined ? existing.imageCaption ?? null : input.imageCaption;
  const imageCredit = payload.imageCredit === undefined ? existing.imageCredit ?? null : input.imageCredit;
  const imageCreditUrl = payload.imageCreditUrl === undefined ? existing.imageCreditUrl ?? null : input.imageCreditUrl;
  const articleStatement = database.prepare(`
    UPDATE managed_articles SET
      slug = ?, title = ?, excerpt = ?, category = ?, portal_section = ?, portal_subpage = ?, news_category = ?, status = ?, accent = ?,
      author = ?, author_profile_id = ?, intro = ?, intro_rich_text_json = ?, takeaway = ?, takeaway_rich_text_json = ?, sources_json = ?, blocks_json = ?,
      image_url = ?, image_key = ?, image_display = ?, image_focus_x = ?, image_focus_y = ?, thumbnail_display_json = ?, detail_display_json = ?, image_alt = ?, image_caption = ?, image_credit = ?, image_credit_url = ?, reading_minutes = ?, social_caption = ?, updated_at = ?,
      published_at = ?, updated_by = ?, content_updated_at = ?, show_updated_label = ?,
      seo_title = ?, meta_description = ?, canonical_url = ?, noindex = ?, focus_keyword = ?,
      og_title = ?, og_description = ?, og_image_url = ?, og_image_key = ?
    WHERE id = ?
      AND (? IS NULL OR updated_at = ?)
      AND (? IS NULL OR status = ?)
    RETURNING *
  `).bind(
    input.slug,
    input.title,
    input.excerpt,
    input.category,
    input.portalSection,
    input.portalSubpage,
    input.newsCategory,
    input.status,
    input.accent,
    input.author,
    input.authorProfileId,
    input.intro,
    JSON.stringify(input.introRichText),
    input.takeaway,
    JSON.stringify(input.takeawayRichText),
    JSON.stringify(input.sources),
    JSON.stringify(input.blocks),
    input.imageUrl,
    input.imageKey,
    payload.imageDisplay === undefined ? existing.imageDisplay ?? "auto" : input.imageDisplay,
    payload.imageFocusX === undefined ? existing.imageFocusX ?? null : input.imageFocusX,
    payload.imageFocusY === undefined ? existing.imageFocusY ?? null : input.imageFocusY,
    (payload.thumbnailImageDisplay === undefined ? existing.thumbnailImageDisplay : input.thumbnailImageDisplay) ? JSON.stringify(payload.thumbnailImageDisplay === undefined ? existing.thumbnailImageDisplay : input.thumbnailImageDisplay) : null,
    (payload.detailImageDisplay === undefined ? existing.detailImageDisplay : input.detailImageDisplay) ? JSON.stringify(payload.detailImageDisplay === undefined ? existing.detailImageDisplay : input.detailImageDisplay) : null,
    imageAlt,
    imageCaption,
    imageCredit,
    imageCreditUrl,
    input.readingMinutes,
    input.socialCaption ?? "",
    now,
    publishedAt,
    editorEmail,
    input.contentUpdatedAt,
    input.showUpdated ? 1 : 0,
    input.seoTitle,
    input.metaDescription,
    input.canonicalUrl,
    input.noindex ? 1 : 0,
    input.focusKeyword,
    input.ogTitle,
    input.ogDescription,
    input.ogImageUrl,
    input.ogImageKey,
    id,
    schedulingPrecondition?.updatedAt ?? null,
    schedulingPrecondition?.updatedAt ?? null,
    schedulingPrecondition?.status ?? null,
    schedulingPrecondition?.status ?? null,
  );

  // The compare-and-swap must succeed before changing any related records.
  // D1 batch commits even when UPDATE RETURNING returns no rows.
  const [articleResult] = await database.batch([articleStatement]);
  const result = (articleResult.results?.[0] ?? null) as unknown as ArticleRow | null;
  if (!result && schedulingPrecondition?.status) throw new ArticleRescheduleConflictError();
  if (!result && schedulingPrecondition) throw new ArticleUpdateConflictError();
  if (!result) return null;
  if (topicIds !== undefined) {
    await database.batch(replaceArticleTopicStatements(database, id, topicIds, now));
  }
  await syncArticleBreeds(database, id, input.relatedBreedIds, editorEmail);
  const topics = topicIds === undefined ? existing.topics : await getArticleTopicsByArticleId(database, id);
  return rowToManagedArticle(result, input.relatedBreedIds, topics);
}

/**
 * Calendar-only scheduling adapter: reuse updateManagedArticle's exact
 * normalization, future-date and publication QA rules. All non-schedule
 * fields are carried over from the freshest server snapshot.
 * The conditional UPDATE prevents overwriting concurrent editor changes.
 */
export async function rescheduleManagedArticle(
  id: number,
  publishedAt: string,
  expectedUpdatedAt: string,
  editorEmail: string,
) {
  const existing = await getManagedArticleById(id);
  if (!existing) return null;
  if ((existing.status !== "scheduled" && existing.status !== "draft") || existing.updatedAt !== expectedUpdatedAt ||
    (existing.status === "scheduled" && existing.publishedAt && Date.parse(existing.publishedAt) <= Date.now())) {
    throw new ArticleRescheduleConflictError();
  }
  const payload: ManagedArticleInput = {
    title: existing.title,
    slug: existing.slug,
    excerpt: existing.excerpt,
    category: existing.category,
    portalSection: existing.portalSection,
    portalSubpage: existing.portalSubpage ?? null,
    newsCategory: existing.newsCategory ?? null,
    accent: existing.accent,
    author: existing.author,
    authorProfileId: existing.authorProfileId,
    intro: existing.intro,
    introRichText: existing.introRichText,
    takeaway: existing.takeaway,
    takeawayRichText: existing.takeawayRichText,
    sections: existing.sections,
    sources: existing.sources,
    blocks: existing.blocks,
    imageUrl: existing.image ?? null,
    imageKey: existing.imageKey,
    imageDisplay: existing.imageDisplay,
    imageFocusX: existing.imageFocusX,
    imageFocusY: existing.imageFocusY,
    imageAlt: existing.imageAlt ?? null,
    imageCaption: existing.imageCaption ?? null,
    imageCredit: existing.imageCredit ?? null,
    imageCreditUrl: existing.imageCreditUrl ?? null,
    readingMinutes: existing.readingMinutes,
    contentUpdatedAt: existing.contentUpdatedAt,
    showUpdated: existing.showUpdated,
    seoTitle: existing.seo?.title ?? "",
    metaDescription: existing.seo?.description ?? "",
    canonicalUrl: existing.seo?.canonicalUrl ?? "",
    noindex: existing.seo?.noindex ?? false,
    focusKeyword: existing.seo?.focusKeyword ?? "",
    ogTitle: existing.seo?.ogTitle ?? "",
    ogDescription: existing.seo?.ogDescription ?? "",
    ogImageUrl: existing.seo?.ogImage ?? null,
    ogImageKey: existing.ogImageKey,
    relatedBreedIds: existing.relatedBreedIds,
    status: "scheduled",
    publishedAt,
  };
  if (existing.status === "draft") {
    return updateManagedArticle(id, payload, editorEmail, existing, { updatedAt: expectedUpdatedAt, status: "draft" });
  }
  return updateManagedArticle(id, payload, editorEmail, existing, { updatedAt: expectedUpdatedAt, status: "scheduled" });
}

export type ArticleContentQaAuditFinding = ArticleQaIssue & {
  articleId: number;
  slug: string;
};

export async function auditPublishedArticleContentQa(): Promise<{
  findings: ArticleContentQaAuditFinding[];
  counts: { blocker: number; warning: number; info: number };
}> {
  const database = requireD1Binding();
  const now = new Date().toISOString();
  const result = await database.prepare(`
    SELECT *
    FROM managed_articles
    WHERE status = 'published' OR (status = 'scheduled' AND published_at <= ?)
    ORDER BY id
  `).bind(now).all<ArticleRow>();

  const findings: ArticleContentQaAuditFinding[] = [];
  for (const row of result.results) {
    const article = rowToManagedArticle(row);
    const payload: ManagedArticleInput = {
      slug: article.slug,
      title: article.title,
      excerpt: article.excerpt,
      category: article.category,
      portalSection: article.portalSection,
      portalSubpage: article.portalSubpage ?? null,
      newsCategory: article.newsCategory ?? null,
      status: "published",
      author: article.author,
      intro: article.intro,
      takeaway: article.takeaway,
      sections: article.sections,
      blocks: article.blocks ?? [],
      sources: (article.blocks ?? []).some((block) => block.type === "source") ? [] : article.sources,
      imageUrl: article.image ?? null,
      imageAlt: article.imageAlt ?? null,
      canonicalUrl: article.seo?.canonicalUrl ?? "",
    };
    const issues = [
      ...assessArticleContentQa(payload),
      ...await relatedTargetQaIssues(database, article.blocks ?? []),
    ];
    for (const finding of issues) findings.push({
      articleId: article.id,
      slug: article.slug,
      ...finding,
    });
  }

  return {
    findings,
    counts: {
      blocker: findings.filter((item) => item.severity === "BLOCKER").length,
      warning: findings.filter((item) => item.severity === "WARNING").length,
      info: findings.filter((item) => item.severity === "INFO").length,
    },
  };
}

export async function deleteManagedArticle(id: number) {
  const database = requireD1Binding();
  await ensureArticleStore(database);
  await database.prepare("DELETE FROM breed_article_relations WHERE article_id=?").bind(id).run();
  const row = await database
    .prepare("DELETE FROM managed_articles WHERE id = ? RETURNING *")
    .bind(id)
    .first<ArticleRow>();
  return row ? rowToManagedArticle(row) : null;
}

export function isArticleSlugConflict(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("UNIQUE constraint failed") || message.includes("managed_articles.slug");
}
