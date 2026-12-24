import type { ShopShippingMethod } from "./private-shop-shipping.ts";
import { formatPreviewPrice } from "./shop-preview-catalog.ts";

/**
 * Clear price overview for the public cart and checkout behind the
 * PSIPEDIA_PUBLIC_SHOP gate. The total contains only the listed lines:
 * products, an optional coupon discount and the chosen shipping. No other
 * fees are added in the checkout, and no delivery date is promised.
 */
export const PUBLIC_PRICE_NO_HIDDEN_FEES =
  "Celková suma obsahuje len uvedené položky. Žiadne ďalšie poplatky sa v pokladni nepridávajú.";

export const PUBLIC_PRICE_NO_DELIVERY_PROMISE =
  "Termín doručenia zatiaľ nesľubujeme. Presné podmienky dopravy budú uvedené pri spustení predaja.";

export type PublicFreeShippingState =
  | { kind: "always-free"; freeFromCents: null; remainingCents: 0 }
  | { kind: "reached"; freeFromCents: number; remainingCents: 0 }
  | { kind: "remaining"; freeFromCents: number; remainingCents: number }
  | { kind: "none"; freeFromCents: null; remainingCents: null };

/**
 * Free-shipping threshold is always judged on the product value after the
 * coupon discount, matching quoteShipping in private-shop-shipping.
 */
export function publicFreeShippingState(
  method: Pick<ShopShippingMethod, "priceCents" | "freeFromCents">,
  discountedSubtotalCents: number,
): PublicFreeShippingState {
  if (method.priceCents === 0) {
    return { kind: "always-free", freeFromCents: null, remainingCents: 0 };
  }
  if (method.freeFromCents === null) {
    return { kind: "none", freeFromCents: null, remainingCents: null };
  }
  const remaining = method.freeFromCents - discountedSubtotalCents;
  if (remaining <= 0) {
    return { kind: "reached", freeFromCents: method.freeFromCents, remainingCents: 0 };
  }
  return { kind: "remaining", freeFromCents: method.freeFromCents, remainingCents: remaining };
}

/** Slovak explanation shown under a shipping option; empty when not applicable. */
export function publicFreeShippingText(
  method: Pick<ShopShippingMethod, "title" | "priceCents" | "freeFromCents">,
  discountedSubtotalCents: number,
): string {
  const state = publicFreeShippingState(method, discountedSubtotalCents);
  switch (state.kind) {
    case "always-free":
      return `Doprava „${method.title}“ je zadarmo.`;
    case "reached":
      return `Doprava „${method.title}“ je zadarmo, pretože hodnota produktov po zľave dosiahla ${formatPreviewPrice(state.freeFromCents)}.`;
    case "remaining":
      return `Doprava „${method.title}“ bude zadarmo pri hodnote produktov po zľave od ${formatPreviewPrice(state.freeFromCents)} — chýba vám ešte ${formatPreviewPrice(state.remainingCents)}.`;
    case "none":
      return "";
  }
}

/**
 * Lowest free-shipping threshold among the given methods, for the cart
 * overview where the delivery country is not chosen yet. Returns null when
 * no method offers free shipping from a threshold.
 */
export function lowestPublicFreeShippingThreshold(
  methods: Pick<ShopShippingMethod, "priceCents" | "freeFromCents">[],
): number | null {
  let lowest: number | null = null;
  for (const method of methods) {
    if (method.priceCents === 0 || method.freeFromCents === null) continue;
    if (lowest === null || method.freeFromCents < lowest) lowest = method.freeFromCents;
  }
  return lowest;
}

export type PublicPriceBreakdownLine = {
  key: "products" | "discount" | "after-discount" | "shipping" | "total";
  label: string;
  /** Null when the value is not known yet, e.g. shipping before choosing a method. */
  cents: number | null;
};

/**
 * Ordered price lines for cart and checkout. Shipping and total stay null
 * until a shipping method is chosen, so nothing looks final too early.
 */
export function publicPriceBreakdownLines(input: {
  subtotalCents: number;
  discountCents?: number;
  couponCode?: string | null;
  shippingCents: number | null;
}): PublicPriceBreakdownLine[] {
  const discountCents = input.discountCents ?? 0;
  const discounted = input.subtotalCents - discountCents;
  const lines: PublicPriceBreakdownLine[] = [
    { key: "products", label: "Produkty (medzisúčet)", cents: input.subtotalCents },
  ];
  if (discountCents > 0) {
    lines.push({
      key: "discount",
      label: input.couponCode ? `Zľava z kupónu ${input.couponCode}` : "Zľava",
      cents: -discountCents,
    });
    lines.push({
      key: "after-discount",
      label: "Medzisúčet po zľave",
      cents: discounted,
    });
  }
  lines.push({ key: "shipping", label: "Doprava", cents: input.shippingCents });
  lines.push({
    key: "total",
    label: "Spolu",
    cents: input.shippingCents === null ? null : discounted + input.shippingCents,
  });
  return lines;
}
