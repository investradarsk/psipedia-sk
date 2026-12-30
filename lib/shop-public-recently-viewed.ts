import type { PublicShopProduct } from "./shop-public-catalog";

/**
 * Recently viewed products for the gated public shop. Only product slugs
 * live in the visitor's browser (localStorage); nothing is sent anywhere.
 * The strip always renders from the current Printify/Printful catalogue
 * projection, so stale or hidden products drop out automatically.
 */

export const PUBLIC_RECENTLY_VIEWED_LIMIT = 8;

export function recordPublicRecentlyViewed(viewed: readonly string[], slug: string): string[] {
  const clean = slug.trim();
  if (!clean) return [...viewed].slice(0, PUBLIC_RECENTLY_VIEWED_LIMIT);
  return [clean, ...viewed.filter((item) => item !== clean)].slice(0, PUBLIC_RECENTLY_VIEWED_LIMIT);
}

export function parseStoredPublicRecentlyViewed(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0),
      ),
    ].slice(0, PUBLIC_RECENTLY_VIEWED_LIMIT);
  } catch {
    return [];
  }
}

/**
 * Undo for clearing the history: slugs viewed since the clear stay newest,
 * the cleared ones follow in their original order, without duplicates.
 */
export function restoreClearedPublicRecentlyViewed(
  current: readonly string[],
  cleared: readonly string[],
): string[] {
  return [...new Set([...current, ...cleared])].slice(0, PUBLIC_RECENTLY_VIEWED_LIMIT);
}

/** Recently viewed products from the current catalogue, newest first. */
export function recentlyViewedPublicProducts(
  viewed: readonly string[],
  products: readonly PublicShopProduct[],
  excludeSlug?: string,
): PublicShopProduct[] {
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  return viewed.flatMap((slug) => {
    if (slug === excludeSlug) return [];
    const product = bySlug.get(slug);
    return product ? [product] : [];
  });
}
