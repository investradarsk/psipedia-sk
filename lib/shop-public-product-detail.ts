import type { PublicShopProduct } from "./shop-public-catalog";

/**
 * Helpers for the gated public product detail (`/obchod/[slug]`).
 * They only ever see the customer-safe projection, so supplier costs and
 * margins cannot leak into metadata or related-product cards.
 */

export type PublicShopBreadcrumb = {
  label: string;
  href?: string;
  current?: boolean;
};

export function publicShopProductBreadcrumbs(
  product: Pick<PublicShopProduct, "title" | "category">,
  categoryId?: string,
): PublicShopBreadcrumb[] {
  const items: PublicShopBreadcrumb[] = [{ label: "Obchod", href: "/obchod" }];
  const category = product.category.trim();
  if (category) {
    items.push(
      categoryId
        ? { label: category, href: `/obchod/kategoria/${categoryId}` }
        : { label: category },
    );
  }
  items.push({ label: product.title.trim(), current: true });
  return items;
}

/**
 * Related products for the detail page. The same design is sold on several
 * product types (T-shirt, hoodie, mug) and rotated across breeds, so a
 * shared breed is the strongest signal: same-breed products come first
 * (more shared breeds earlier), then the same category, then the rest of
 * the catalogue, alphabetical within each group. The product itself and
 * duplicate slugs never appear.
 */
export function relatedPublicShopProducts(
  products: readonly PublicShopProduct[],
  current: Pick<PublicShopProduct, "slug" | "category" | "breedNames">,
  limit = 4,
): PublicShopProduct[] {
  if (limit < 1) return [];
  const seen = new Set<string>([current.slug]);
  const candidates: PublicShopProduct[] = [];
  for (const product of products) {
    if (seen.has(product.slug)) continue;
    seen.add(product.slug);
    candidates.push(product);
  }
  const currentBreeds = new Set(current.breedNames ?? []);
  const sharedBreeds = (product: PublicShopProduct) =>
    (product.breedNames ?? []).filter((breed) => currentBreeds.has(breed)).length;
  return candidates
    .sort(
      (a, b) =>
        sharedBreeds(b) - sharedBreeds(a) ||
        Number(b.category === current.category) - Number(a.category === current.category) ||
        a.title.localeCompare(b.title, "sk") ||
        a.slug.localeCompare(b.slug),
    )
    .slice(0, limit);
}

/** Catalogue link pre-filtered to one breed (the `plemeno` view parameter). */
export function publicShopBreedCatalogHref(breed: string): string {
  return `/obchod?plemeno=${encodeURIComponent(breed.trim())}`;
}

function truncateDescription(text: string, maxLength = 160): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) return collapsed;
  const cut = collapsed.slice(0, maxLength - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export type PublicShopProductMetadata = {
  title: string;
  description: string;
  robots: { index: false; follow: false };
  // Canonical/OG prepared for launch: filtered catalogue views and shared
  // links must point at one stable URL per product/category.
  alternates: { canonical: string };
  openGraph: {
    title: string;
    description: string;
    url: string;
    type: "website";
    images: string[];
  };
};

/**
 * Per-product metadata, prepared for launch but still noindex while the
 * sale is not running. No price, availability or offer claims are made:
 * structured product data belongs to the launch stage, when the seller,
 * prices and delivery terms are real.
 */
export function publicShopProductMetadata(
  product: PublicShopProduct | null | undefined,
): PublicShopProductMetadata {
  if (!product) {
    const title = "Produkt | Obchod Psipedia.sk";
    const description =
      "Obchod Psipedia.sk: produkty pre psíčkarov vyrábané na objednávku. Predaj zatiaľ nie je spustený.";
    return {
      title,
      description,
      robots: { index: false, follow: false },
      alternates: { canonical: "/obchod" },
      openGraph: { title, description, url: "/obchod", type: "website", images: [] },
    };
  }
  const title = `${product.title.trim()} | Obchod Psipedia.sk`;
  const canonical = `/obchod/${encodeURIComponent(product.slug)}`;
  const fallback = `${product.title.trim()} z obchodu Psipedia.sk${
    product.category.trim() ? ` (kategória ${product.category.trim()})` : ""
  }. Produkt sa vyrába na objednávku. Predaj zatiaľ nie je spustený.`;
  const description = truncateDescription(product.description.trim() || fallback);
  return {
    title,
    description,
    robots: { index: false, follow: false },
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "website",
      images: product.image ? [product.image] : [],
    },
  };
}

export type PublicShopCategory = { id: string; name: string; description: string };

/** Breadcrumb for a category page: Obchod › category (current). */
export function publicShopCategoryBreadcrumbs(
  category: Pick<PublicShopCategory, "name">,
): PublicShopBreadcrumb[] {
  return [
    { label: "Obchod", href: "/obchod" },
    { label: category.name.trim(), current: true },
  ];
}

/**
 * Per-category metadata for `/obchod/kategoria/[id]`, prepared for launch
 * but still noindex while the sale is not running.
 */
export function publicShopCategoryMetadata(
  category: PublicShopCategory | null | undefined,
  image?: string | null,
): PublicShopProductMetadata {
  if (!category) {
    const title = "Kategória | Obchod Psipedia.sk";
    const description =
      "Obchod Psipedia.sk: produkty pre psíčkarov vyrábané na objednávku. Predaj zatiaľ nie je spustený.";
    return {
      title,
      description,
      robots: { index: false, follow: false },
      alternates: { canonical: "/obchod" },
      openGraph: { title, description, url: "/obchod", type: "website", images: [] },
    };
  }
  const title = `${category.name.trim()} | Obchod Psipedia.sk`;
  const canonical = `/obchod/kategoria/${encodeURIComponent(category.id)}`;
  const fallback = `Kategória ${category.name.trim()} v obchode Psipedia.sk: produkty pre psíčkarov vyrábané na objednávku. Predaj zatiaľ nie je spustený.`;
  const description = truncateDescription(category.description.trim() || fallback);
  return {
    title,
    description,
    robots: { index: false, follow: false },
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "website",
      images: image ? [image] : [],
    },
  };
}
