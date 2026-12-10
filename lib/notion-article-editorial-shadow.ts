import {
  digestArticleEditorialValues, projectAdminArticleEditorialValues, projectNotionArticleEditorialValues,
} from "./article-editorial-projection.ts";
import {
  planArticleEditorialSync, type ArticleEditorialGroup, type EditorialObservation, type EditorialReview,
} from "./article-editorial-sync-plan.ts";

export type ArticleEditorialShadowPair = Readonly<{ articleId: number; notionPageId: string }>;
type ShadowArticle = { id: number; status: string; publishedAt?: string | null; slug: string };
type ShadowPage = {
  id: string;
  archived?: boolean;
  in_trash?: boolean;
  parent?: { type?: string; data_source_id?: string };
  properties?: Record<string, unknown>;
};
type ShadowMapping = { article_id: number; notion_page_id: string };
type Direction = "admin-to-notion" | "notion-to-admin";
const hex = /^[0-9a-f]{32}$/i;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function normalizedId(value: unknown): string | null {
  if (typeof value !== "string" || (!hex.test(value) && !uuid.test(value))) return null;
  return value.replaceAll("-", "").toLowerCase();
}

/** Single exact opt-in pair. Absent or malformed bindings never activate shadow observation. */
export function parseArticleEditorialShadowPair(value: unknown): ArticleEditorialShadowPair | null {
  if (typeof value !== "string") return null;
  const [id, page, extra] = value.split(":");
  if (extra !== undefined || !/^[1-9][0-9]*$/.test(id)) return null;
  const normalized = normalizedId(page);
  const articleId = Number(id);
  if (!normalized || !Number.isSafeInteger(articleId)) return null;
  return { articleId, notionPageId: normalized };
}

function row(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function identityText(value: unknown): string | undefined {
  const prop = row(value);
  if (prop?.type !== "rich_text" || prop.has_more === true || !Array.isArray(prop.rich_text) ||
      prop.rich_text.length >= 25) return undefined;
  let result = "";
  for (const value of prop.rich_text) {
    const item = row(value);
    if (item?.type !== "text" || typeof item.plain_text !== "string" || item.href || row(item.text)?.link) return undefined;
    result += item.plain_text;
  }
  return result;
}

export function matchesArticleEditorialShadowPair(input: {
  pair: ArticleEditorialShadowPair | null;
  dataSourceId?: string;
  page: ShadowPage;
  article: ShadowArticle;
  mapping: ShadowMapping;
}): boolean {
  const { pair, dataSourceId, page, article, mapping } = input;
  if (!pair || article.status !== "draft" || article.publishedAt !== null) return false;
  const mappedPair = resolveMappedArticleEditorialPair({ dataSourceId, page, article, mapping });
  if (!mappedPair || mappedPair.articleId !== pair.articleId || mappedPair.notionPageId !== pair.notionPageId) return false;
  const props = page.properties ?? {};
  const state = row(props.Stav), optIn = row(props["Odoslať na Psipedia"]);
  const stateName = state?.type === "select" ? row(state.select)?.name : undefined;
  if (stateName !== "Draft" && !(stateName === "Ready" && optIn?.type === "checkbox" && optIn.checkbox === true)) return false;
  const published = row(props["Dátum publikácie"]), publicUrl = row(props["URL Psipedia"]);
  return published?.type === "date" && published.date === null &&
    publicUrl?.type === "url" && publicUrl.url === null;
}

/** Prove identity only. Callers must separately verify lifecycle and write authority. */
export function resolveMappedArticleEditorialPair(input: {
  dataSourceId?: string;
  page: ShadowPage;
  article: Pick<ShadowArticle, "id" | "slug">;
  mapping: ShadowMapping;
}): ArticleEditorialShadowPair | null {
  const { dataSourceId, page, article, mapping } = input;
  const source = normalizedId(dataSourceId);
  const notionPageId = normalizedId(page.id);
  if (!source || !notionPageId || !Number.isSafeInteger(article.id) || article.id < 1 ||
      !article.slug || mapping.article_id !== article.id || normalizedId(mapping.notion_page_id) !== notionPageId ||
      page.archived || page.in_trash || page.parent?.type !== "data_source_id" ||
      normalizedId(page.parent.data_source_id) !== source) return null;
  const props = page.properties ?? {};
  if (identityText(props["Psipedia ID"]) !== String(article.id) || identityText(props.Slug) !== article.slug) return null;
  return { articleId: article.id, notionPageId };
}

export type ArticleEditorialShadowReport = Readonly<{
  direction: Direction;
  toAdmin: readonly ArticleEditorialGroup[];
  toNotion: readonly ArticleEditorialGroup[];
  equal: readonly ArticleEditorialGroup[];
  review: readonly EditorialReview[];
}>;

/** Read-only scalar observation. No projection is inferred for an unverified body or photo. */
export async function observeArticleEditorialShadow(args: {
  article: Record<string, unknown>;
  page: ShadowPage;
  agreed: EditorialObservation | undefined;
  direction: Direction;
}): Promise<ArticleEditorialShadowReport> {
  const [notion, admin] = await Promise.all([
    digestArticleEditorialValues(projectNotionArticleEditorialValues(args.page.properties ?? {})),
    digestArticleEditorialValues(projectAdminArticleEditorialValues(args.article)),
  ]);
  const plan = planArticleEditorialSync(notion, admin, args.agreed ?? {});
  return {
    direction: args.direction,
    toAdmin: plan.toAdmin.map(change => change.group),
    toNotion: plan.toNotion.map(change => change.group),
    equal: Object.keys(plan.confirmedEqual) as ArticleEditorialGroup[],
    review: plan.review,
  };
}
