import type { ArticlePortalSection } from "./portal.ts";
import { articleEffectiveStatusSql } from "./article-effective-status.ts";
import {
  adminContainsNeedle,
  boundedAdminPage,
  boundedAdminPageSize,
  sqlFoldAdminText,
} from "./admin-list-query.ts";

export const articleAdminStatuses = ["all", "published", "scheduled", "draft"] as const;
export const articleAdminPortalSections = [
  "clanky",
  "novinky",
  "steniatka",
  "starostlivost",
  "aktivity",
  "podujatia",
  "adresar",
  "pomoc-psom",
  "recenzie",
] as const satisfies readonly ArticlePortalSection[];
export const articleAdminSorts = ["updated", "title"] as const;
export const articleAdminDirections = ["asc", "desc"] as const;

export type ArticleAdminStatus = (typeof articleAdminStatuses)[number];
export type ArticleAdminSort = (typeof articleAdminSorts)[number];
export type ArticleAdminDirection = (typeof articleAdminDirections)[number];
export type ArticleAdminPortalSection = "all" | ArticlePortalSection;
export type ArticleFacebookShareFilter = "marked" | "unmarked";

export type ArticleAdminListFilters = {
  query: string;
  status: ArticleAdminStatus;
  portalSection: ArticleAdminPortalSection;
  sort: ArticleAdminSort;
  direction: ArticleAdminDirection;
  topicId?: number | null;
  publishedFrom?: string;
  publishedBefore?: string;
  page: number;
  pageSize: number;
};

export function parseArticleAdminListFilters(params: { get(name: string): string | null }): ArticleAdminListFilters {
  const status = params.get("status") ?? "all";
  const section = params.get("section") ?? "all";
  const sort = params.get("sort") ?? "updated";
  const direction = params.get("direction") ?? "desc";
  const topicIdRaw = Number.parseInt(params.get("topic") ?? "", 10);
  return {
    query: (params.get("query") ?? params.get("q") ?? "").trim().slice(0, 120),
    status: (articleAdminStatuses as readonly string[]).includes(status) ? status as ArticleAdminStatus : "all",
    portalSection: section === "all" || (articleAdminPortalSections as readonly string[]).includes(section)
      ? section as ArticleAdminPortalSection
      : "all",
    sort: (articleAdminSorts as readonly string[]).includes(sort) ? sort as ArticleAdminSort : "updated",
    direction: (articleAdminDirections as readonly string[]).includes(direction) ? direction as ArticleAdminDirection : "desc",
    topicId: Number.isSafeInteger(topicIdRaw) && topicIdRaw > 0 ? topicIdRaw : null,
    page: boundedAdminPage(params.get("page")),
    pageSize: boundedAdminPageSize(params.get("pageSize")),
  };
}

export function articleAdminListHref(
  basePath: string,
  filters: ArticleAdminListFilters,
  overrides: Partial<ArticleAdminListFilters> = {},
) {
  const next = { ...filters, ...overrides };
  const params = new URLSearchParams();
  if (next.query) params.set("query", next.query);
  if (next.status !== "all") params.set("status", next.status);
  if (next.portalSection !== "all") params.set("section", next.portalSection);
  if (next.sort !== "updated") params.set("sort", next.sort);
  if (next.direction !== "desc") params.set("direction", next.direction);
  if (next.topicId) params.set("topic", String(next.topicId));
  if (next.pageSize !== 50) params.set("pageSize", String(next.pageSize));
  if (next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return `${basePath}${query ? `?${query}` : ""}`;
}

export function buildArticleAdminListQuery(
  filters: ArticleAdminListFilters,
  portalSection?: ArticlePortalSection,
  now = new Date().toISOString(),
  facebookShareFilter?: ArticleFacebookShareFilter,
) {
  const clauses: string[] = [];
  const bindings: Array<string | number> = [];
  if (portalSection) {
    clauses.push("portal_section = ?");
    bindings.push(portalSection);
  }
  if (filters.status !== "all") {
    clauses.push(`(${articleEffectiveStatusSql()}) = ?`);
    bindings.push(now, filters.status);
  }
  if (filters.topicId) {
    clauses.push("EXISTS (SELECT 1 FROM article_topic_assignments ata WHERE ata.article_id = managed_articles.id AND ata.topic_id = ?)");
    bindings.push(filters.topicId);
  }
  if (filters.publishedFrom) {
    clauses.push("julianday(published_at) >= julianday(?)");
    bindings.push(filters.publishedFrom);
  }
  if (filters.publishedBefore) {
    clauses.push("julianday(published_at) < julianday(?)");
    bindings.push(filters.publishedBefore);
  }
  if (facebookShareFilter) {
    // Match the manually checked marker only, never the Facebook planner's publication state.
    const exists = "EXISTS (SELECT 1 FROM facebook_content_share_markers marker WHERE marker.content_type = 'article' AND marker.entity_id = managed_articles.id)";
    clauses.push(facebookShareFilter === "marked" ? exists : `NOT ${exists}`);
  }
  const idMatch = /^#?([1-9]\d*)$/.exec(filters.query.trim());
  const needle = idMatch ? "" : adminContainsNeedle(filters.query);
  if (idMatch) {
    clauses.push("managed_articles.id = ?");
    bindings.push(Number(idMatch[1]));
  } else if (needle) {
    const searchable = sqlFoldAdminText(
      "coalesce(title, '') || ' ' || coalesce(slug, '') || ' ' || coalesce(excerpt, '') || ' ' || coalesce(category, '')",
    );
    clauses.push(`${searchable} LIKE ? ESCAPE '\\'`);
    bindings.push(needle);
  }
  const direction = filters.direction === "asc" ? "ASC" : "DESC";
  const orderBy = filters.sort === "title"
    ? `title COLLATE NOCASE ${direction}, id ${direction}`
    : `updated_at ${direction}, id ${direction}`;
  return {
    where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "",
    bindings,
    orderBy,
    page: filters.page,
    pageSize: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  };
}
