/**
 * Private margin maths for the admin shop preview.
 *
 * All amounts are minor units (cents) in one shared currency. The result is
 * an internal estimate only: it never changes a public or supplier price,
 * and unknown inputs stay unknown instead of becoming zero.
 */
import { normalizeAdminSearch } from "./admin-list-query.ts";

export const LOW_MARGIN_PERCENT = 15;

export type ShopMarginStatus = "unknown" | "negative" | "low" | "ok";

export type ShopMargin = {
  /** Sale price minus production cost and (when known) shipping. */
  marginCents: number | null;
  /** Margin as a percentage of the sale price, one decimal place. */
  marginPercent: number | null;
  /** True when shipping was included in the calculation. */
  includesShipping: boolean;
  status: ShopMarginStatus;
};

function validCents(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function computeShopMargin(input: {
  saleCents: number | null | undefined;
  productionCostCents: number | null | undefined;
  shippingCents?: number | null | undefined;
}): ShopMargin {
  const { saleCents, productionCostCents, shippingCents } = input;
  const includesShipping = validCents(shippingCents);
  if (!validCents(saleCents) || saleCents === 0 || !validCents(productionCostCents)) {
    return { marginCents: null, marginPercent: null, includesShipping, status: "unknown" };
  }
  const marginCents = saleCents - productionCostCents - (includesShipping ? shippingCents : 0);
  const marginPercent = Math.round((marginCents / saleCents) * 1000) / 10;
  const status: ShopMarginStatus =
    marginCents < 0 ? "negative" : marginPercent < LOW_MARGIN_PERCENT ? "low" : "ok";
  return { marginCents, marginPercent, includesShipping, status };
}

export type ShopMarginSummary = {
  total: number;
  negative: number;
  low: number;
  ok: number;
  unknown: number;
};

export function summarizeShopMargins(margins: readonly ShopMargin[]): ShopMarginSummary {
  const summary: ShopMarginSummary = {
    total: margins.length,
    negative: 0,
    low: 0,
    ok: 0,
    unknown: 0,
  };
  for (const margin of margins) summary[margin.status] += 1;
  return summary;
}

/** One variant row of the admin margins table. */
export type ShopMarginRow = {
  product: string;
  variant: string;
  margin: ShopMargin;
};

export type ShopMarginFilter = "all" | "problems" | ShopMarginStatus;
export type ShopMarginSort = "worst" | "best" | "product";

/** Rows rendered at once; the catalogue has hundreds of products. */
export const SHOP_MARGIN_PAGE_SIZE = 100;

/**
 * Filter margin rows by status and a diacritic-insensitive search over the
 * product and variant titles. "problems" keeps every variant that needs a
 * pricing decision: negative, low or unknown margin.
 */
export function filterShopMarginRows<T extends ShopMarginRow>(
  rows: readonly T[],
  filter: ShopMarginFilter,
  query: string,
): T[] {
  const needle = normalizeAdminSearch(query);
  return rows.filter((row) => {
    if (filter === "problems" && row.margin.status === "ok") return false;
    if (filter !== "all" && filter !== "problems" && row.margin.status !== filter) return false;
    if (!needle) return true;
    const haystack = normalizeAdminSearch(row.product + " " + row.variant, 500);
    return needle.split(" ").every((word) => haystack.includes(word));
  });
}

const STATUS_RANK: Record<ShopMarginStatus, number> = {
  negative: 0,
  low: 1,
  unknown: 2,
  ok: 3,
};

function byProduct<T extends ShopMarginRow>(a: T, b: T): number {
  return a.product.localeCompare(b.product, "sk") || a.variant.localeCompare(b.variant, "sk");
}

/**
 * Sort margin rows without mutating the input. "worst" surfaces the pricing
 * problems first (negative, then low, then unknown, then ok; lowest margin
 * percent first inside a status), "best" puts the highest known margin
 * first with unknown last, "product" is alphabetical.
 */
export function sortShopMarginRows<T extends ShopMarginRow>(
  rows: readonly T[],
  sort: ShopMarginSort,
): T[] {
  const sorted = [...rows];
  if (sort === "product") return sorted.sort(byProduct);
  if (sort === "best") {
    return sorted.sort((a, b) => {
      const aPercent = a.margin.marginPercent;
      const bPercent = b.margin.marginPercent;
      if (aPercent === null || bPercent === null) {
        if (aPercent === bPercent) return byProduct(a, b);
        return aPercent === null ? 1 : -1;
      }
      return bPercent - aPercent || byProduct(a, b);
    });
  }
  return sorted.sort((a, b) => {
    const rank = STATUS_RANK[a.margin.status] - STATUS_RANK[b.margin.status];
    if (rank !== 0) return rank;
    const aPercent = a.margin.marginPercent;
    const bPercent = b.margin.marginPercent;
    if (aPercent !== null && bPercent !== null && aPercent !== bPercent) {
      return aPercent - bPercent;
    }
    return byProduct(a, b);
  });
}
