import type { ShopPreviewProduct } from "./shop-supplier-preview";

/**
 * Public shop gate. The shop stays invisible (404) until the owner decides
 * on the seller and payments and explicitly sets PSIPEDIA_PUBLIC_SHOP=1.
 * Any other value, including a missing variable, keeps it closed.
 */
export function isPublicShopEnabled(value: unknown): boolean {
  return value === "1";
}

export type PublicShopProduct = {
  slug: string;
  title: string;
  category: string;
  description: string;
  priceCents: number;
  image: string;
  gallery: string[];
  variants: string[];
  variantPrices?: { label: string; priceCents: number }[];
  sizeGuide?: string;
  breedNames?: string[];
};

export function publicShopSlug(product: Pick<ShopPreviewProduct, "supplier" | "id">): string {
  return `${product.supplier.toLowerCase()}-${product.id}`;
}

export function parsePublicShopSlug(
  slug: string,
): { supplier: "Printify" | "Printful"; id: string } | null {
  const match = /^(printify|printful)-(.+)$/.exec(slug);
  if (!match) return null;
  const [, supplier, id] = match;
  if (supplier === "printify" && !/^[a-f0-9]{24}$/i.test(id)) return null;
  if (supplier === "printful" && !/^\d{1,15}$/.test(id)) return null;
  return { supplier: supplier === "printify" ? "Printify" : "Printful", id };
}

/**
 * Customer-safe projection of the Printify/Printful catalogue.
 * Only products that could actually be sold are listed: verified live
 * supplier data, a set EUR price, a real photo and at least one variant
 * whose availability is confirmed. Supplier costs never reach this shape.
 */
export function toPublicShopProducts(products: readonly ShopPreviewProduct[]): PublicShopProduct[] {
  const result: PublicShopProduct[] = [];
  for (const product of products) {
    // A photo-enabled item has no reviewed production artwork/fulfillment yet.
    if (product.photoPersonalization || !product.live || !product.title.trim()) continue;
    if (product.priceCents === null || product.priceCents < 1) continue;
    // A supplier price in another/unverified currency is never relabelled EUR.
    if (product.priceCurrency !== undefined && product.priceCurrency !== "EUR") continue;
    const gallery = (product.gallery ?? [])
      .map((item) => item.url)
      .filter((url, index, all) => url && all.indexOf(url) === index);
    const image = product.image ?? gallery[0] ?? null;
    if (!image) continue;
    const priced = product.variants.some((v) => v.retailCents !== undefined);
    const prices = new Map<string, number>();
    const ambiguous = new Set<string>();
    for (const v of product.variants) {
      const label = v.label.trim();
      const cents = priced ? v.retailCents : product.priceCents;
      if (!label || v.available !== true || !cents || !Number.isSafeInteger(cents) || cents < 1)
        continue;
      if (prices.has(label) && prices.get(label) !== cents) ambiguous.add(label);
      prices.set(label, cents);
    }
    for (const label of ambiguous) prices.delete(label);
    const variants = [...prices.keys()];
    if (!variants.length) continue;
    const priceCents = Math.min(...prices.values());
    const variable = [...prices.values()].some((value) => value !== priceCents);
    result.push({
      slug: publicShopSlug(product),
      title: product.title.trim(),
      category: product.category,
      description: product.description.trim(),
      priceCents,
      ...(variable
        ? { variantPrices: Array.from(prices, ([label, priceCents]) => ({ label, priceCents })) }
        : {}),
      image,
      gallery: gallery.length ? gallery : [image],
      variants,
      ...(product.breedNames?.length ? { breedNames: [...new Set(product.breedNames)] } : {}),
      ...(product.sizeGuide ? { sizeGuide: product.sizeGuide } : {}),
    });
  }
  return result.sort(
    (a, b) => a.category.localeCompare(b.category, "sk") || a.title.localeCompare(b.title, "sk"),
  );
}

export function findPublicShopProduct(
  products: readonly ShopPreviewProduct[],
  slug: string,
): PublicShopProduct | null {
  if (!parsePublicShopSlug(slug)) return null;
  return toPublicShopProducts(products).find((product) => product.slug === slug) ?? null;
}

export function publicVariantPrice(product: PublicShopProduct, variant: string) {
  return (
    product.variantPrices?.find((row) => row.label === variant)?.priceCents ?? product.priceCents
  );
}
