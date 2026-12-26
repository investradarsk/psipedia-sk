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
      offers: {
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
        { "@type": "ListItem", position: 2, name: product.category },
        { "@type": "ListItem", position: 3, name: product.title, item: url },
      ],
    },
  ];
}
