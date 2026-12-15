import type { Article } from "@/lib/content";
import { articlePortalSection, type ArticlePortalSection } from "@/lib/portal";

export const homepageEditorialSections = ["steniatka", "starostlivost", "aktivity", "novinky", "recenzie", "clanky"] as const;

export type HomepageEditorialSection = (typeof homepageEditorialSections)[number];

export type HomepageArticleSelection = {
  latest: Article[];
  bySection: Record<HomepageEditorialSection, Article[]>;
};

function publicationTime(article: Article): number {
  const timestamp = Date.parse(article.publishedAtIso ?? "");
  if (Number.isFinite(timestamp)) return timestamp;
  const date = Date.parse(article.dateIso);
  return Number.isFinite(date) ? date : Number.NEGATIVE_INFINITY;
}

function comparePublishedArticles(left: Article, right: Article) {
  const leftTime = publicationTime(left);
  const rightTime = publicationTime(right);
  if (leftTime !== rightTime) return leftTime > rightTime ? -1 : 1;
  return left.slug.localeCompare(right.slug, "sk-SK");
}

export function selectHomepageArticles(
  articles: Article[],
  options: { latestLimit?: number; sectionLimit?: number; backfillSectionsFromLatest?: boolean } = {},
): HomepageArticleSelection {
  const latestLimit = Math.max(1, Math.trunc(options.latestLimit ?? 5));
  const sectionLimit = Math.max(1, Math.trunc(options.sectionLimit ?? 3));
  // Kept in the signature for older callers; never re-use articles already on the front page.
  // The front page is a magazine: newest published stories from every editorial category.
  // Articles without photos remain eligible and use the shared text-only card.
  const ordered = [...articles].sort(comparePublishedArticles);
  const latest = ordered.slice(0, latestLimit);
  const usedSlugs = new Set(latest.map((article) => article.slug));

  const bySection = Object.fromEntries(
    homepageEditorialSections.map((section) => {
      const selected = ordered
        .filter((article) => articlePortalSection(article) === section && !usedSlugs.has(article.slug))
        .slice(0, sectionLimit);

      selected.forEach((article) => usedSlugs.add(article.slug));
      return [section, selected];
    }),
  ) as Record<HomepageEditorialSection, Article[]>;

  return { latest, bySection };
}

export function homepageArticleSection(article: Article): ArticlePortalSection {
  return articlePortalSection(article);
}
