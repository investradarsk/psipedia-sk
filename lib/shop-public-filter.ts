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

export type ShopSearchSegment = { text: string; matched: boolean };

/**
 * Split a product title/category into plain and matched segments for the
 * current query, so the catalogue can highlight why a product matched.
 * Matching ignores Slovak diacritics and case, exactly like the filter;
 * the returned segments always reassemble into the original text.
 */
export function highlightShopSearchText(text: string, query: string): ShopSearchSegment[] {
  const terms = normalizeShopSearchText(query).split(" ").filter(Boolean);
  if (!terms.length || !text) return [{ text, matched: false }];
  // Normalized copy plus a map from each normalized character back to the
  // original character index (diacritics collapse to one base letter).
  let normalized = "";
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const base = text[index]
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    for (const char of base) {
      normalized += char;
      origin.push(index);
    }
  }
  const matched = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const found = normalized.indexOf(term, from);
      if (found === -1) break;
      for (let offset = 0; offset < term.length; offset += 1) {
        matched[origin[found + offset]] = true;
      }
      from = found + term.length;
    }
  }
  if (!matched.some(Boolean)) return [{ text, matched: false }];
  const segments: ShopSearchSegment[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const last = segments[segments.length - 1];
    if (last && last.matched === matched[index]) {
      last.text += text[index];
    } else {
      segments.push({ text: text[index], matched: matched[index] });
    }
  }
  return segments;
}

export type ShopSearchSuggestion = {
  label: string;
  kind: "kategoria" | "produkt";
  slug?: string;
};

/**
 * Real catalogue entries worth trying when a search finds nothing:
 * categories and product titles that share a word beginning with the
 * query. Only existing products/categories are suggested, never invented.
 */
export function publicShopSearchSuggestions(
  products: readonly PublicShopProduct[],
  query: string,
  limit = 4,
): ShopSearchSuggestion[] {
  const terms = normalizeShopSearchText(query)
    .split(" ")
    .filter((term) => term.length >= 3);
  if (!terms.length || !products.length) return [];
  const sharesBeginning = (value: string) =>
    normalizeShopSearchText(value)
      .split(" ")
      .some((word) =>
        terms.some(
          (term) => word.startsWith(term.slice(0, 3)) || term.startsWith(word.slice(0, 3)),
        ),
      );
  const suggestions: ShopSearchSuggestion[] = [];
  for (const category of publicShopCategories(products)) {
    if (sharesBeginning(category)) {
      suggestions.push({ label: category, kind: "kategoria" });
    }
  }
  for (const product of products) {
    if (suggestions.length >= limit) break;
    if (sharesBeginning(product.title)) {
      suggestions.push({ label: product.title, kind: "produkt", slug: product.slug });
    }
  }
  return suggestions.slice(0, limit);
}

export function publicShopResultLabel(count: number): string {
  if (count === 1) return "1 produkt";
  if (count >= 2 && count <= 4) return `${count} produkty`;
  return `${count} produktov`;
}
