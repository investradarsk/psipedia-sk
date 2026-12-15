import { env } from "cloudflare:workers";
import { getPublicAdoptionBySlug, type AdoptionD1Database } from "@/lib/adoption-store";
import { articleProfileImage, articleProfileReference, type ArticleProfileCards, type ArticleProfileTarget } from "@/lib/article-profile-card";
import type { ArticleBlock } from "@/lib/article-blocks";
import { breedCategorySlug } from "@/lib/breed-canonical";
import { getPublishedBreed } from "@/lib/breed-store";
import { getPublishedDirectoryProfile } from "@/lib/directory-store";
import { getPublishedEshopBySlug } from "@/lib/eshop-ratings";
import { getPublishedEvent } from "@/lib/event-store";
import { getPublicOrganizationBySlug } from "@/lib/help-organization-store";
import { getPublishedHelpCase } from "@/lib/help-store";
import { getPublicDogReport } from "@/lib/lost-found-dog-store";
import { dogReportTitle } from "@/lib/lost-found-dogs";

async function readProfile({ kind, slug, ...target }: ArticleProfileTarget) {
  const category = "category" in target ? target.category : undefined;
  switch (kind) {
    case "adoption": {
      const dog = await getPublicAdoptionBySlug(slug);
      return dog ? { name: dog.name, image: dog.mainImage } : null;
    }
    case "directory": {
      const profile = category ? await getPublishedDirectoryProfile(category, slug) : null;
      return profile ? { name: profile.name, image: profile.imageUrl } : null;
    }
    case "organization": {
      const db = (env as unknown as { DB?: AdoptionD1Database }).DB;
      const profile = db ? await getPublicOrganizationBySlug(slug, db) : null;
      return profile ? { name: profile.name, image: profile.imageUrl } : null;
    }
    case "breed": {
      const breed = await getPublishedBreed(slug);
      return breed && (!category || category === breedCategorySlug(breed.fciGroup))
        ? { name: breed.name, image: breed.image } : null;
    }
    case "event": {
      const item = await getPublishedEvent(slug);
      return item ? { name: item.title, image: item.imageUrl } : null;
    }
    case "lost-found": {
      const report = await getPublicDogReport(category === "stratene-psy" ? "LOST" : "FOUND", slug);
      return report?.status === "ACTIVE"
        ? { name: dogReportTitle(report), image: report.mainImage } : null;
    }
    case "help": {
      const item = category ? await getPublishedHelpCase(category, slug) : null;
      return item ? { name: item.title, image: item.imageUrl } : null;
    }
    case "eshop": {
      const shop = await getPublishedEshopBySlug(slug);
      return shop ? { name: shop.name, image: shop.logoUrl } : null;
    }
  }
}

export async function getArticleProfileCards(blocks: ArticleBlock[] = []): Promise<ArticleProfileCards> {
  const targets = new Map<string, ArticleProfileTarget>();
  for (const block of blocks) {
    if (block.type !== "cta" || block.sponsored) continue;
    const ref = articleProfileReference(block.url);
    if (ref) targets.set(ref.path, ref.target);
    if (targets.size === 8) break;
  }
  const cards: ArticleProfileCards = {};
  await Promise.all([...targets].map(async ([path, target]) => {
    try {
      const profile = await readProfile(target);
      if (profile?.name) {
        cards[path] = { kind: target.kind, name: profile.name, image: articleProfileImage(profile.image) };
      }
    } catch { /* Optional copy and photo; the original editorial link still renders. */ }
  }));
  return cards;
}
