import { articleAdoptionSlug, type ArticleAdoptionCard, type ArticleAdoptionCards } from "@/lib/article-adoption-card";
import type { ArticleBlock } from "@/lib/article-blocks";
import { getPublicAdoptionBySlug } from "@/lib/adoption-store";

export async function getArticleAdoptionCards(blocks: ArticleBlock[] = []): Promise<ArticleAdoptionCards> {
  const slugs = [...new Set(blocks.flatMap((block) => {
    if (block.type !== "cta" || block.sponsored) return [];
    const slug = articleAdoptionSlug(block.url);
    return slug ? [slug] : [];
  }))].slice(0, 8);

  const entries = await Promise.all(slugs.map(async (slug): Promise<[string, ArticleAdoptionCard] | null> => {
    try {
      const dog = await getPublicAdoptionBySlug(slug);
      return dog ? [slug, { name: dog.name, image: dog.mainImage }] : null;
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}
