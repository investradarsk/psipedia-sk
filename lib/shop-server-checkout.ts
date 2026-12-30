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
/** DIČ: SK has exactly 10 digits, CZ 8–10; the company may be registered in
 * the other country than the delivery address, so accept the union. */
export const isValidDic = (v: string) => /^\d{8,10}$/.test(v);
/** IČ DPH: SK is SK + 10 digits, CZ is CZ + 8–10 digits. */
export const isValidIcDph = (v: string) =>
  /^(SK\d{10}|CZ\d{8,10})$/.test(v.replace(/\s/g, "").toUpperCase());

const BUYER_FIELDS = [
  "contactName",
  "email",
  "phone",
  "street",
  "city",
  "postalCode",
  "country",
  "note",
  "companyName",
  "ico",
  "dic",
  "icDph",
] as const;

/**
 * Server boundary: buyer data will arrive as untrusted JSON, so validate the
 * runtime shape too. Non-string fields are errors, never a TypeError, and a
 * missing country is not silently treated as Slovakia (that would price the
 * wrong shipping). Control characters are rejected outside the note, where
 * only line breaks are allowed, so snapshots stay safe for e-mail/invoices.
 */
export function validateBuyerSnapshot(input: unknown): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return ["Neplatné údaje kupujúceho."];
  const raw = input as Record<string, unknown>;
  const errors: string[] = [];
  const field = (name: (typeof BUYER_FIELDS)[number]): string => {
    const value = raw[name];
    if (value === undefined) return "";
    if (typeof value !== "string") {
      errors.push("Neplatné údaje kupujúceho.");
      return "";
    }
    // The note may span lines; CRLF from Windows clients is fine and is
    // normalised to LF in the snapshot, a lone CR is not.
    const controlChars =
      name === "note"
        ? /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]|\r(?!\n)/
        : /[\u0000-\u001f\u007f]/;
    // Bidi/format controls can visually reorder names and addresses in
    // e-mails and invoices, so they never belong in buyer data.
    const formatChars = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
    if (controlChars.test(value) || formatChars.test(value))
      errors.push("Údaje nesmú obsahovať riadiace znaky.");
    // Raw length caps: separator-only padding must not pass validation
    // just because the normalised snapshot would be short.
    const maxRawLength = { phone: 25, ico: 20, dic: 20, icDph: 20 } as const;
    if (name in maxRawLength && value.length > maxRawLength[name as keyof typeof maxRawLength])
      errors.push("Neplatné údaje kupujúceho.");
    return value;
  };
  const values = Object.fromEntries(BUYER_FIELDS.map((name) => [name, field(name)])) as Record<
    (typeof BUYER_FIELDS)[number],
    string
  >;
  const base = validatePublicCheckout({
    contactName: values.contactName,
    email: values.email,
    phone: values.phone,
    street: values.street,
    city: values.city,
    postalCode: values.postalCode,
    country: values.country as ShopShippingCountry,
    note: values.note,
  });
  errors.push(...Object.values(base).filter(Boolean));
  const ico = values.ico.trim(),
    dic = values.dic.trim(),
    icDph = values.icDph.trim();
  if (ico && !isValidIco(ico)) errors.push("IČO nie je platné.");
  if (dic && !isValidDic(dic)) errors.push("DIČ má mať 8 až 10 číslic.");
  if (icDph && !isValidIcDph(icDph)) errors.push("IČ DPH nie je platné.");
  const companyName = values.companyName.trim();
  if (companyName && (companyName.length < 2 || companyName.length > 160))
    errors.push("Názov firmy má mať 2 až 160 znakov.");
  if ((ico || dic || icDph) && !companyName)
    errors.push("Pri B2B údajoch zadajte názov firmy.");
  return [...new Set(errors)];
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
  // Items arrive as untrusted JSON at the route boundary; a malformed row
  // is a validation error here too, never a TypeError for future callers.
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length || items.length > PUBLIC_CART_MAX_ITEMS)
    errors.push("Košík je prázdny alebo príliš veľký.");
  const bySlug = new Map(input.catalogue.map((p) => [p.slug, p]));
  const lines: ServerCheckoutLine[] = [];
  const lineByKey = new Map<string, ServerCheckoutLine>();
  for (const item of items) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.slug !== "string" ||
      typeof item.variant !== "string"
    ) {
      errors.push("Neplatná položka košíka.");
      continue;
    }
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
    if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents < 1) {
      // A corrupt catalogue price must never quote the product for free.
      errors.push(`Produkt ${product.title} momentálne nemá platnú cenu.`);
      continue;
    }
    // Personalisation stays in the browser, so the same variant with
    // different printed names arrives as several rows; the quote merges
    // them into one line. Total bounds are unchanged (rows × 99).
    const key = `${product.slug}\n${item.variant}`;
    const existing = lineByKey.get(key);
    if (existing) {
      existing.quantity += item.quantity;
      existing.lineTotalCents = existing.unitPriceCents * existing.quantity;
    } else {
      const line: ServerCheckoutLine = {
        slug: product.slug,
        title: product.title,
        variant: item.variant,
        quantity: item.quantity,
        unitPriceCents,
        lineTotalCents: unitPriceCents * item.quantity,
      };
      lineByKey.set(key, line);
      lines.push(line);
    }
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
  if (input.termsAccepted !== true)
    errors.push("Pred objednaním je potrebné súhlasiť s podmienkami.");
  if (typeof input.marketingConsent !== "boolean")
    errors.push("Neplatný súhlas s marketingom.");
  if (
    typeof input.idempotencyKey !== "string" ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(input.idempotencyKey)
  )
    errors.push("Neplatný idempotency kľúč.");
  if (input.now !== undefined && !(input.now instanceof Date && Number.isFinite(input.now.getTime())))
    errors.push("Neplatný čas objednávky.");
  if (errors.length) return { ok: false, errors };
  const priced = priceServerCheckout({
    catalogue: input.catalogue,
    items: input.items,
    couponCode: input.couponCode,
    shippingSettings: input.shippingSettings,
    country: input.buyer.country as ShopShippingCountry,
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
      // Canonical snapshot forms: phone without separators, PSČ as "123 45".
      phone: b.phone!.replace(/[\s()-]/g, ""),
      street: b.street!.trim(),
      city: b.city!.trim(),
      postalCode: b.postalCode!.replace(/\s/g, "").replace(/^(\d{3})(\d{2})$/, "$1 $2"),
      country: b.country as ShopShippingCountry,
      note: (b.note ?? "").replace(/\r\n/g, "\n").trim(),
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
