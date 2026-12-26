import { PUBLIC_CART_MAX_ITEMS, PUBLIC_CART_MAX_QUANTITY } from "./shop-public-cart.ts";
import type { ShopShippingCountry, ShopShippingSettings } from "./private-shop-shipping.ts";
import { publicVariantPrice, type PublicShopProduct } from "./shop-public-catalog.ts";
import {
  publicCheckoutSummary,
  validatePublicCheckout,
  type PublicCheckoutValues,
} from "./shop-public-checkout.ts";

/**
 * Server-authoritative checkout pricing (pre-launch).
 * The client may send only slug + variant + quantity (+ coupon/shipping id);
 * any client-supplied price/total/currency fields are ignored by design:
 * prices always come from the server catalogue projection. Nothing here
 * creates an order or takes payment while the shop gate is closed.
 */
export type ServerCheckoutItemInput = { slug: string; variant: string; quantity: number };
export type ServerCheckoutLine = {
  slug: string;
  title: string;
  variant: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
};
export type BuyerSnapshot = PublicCheckoutValues & {
  companyName: string;
  ico: string;
  dic: string;
  icDph: string;
};
export type ConsentRecord = {
  termsVersion: string;
  privacyVersion: string;
  termsAcceptedAt: string;
  marketingConsent: boolean;
  marketingConsentAt: string | null;
};
export type ServerCheckoutQuote = {
  currency: "EUR";
  lines: ServerCheckoutLine[];
  subtotalCents: number;
  discountCents: number;
  couponCode: string | null;
  shippingCents: number;
  shippingFree: boolean;
  /** Prices are VAT-inclusive retail prices; VAT is extracted, not added. */
  vatRatePercent: number;
  vatCents: number;
  netCents: number;
  totalCents: number;
};
export type ServerCheckoutResult =
  | {
      ok: true;
      quote: ServerCheckoutQuote;
      buyer: BuyerSnapshot;
      consent: ConsentRecord;
      idempotencyKey: string;
    }
  | { ok: false; errors: string[] };

/** HALF_UP division for non-negative integers, no float money math. */
export function divideHalfUp(numerator: number, denominator: number): number {
  const q = Math.floor(numerator / denominator);
  return (numerator - q * denominator) * 2 >= denominator ? q + 1 : q;
}

/** Slovak IČO: 8 digits with mod-11 check digit. */
export function isValidIco(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const sum = [...value.slice(0, 7)].reduce((acc, d, i) => acc + Number(d) * (8 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(value[7]);
}
export const isValidDic = (v: string) => /^\d{10}$/.test(v);
export const isValidIcDph = (v: string) =>
  /^(SK|CZ)\d{8,10}$/.test(v.replace(/\s/g, "").toUpperCase());

export function validateBuyerSnapshot(input: Partial<BuyerSnapshot>): string[] {
  const errors: string[] = [];
  const base = validatePublicCheckout({
    contactName: input.contactName ?? "",
    email: input.email ?? "",
    phone: input.phone ?? "",
    street: input.street ?? "",
    city: input.city ?? "",
    postalCode: input.postalCode ?? "",
    country: (input.country ?? "SK") as ShopShippingCountry,
    note: input.note ?? "",
  });
  errors.push(...Object.values(base).filter(Boolean));
  const ico = (input.ico ?? "").trim(),
    dic = (input.dic ?? "").trim(),
    icDph = (input.icDph ?? "").trim();
  if (ico && !isValidIco(ico)) errors.push("IČO nie je platné.");
  if (dic && !isValidDic(dic)) errors.push("DIČ má mať 10 číslic.");
  if (icDph && !isValidIcDph(icDph)) errors.push("IČ DPH nie je platné.");
  if ((ico || dic || icDph) && !(input.companyName ?? "").trim())
    errors.push("Pri B2B údajoch zadajte názov firmy.");
  return errors;
}

export function priceServerCheckout(input: {
  catalogue: readonly PublicShopProduct[];
  items: readonly ServerCheckoutItemInput[];
  couponCode?: string;
  shippingSettings: ShopShippingSettings;
  country: ShopShippingCountry;
  shippingMethodId: string;
  vatRatePercent?: number;
}): { ok: true; quote: ServerCheckoutQuote } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!input.items.length || input.items.length > PUBLIC_CART_MAX_ITEMS)
    errors.push("Košík je prázdny alebo príliš veľký.");
  const bySlug = new Map(input.catalogue.map((p) => [p.slug, p]));
  const lines: ServerCheckoutLine[] = [];
  for (const item of input.items) {
    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > PUBLIC_CART_MAX_QUANTITY
    ) {
      errors.push("Množstvo musí byť celé číslo od 1 do 99.");
      continue;
    }
    const product = bySlug.get(item.slug);
    if (!product) {
      errors.push(`Produkt ${item.slug} už nie je dostupný.`);
      continue;
    }
    if (!product.variants.includes(item.variant)) {
      errors.push(`Variant „${item.variant}“ produktu ${product.title} už nie je dostupný.`);
      continue;
    }
    const unitPriceCents = publicVariantPrice(product, item.variant);
    lines.push({
      slug: product.slug,
      title: product.title,
      variant: item.variant,
      quantity: item.quantity,
      unitPriceCents,
      lineTotalCents: unitPriceCents * item.quantity,
    });
  }
  if (errors.length) return { ok: false, errors };
  const subtotalCents = lines.reduce((a, l) => a + l.lineTotalCents, 0);
  const { discountCents, couponCode, couponMessage, shippingCents, shippingFree, totalCents } =
    publicCheckoutSummary({
      subtotalCents,
      couponCode: input.couponCode,
      shippingSettings: input.shippingSettings,
      country: input.country,
      shippingMethodId: input.shippingMethodId,
    });
  if (couponMessage) return { ok: false, errors: [couponMessage] };
  if (shippingCents === null || shippingFree === null || totalCents === null)
    return { ok: false, errors: ["Vybraný spôsob dopravy nie je dostupný."] };
  const vatRatePercent = input.vatRatePercent ?? 23;
  if (!Number.isSafeInteger(vatRatePercent) || vatRatePercent < 0 || vatRatePercent > 100)
    return { ok: false, errors: ["Neplatná sadzba DPH."] };
  const netCents = divideHalfUp(totalCents * 100, 100 + vatRatePercent);
  return {
    ok: true,
    quote: {
      currency: "EUR",
      lines,
      subtotalCents,
      discountCents,
      couponCode,
      shippingCents,
      shippingFree,
      vatRatePercent,
      vatCents: totalCents - netCents,
      netCents,
      totalCents,
    },
  };
}

export const SHOP_TERMS_VERSION = "navrh-2026-12-26";
export const SHOP_PRIVACY_VERSION = "navrh-2026-12-26";

/** Builds the immutable order snapshot; persistence happens only after launch. */
export function buildServerCheckout(input: {
  catalogue: readonly PublicShopProduct[];
  items: readonly ServerCheckoutItemInput[];
  couponCode?: string;
  shippingSettings: ShopShippingSettings;
  shippingMethodId: string;
  buyer: Partial<BuyerSnapshot>;
  termsAccepted: boolean;
  marketingConsent: boolean;
  idempotencyKey: string;
  now?: Date;
}): ServerCheckoutResult {
  const errors = validateBuyerSnapshot(input.buyer);
  if (!input.termsAccepted) errors.push("Pred objednaním je potrebné súhlasiť s podmienkami.");
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(input.idempotencyKey))
    errors.push("Neplatný idempotency kľúč.");
  if (errors.length) return { ok: false, errors };
  const priced = priceServerCheckout({
    catalogue: input.catalogue,
    items: input.items,
    couponCode: input.couponCode,
    shippingSettings: input.shippingSettings,
    country: (input.buyer.country ?? "SK") as ShopShippingCountry,
    shippingMethodId: input.shippingMethodId,
  });
  if (!priced.ok) return priced;
  const now = (input.now ?? new Date()).toISOString();
  const b = input.buyer;
  return {
    ok: true,
    quote: priced.quote,
    idempotencyKey: input.idempotencyKey,
    buyer: {
      contactName: b.contactName!.trim(),
      email: b.email!.trim().toLowerCase(),
      phone: b.phone!.trim(),
      street: b.street!.trim(),
      city: b.city!.trim(),
      postalCode: b.postalCode!.trim(),
      country: (b.country ?? "SK") as ShopShippingCountry,
      note: (b.note ?? "").trim(),
      companyName: (b.companyName ?? "").trim(),
      ico: (b.ico ?? "").trim(),
      dic: (b.dic ?? "").trim(),
      icDph: (b.icDph ?? "").trim().replace(/\s/g, "").toUpperCase(),
    },
    consent: {
      termsVersion: SHOP_TERMS_VERSION,
      privacyVersion: SHOP_PRIVACY_VERSION,
      termsAcceptedAt: now,
      marketingConsent: input.marketingConsent,
      marketingConsentAt: input.marketingConsent ? now : null,
    },
  };
}
