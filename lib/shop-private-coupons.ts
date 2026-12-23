/**
 * Demo coupons for the private Admin shop preview only.
 * These codes are not real promotions, are never sent anywhere and must be
 * replaced by owner-approved rules before any public launch.
 */
export type DemoCoupon = {
  code: string;
  label: string;
  kind: "percent" | "fixed";
  /** Percent (1-100) for kind "percent", EUR cents for kind "fixed". */
  value: number;
  minSubtotalCents: number;
  maxDiscountCents: number;
};

export const DEMO_COUPONS: readonly DemoCoupon[] = [
  {
    code: "PSIPEDIA10",
    label: "DEMO: 10 % z produktov (najviac 20 €)",
    kind: "percent",
    value: 10,
    minSubtotalCents: 0,
    maxDiscountCents: 2000,
  },
  {
    code: "VITAJ5",
    label: "DEMO: −5 € pri produktoch od 30 €",
    kind: "fixed",
    value: 500,
    minSubtotalCents: 3000,
    maxDiscountCents: 500,
  },
];

export function normalizeCouponCode(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

export function findDemoCoupon(code: unknown): DemoCoupon | null {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return null;
  return DEMO_COUPONS.find((coupon) => coupon.code === normalized) ?? null;
}

export type CouponEvaluation =
  | { ok: true; coupon: DemoCoupon; discountCents: number }
  | { ok: false; message: string };

const validSubtotal = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Discount applies to products only, never to shipping, and never below zero. */
export function evaluateDemoCoupon(code: unknown, subtotalCents: number): CouponEvaluation {
  const coupon = findDemoCoupon(code);
  if (!coupon) return { ok: false, message: "Tento testovací kupón nepoznáme." };
  if (!validSubtotal(subtotalCents) || subtotalCents === 0)
    return { ok: false, message: "Kupón možno použiť až s produktom v košíku." };
  if (subtotalCents < coupon.minSubtotalCents)
    return {
      ok: false,
      message: `Kupón ${coupon.code} platí až pri produktoch od ${(coupon.minSubtotalCents / 100).toFixed(2).replace(".", ",")} €.`,
    };
  const raw =
    coupon.kind === "percent" ? Math.floor((subtotalCents * coupon.value) / 100) : coupon.value;
  const discountCents = Math.min(raw, coupon.maxDiscountCents, subtotalCents);
  if (discountCents < 1) return { ok: false, message: "Kupón pri tejto sume nevytvára zľavu." };
  return { ok: true, coupon, discountCents };
}
