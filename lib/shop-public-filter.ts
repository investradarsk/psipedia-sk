import { catalogBreeds, searchableBreed } from "./shop-breeds.ts";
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

export type PublicShopPriceRange = "do-20" | "20-az-30" | "nad-30";

export const PUBLIC_SHOP_PRICE_RANGES: readonly {
  value: PublicShopPriceRange;
  label: string;
  minCents: number;
  maxCents: number | null;
}[] = [
  { value: "do-20", label: "Do 20 €", minCents: 0, maxCents: 2000 },
  { value: "20-az-30", label: "20 – 30 €", minCents: 2001, maxCents: 3000 },
  { value: "nad-30", label: "Nad 30 €", minCents: 3001, maxCents: null },
];

export function isPublicShopPriceRange(value: unknown): value is PublicShopPriceRange {
  return PUBLIC_SHOP_PRICE_RANGES.some((range) => range.value === value);
}

/**
 * Price a shopper actually pays for the chosen size. `priceCents` is the
 * cheapest variant, so with a size selected (pricier 2XL–5XL variants) the
 * price filter, price sorting and the card price must use that size's
 * variant price instead of the catalogue minimum. `isFrom` is true when
 * several prices remain possible (e.g. colours of the same size differ).
 */
export function publicShopProductPrice(
  product: PublicShopProduct,
  size = "",
): { priceCents: number; isFrom: boolean } {
  const priced = product.variantPrices ?? [];
  const candidates = size
    ? priced.filter((row) => variantLabelSizes(row.label).includes(size))
    : priced;
  if (!candidates.length) return { priceCents: product.priceCents, isFrom: priced.length > 0 };
  const prices = candidates.map((row) => row.priceCents);
  return { priceCents: Math.min(...prices), isFrom: new Set(prices).size > 1 };
}

/** Price bands that actually occur in this catalogue, with product counts. */
export function publicShopPriceRanges(products: readonly PublicShopProduct[], size = "") {
  return PUBLIC_SHOP_PRICE_RANGES.map((range) => ({
    ...range,
    count: products.filter((product) => {
      const { priceCents } = publicShopProductPrice(product, size);
      return (
        priceCents >= range.minCents && (range.maxCents === null || priceCents <= range.maxCents)
      );
    }).length,
  })).filter((range) => range.count > 0);
}

export const PUBLIC_SHOP_SIZES: readonly string[] = [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
  "3XL",
  "4XL",
  "5XL",
];

/**
 * Clothing sizes a product is actually available in, read from its variant
 * labels ("XL", "White / XL", "Biela – 2XL"). Non-size variants such as
 * "330 ml" or "Jedna veľkosť" never produce a size.
 */
function variantLabelSizes(label: string): string[] {
  const tokens = label.toUpperCase().split(/[^A-Z0-9]+/);
  return PUBLIC_SHOP_SIZES.filter((size) => tokens.includes(size));
}

export function publicShopProductSizes(product: PublicShopProduct): string[] {
  const found = new Set<string>();
  for (const variant of product.variants) {
    for (const size of variantLabelSizes(variant)) found.add(size);
  }
  return PUBLIC_SHOP_SIZES.filter((size) => found.has(size));
}

/** Sizes that actually occur in this catalogue, with product counts. */
export function publicShopSizes(products: readonly PublicShopProduct[]) {
  return PUBLIC_SHOP_SIZES.map((size) => ({
    size,
    count: products.filter((product) => publicShopProductSizes(product).includes(size)).length,
  })).filter((entry) => entry.count > 0);
}

/**
 * Contextual count per size: how many products match the other choices
 * *in that size*, so a price band is judged by that size's variant price,
 * not by the cheapest variant of the product.
 */
export function publicShopSizeCounts(
  products: readonly PublicShopProduct[],
  filter: Omit<PublicShopFilter, "size" | "sort"> = {},
) {
  return publicShopSizes(products).map(({ size }) => ({
    size,
    count: filterPublicShopProducts(products, { ...filter, size }).length,
  }));
}

export type PublicShopFilter = {
  query?: string;
  category?: string;
  breed?: string;
  sort?: PublicShopSort;
  priceRange?: PublicShopPriceRange | "";
  size?: string;
};

export function filterPublicShopProducts(
  products: readonly PublicShopProduct[],
  filter: PublicShopFilter = {},
): PublicShopProduct[] {
  const terms = normalizeShopSearchText(filter.query ?? "")
    .split(" ")
    .filter(Boolean);
  const category = (filter.category ?? "").trim();
  const priceRange = PUBLIC_SHOP_PRICE_RANGES.find((range) => range.value === filter.priceRange);
  const result = products.filter((product) => {
    if (filter.breed && !product.breedNames?.includes(filter.breed)) return false;
    if (category && product.category !== category) return false;
    if (filter.size && !publicShopProductSizes(product).includes(filter.size)) return false;
    if (priceRange) {
      const { priceCents } = publicShopProductPrice(product, filter.size ?? "");
      if (
        priceCents < priceRange.minCents ||
        (priceRange.maxCents !== null && priceCents > priceRange.maxCents)
      )
        return false;
    }
    if (!terms.length) return true;
    const haystack = normalizeShopSearchText(
      `${product.title} ${product.category} ${product.description} ${product.variants.join(" ")} ${(product.breedNames ?? []).map(searchableBreed).join(" ")}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
  const byTitle = (a: PublicShopProduct, b: PublicShopProduct) =>
    a.title.localeCompare(b.title, "sk");
  const effectivePrice = (product: PublicShopProduct) =>
    publicShopProductPrice(product, filter.size ?? "").priceCents;
  switch (filter.sort) {
    case "cena-vzostupne":
      return result.sort((a, b) => effectivePrice(a) - effectivePrice(b) || byTitle(a, b));
    case "cena-zostupne":
      return result.sort((a, b) => effectivePrice(b) - effectivePrice(a) || byTitle(a, b));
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

/** Products shown per catalogue page; the rest loads on demand. */
export const PUBLIC_SHOP_PAGE_SIZE = 24;

export type PublicShopPage = {
  items: PublicShopProduct[];
  shown: number;
  total: number;
  remaining: number;
  hasMore: boolean;
};

/**
 * First `shownCount` products of an already filtered list, so a large
 * catalogue (100+ Printify/Printful products) does not render every card
 * and image at once. Counts are clamped to the list length.
 */
export function pagePublicShopProducts(
  products: readonly PublicShopProduct[],
  shownCount: number,
): PublicShopPage {
  const total = products.length;
  const shown = Math.max(0, Math.min(total, Math.floor(shownCount) || 0));
  return {
    items: products.slice(0, shown),
    shown,
    total,
    remaining: total - shown,
    hasMore: shown < total,
  };
}

export type CatalogView = Required<PublicShopFilter> & { shownCount: number };
export const defaultCatalogView: CatalogView = {
  query: "",
  category: "",
  breed: "",
  priceRange: "",
  size: "",
  sort: "odporucane",
  shownCount: PUBLIC_SHOP_PAGE_SIZE,
};

export function readCatalogView(
  search: string,
  products: readonly PublicShopProduct[],
): CatalogView {
  const params = new URLSearchParams(search);
  const category = params.get("kategoria") ?? "";
  const breed = params.get("plemeno") ?? "";
  const size = params.get("velkost") ?? "";
  const range = params.get("cena");
  const sort = params.get("zoradit");
  const pages = Number(params.get("strany"));
  const priceRanges = publicShopPriceRanges(products);
  const sizes = publicShopSizes(products);
  return {
    query: (params.get("q") ?? "").slice(0, 100),
    category: products.some((p) => p.category === category) ? category : "",
    breed: breed && catalogBreeds(products).includes(breed) ? breed : "",
    size: sizes.length > 1 && sizes.some((v) => v.size === size) ? size : "",
    priceRange:
      isPublicShopPriceRange(range) &&
      priceRanges.length > 1 &&
      priceRanges.some((r) => r.value === range)
        ? range
        : "",
    sort: isPublicShopSort(sort) ? sort : "odporucane",
    shownCount:
      PUBLIC_SHOP_PAGE_SIZE *
      (Number.isSafeInteger(pages) &&
      pages > 1 &&
      pages <= Math.ceil(products.length / PUBLIC_SHOP_PAGE_SIZE)
        ? pages
        : 1),
  };
}

export function writeCatalogView(search: string, view: CatalogView) {
  const params = new URLSearchParams(search);
  const values = {
    q: view.query,
    kategoria: view.category,
    plemeno: view.breed,
    velkost: view.size,
    cena: view.priceRange,
    zoradit: view.sort === defaultCatalogView.sort ? "" : view.sort,
    strany:
      view.shownCount > PUBLIC_SHOP_PAGE_SIZE
        ? String(Math.ceil(view.shownCount / PUBLIC_SHOP_PAGE_SIZE))
        : "",
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  return params.toString();
}

/**
 * Keyboard shortcut that jumps to catalogue search: a bare "/" outside any
 * editable field. Modified keys, IME composition and already-handled events
 * are left alone so typing and browser shortcuts keep working as usual.
 */
export function isPublicShopSearchShortcut(
  event: {
    key: string;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    defaultPrevented?: boolean;
    isComposing?: boolean;
  },
  targetIsEditable: boolean,
): boolean {
  return (
    event.key === "/" &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.defaultPrevented &&
    !event.isComposing &&
    !targetIsEditable
  );
}
