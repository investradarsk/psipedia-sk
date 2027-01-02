import type { NewsCategorySlug } from "./news.ts";
import { normalizedArticleSearchProjection } from "./article-archive.ts";
import { normalizeArticleTopicKey } from "./article-search-text.ts";

export const NEWS_ARCHIVE_PAGE_SIZE = 16;
export const NEWS_ARCHIVE_INDEX_OPTIONS = { indexPagination: true, paginationParam: "strana" } as const;

type SearchParams = Record<string, string | string[] | undefined>;

export function parseNewsArchive(params: SearchParams = {}) {
  const rawPage = typeof params.strana === "string" ? params.strana : "";
  const requested = /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, 10000) : 1;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  return { page, query: rawQuery?.trim().slice(0, 100) ?? "", offset: (page - 1) * NEWS_ARCHIVE_PAGE_SIZE };
}

export function newsArchiveHref(path: string, page = 1, query = "") {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim().slice(0, 100));
  if (page > 1) params.set("strana", String(page));
  return params.size ? `${path}?${params}` : path;
}

/** One extra row determines whether more published news exist. */
export function newsArchiveSlice<T>(rows: T[], state: ReturnType<typeof parseNewsArchive>) {
  return { articles: rows.slice(0, NEWS_ARCHIVE_PAGE_SIZE), page: state.page, query: state.query, hasNext: rows.length > NEWS_ARCHIVE_PAGE_SIZE };
}

export function newsArchiveReadOptions(state: ReturnType<typeof parseNewsArchive>, category?: NewsCategorySlug) {
  return { portalSection: "novinky" as const, newsCategory: category, newsQuery: state.query, limit: NEWS_ARCHIVE_PAGE_SIZE + 1, offset: state.offset };
}

// LIKE with a literal search term; raw percent/underscore characters must not
// become wildcards. Escape with ! so there are no SQL string-literal ambiguities.
export function newsSearchLike(query: string) {
  return `%${query.replace(/[!%_]/g, (c) => `!${c}`)}%`;
}

export function newsQuerySlug(query: string) {
  return query.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("sk").replace(/\s+/g, "-");
}

/** Match the same literal phrase regardless of Slovak/Czech accents and case. */
export function buildNewsArchiveSearch(query: string) {
  const text = normalizeArticleTopicKey(query);
  const slug = newsQuerySlug(query);
  if (!query.trim()) return null;
  if (!text && !slug) return { where: "0 = 1", bindings: [] };
  // A separator prevents a phrase from incorrectly spanning title and excerpt.
  const projectedText = normalizedArticleSearchProjection("COALESCE(title,'') || char(31) || COALESCE(excerpt,'')");
  const clauses: string[] = [];
  const bindings: string[] = [];
  if (text) {
    clauses.push(`id IN (SELECT id FROM (${projectedText}) WHERE instr(archive_text, ?) > 0)`);
    bindings.push(text);
  }
  if (slug) {
    clauses.push("instr(lower(slug), ?) > 0");
    bindings.push(slug);
  }
  return { where: `(${clauses.join(" OR ")})`, bindings };
}

export function matchesNewsArchiveSearch(article: { title: string; excerpt: string; slug: string }, query: string) {
  const text = normalizeArticleTopicKey(query);
  const slug = newsQuerySlug(query);
  return !query.trim() ||
    (Boolean(text) && [article.title, article.excerpt].some(value => normalizeArticleTopicKey(value).includes(text))) ||
    (Boolean(slug) && article.slug.toLowerCase().includes(slug));
}
