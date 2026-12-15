import { getArticleAdoptionCards } from "@/lib/article-adoption-card-store";
import type { ArticleAdoptionCards } from "@/lib/article-adoption-card";
import type { Article } from "@/lib/content";
import { articleHref, articlePortalSection } from "@/lib/portal";
import { getPublishedArticle, getPublishedArticleSummaries, getRelatedPublishedArticles } from "@/lib/article-store";
import {
  firstManualRelatedPath,
  normalizedInternalArticlePath,
  selectAutomaticMidRelated,
  selectEndRelated,
} from "@/lib/article-magazine-selection";

export type ArticleMagazineData = {
  midRelated: Article | null;
  endRelated: Article[];
  manualRelatedResolved: boolean;
  relatedImages?: Record<string, string>;
  adoptionCards?: ArticleAdoptionCards;
};

async function resolveManualRelatedArticle(article: Article) {
  const path = firstManualRelatedPath(article);
  if (!path) return null;
  const slug = path.split("/").filter(Boolean).at(-1);
  if (!slug || slug === article.slug) return null;

  const candidate = await getPublishedArticle(slug);
  if (!candidate || candidate.slug === article.slug) return null;
  return articleHref(candidate).replace(/\/+$/, "") === path ? candidate : null;
}

export async function getArticleMagazineData(article: Article): Promise<ArticleMagazineData> {
  const section = articlePortalSection(article);
  const manualPath = firstManualRelatedPath(article);

  const [manualRelated, topicCandidates, endCandidates, adoptionCards] = await Promise.all([
    manualPath
      ? resolveManualRelatedArticle(article).catch((error) => {
          console.error("Article magazine manual related read failed", {
            articleSlug: article.slug,
            error: error instanceof Error ? error.message : String(error),
          });
          return null;
        })
      : Promise.resolve(null),
    getPublishedArticleSummaries({ portalSection: section, limit: 120 }).catch((error) => {
      console.error("Article magazine topic candidates read failed", {
        articleSlug: article.slug,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }),
    getRelatedPublishedArticles(article, 6).catch((error) => {
      console.error("Article magazine end recommendations read failed", {
        articleSlug: article.slug,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }),
    getArticleAdoptionCards(article.blocks),
  ]);

  const automaticRelated = manualRelated ? null : selectAutomaticMidRelated(article, topicCandidates);
  const midRelated = manualRelated ?? automaticRelated;
  const endRelated = selectEndRelated(article, endCandidates, midRelated, 3);

  // Resolve only actual published article targets. Never use a draft or an external image proxy.
  const relatedPaths = [...new Set((article.blocks ?? []).flatMap(block => block.type === "related" && normalizedInternalArticlePath(block.href) ? [block.href] : []))];
  const relatedImages: Record<string, string> = {};
  await Promise.all(relatedPaths.map(async href => {
    const path = normalizedInternalArticlePath(href);
    if (!path) return;
    const slug = path.split("/").at(-1);
    if (!slug || slug === article.slug) return;
    try {
      const target = manualRelated?.slug === slug ? manualRelated : await getPublishedArticle(slug);
      if (target?.image && articleHref(target).replace(/\/+$/, "") === path) relatedImages[href] = target.image;
    } catch { /* the link card remains usable without an image */ }
  }));
  return {
    relatedImages,
    adoptionCards,
    midRelated,
    endRelated,
    manualRelatedResolved: Boolean(manualRelated),
  };
}
