import { projectAdminArticleEditorialValues } from "./article-editorial-projection.ts";

const columns = {
  title: "title", excerpt: "excerpt", socialCaption: "social_caption",
  seoTitle: "seo_title", metaDescription: "meta_description", focusKeyword: "focus_keyword",
  ogTitle: "og_title", ogDescription: "og_description", noindex: "noindex", canonicalOverride: "canonical_url",
} as const;

export type ArticleEditorialFixtureScalar = keyof typeof columns;
export type ArticleEditorialFixtureScalarAssignment = `${typeof columns[ArticleEditorialFixtureScalar]} = ?7`;

export function isArticleEditorialFixtureScalar(group: string): group is ArticleEditorialFixtureScalar {
  return Object.hasOwn(columns, group);
}

export function articleFixtureScalarColumn(group: ArticleEditorialFixtureScalar) {
  if (!isArticleEditorialFixtureScalar(group)) throw new Error("NOTION_ARTICLE_FIXTURE_GROUP_UNSUPPORTED");
  return columns[group];
}

export function articleFixtureScalarInputKey(group: ArticleEditorialFixtureScalar) {
  return group === "canonicalOverride" ? "canonicalUrl" : group;
}

const seoKeys = {
  seoTitle: "title", metaDescription: "description", focusKeyword: "focusKeyword",
  ogTitle: "ogTitle", ogDescription: "ogDescription", canonicalOverride: "canonicalUrl",
} as const;

/** A loaded empty text and an explicit numeric checkbox are valid observations.
 * A missing or malformed SQL cell is not a request to clear anything. */
export function projectArticleFixtureScalarRow(group: ArticleEditorialFixtureScalar, value: unknown) {
  if (group === "noindex") return value === 0 || value === 1 ? { noindex: value === 1 } : {};
  if (typeof value !== "string") return {};
  return group === "title" || group === "excerpt" || group === "socialCaption"
    ? projectAdminArticleEditorialValues({ [group]: value })
    : projectAdminArticleEditorialValues({ seo: { [seoKeys[group]]: value } });
}
