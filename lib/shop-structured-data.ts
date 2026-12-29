import type { PublicShopProduct } from "./shop-public-catalog.ts";

/**
 * Structured data prepared for launch. Returns null while the gate is
 * closed so no Offer is ever published before real sale conditions exist.
 * AggregateRating is intentionally absent: there are no verified reviews.
 */
export function shopProductStructuredData(
  product: PublicShopProduct,
  gateOpen: boolean,
  origin = "https://psipedia.sk",
  categoryId?: string,
) {
  if (!gateOpen) return null;
  const url = `${origin}/obchod/${product.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.title,
      description: product.description,
      image: product.gallery,
      category: product.category,
      sku: product.slug,
      brand: { "@type": "Brand", name: "Psipedia.sk" },
      offers: product.variantPrices?.length
        ? {
            "@type": "AggregateOffer",
            url,
            priceCurrency: "EUR",
            lowPrice: (Math.min(...product.variantPrices.map((v) => v.priceCents)) / 100).toFixed(
              2,
            ),
            highPrice: (Math.max(...product.variantPrices.map((v) => v.priceCents)) / 100).toFixed(
              2,
            ),
            offerCount: product.variantPrices.length,
            availability: "https://schema.org/InStock",
          }
        : {
            "@type": "Offer",
            url,
            priceCurrency: "EUR",
            price: (product.priceCents / 100).toFixed(2),
            availability: "https://schema.org/InStock",
          },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Obchod", item: `${origin}/obchod` },
        ...(product.category.trim()
          ? [
              {
                "@type": "ListItem",
                position: 2,
                name: product.category,
                ...(categoryId
                  ? { item: `${origin}/obchod/kategoria/${encodeURIComponent(categoryId)}` }
                  : {}),
              },
            ]
          : []),
        {
          "@type": "ListItem",
          position: product.category.trim() ? 3 : 2,
          name: product.title,
          item: url,
        },
      ],
    },
  ];
}

/** ItemList for the catalogue page; null while the gate is closed. */
export function shopCatalogStructuredData(
  products: readonly PublicShopProduct[],
  gateOpen: boolean,
  origin = "https://psipedia.sk",
) {
  if (!gateOpen || products.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Obchod Psipedia.sk",
    url: `${origin}/obchod`,
    numberOfItems: products.length,
    itemListElement: products.slice(0, 50).map((product, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: product.title,
      url: `${origin}/obchod/${product.slug}`,
    })),
  };
}

/**
 * ItemList + BreadcrumbList for a category page; null while the gate is
 * closed. The breadcrumb is emitted even for an empty category (the page
 * itself exists), the ItemList then honestly reports zero items.
 */
export function shopCategoryStructuredData(
  category: { id: string; name: string },
  products: readonly PublicShopProduct[],
  gateOpen: boolean,
  origin = "https://psipedia.sk",
) {
  if (!gateOpen) return null;
  const url = `${origin}/obchod/kategoria/${encodeURIComponent(category.id)}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: category.name,
      url,
      numberOfItems: products.length,
      itemListElement: products.slice(0, 50).map((product, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: product.title,
        url: `${origin}/obchod/${product.slug}`,
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Obchod", item: `${origin}/obchod` },
        { "@type": "ListItem", position: 2, name: category.name, item: url },
      ],
    },
  ];
}
