/**
 * Private margin maths for the admin shop preview.
 *
 * All amounts are minor units (cents) in one shared currency. The result is
 * an internal estimate only: it never changes a public or supplier price,
 * and unknown inputs stay unknown instead of becoming zero.
 */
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
