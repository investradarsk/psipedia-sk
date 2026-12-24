import type { PublicShopProduct } from "./shop-public-catalog";

/**
 * Client-side catalogue browsing for the public shop: text search,
 * category filter and sorting. Pure functions over the customer-safe
 * projection — no supplier costs ever reach this layer.
 */
export type PublicShopSort = "odporucane" | "cena-vzostupne" | "cena-zostupne" | "nazov";

export const PUBLIC_SHOP_SORTS: readonly { value: PublicShopSort; label: string }[] = [
  { value: "odporucane", label: "Odporúčané" },
  { value: "cena-vzostupne", label: "Cena: od najnižšej" },
  { value: "cena-zostupne", label: "Cena: od najvyššej" },
  { value: "nazov", label: "Názov A–Z" },
];

export function isPublicShopSort(value: unknown): value is PublicShopSort {
  return PUBLIC_SHOP_SORTS.some((sort) => sort.value === value);
}

/** Lowercase, strip Slovak diacritics and collapse whitespace. */
export function normalizeShopSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function publicShopCategories(products: readonly PublicShopProduct[]): string[] {
  return [...new Set(products.map((product) => product.category))].sort((a, b) =>
    a.localeCompare(b, "sk"),
  );
}

export type PublicShopFilter = {
  query?: string;
  category?: string;
  sort?: PublicShopSort;
};

export function filterPublicShopProducts(
  products: readonly PublicShopProduct[],
  filter: PublicShopFilter = {},
): PublicShopProduct[] {
  const terms = normalizeShopSearchText(filter.query ?? "")
    .split(" ")
    .filter(Boolean);
  const category = (filter.category ?? "").trim();
  const result = products.filter((product) => {
    if (category && product.category !== category) return false;
    if (!terms.length) return true;
    const haystack = normalizeShopSearchText(
      `${product.title} ${product.category} ${product.description} ${product.variants.join(" ")}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
  const byTitle = (a: PublicShopProduct, b: PublicShopProduct) =>
    a.title.localeCompare(b.title, "sk");
  switch (filter.sort) {
    case "cena-vzostupne":
      return result.sort((a, b) => a.priceCents - b.priceCents || byTitle(a, b));
    case "cena-zostupne":
      return result.sort((a, b) => b.priceCents - a.priceCents || byTitle(a, b));
    case "nazov":
      return result.sort(byTitle);
    default:
      // "Odporúčané" keeps the catalogue order (category, then title).
      return result;
  }
}

export function publicShopResultLabel(count: number): string {
  if (count === 1) return "1 produkt";
  if (count >= 2 && count <= 4) return `${count} produkty`;
  return `${count} produktov`;
}
