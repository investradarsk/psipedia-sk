import {
  getShippingMethods,
  quoteShipping,
  type ShopShippingCountry,
  type ShopShippingMethod,
  type ShopShippingSettings,
} from "./private-shop-shipping.ts";
import { evaluateDemoCoupon } from "./shop-private-coupons.ts";

/**
 * Public checkout preparation behind the PSIPEDIA_PUBLIC_SHOP gate.
 * The browser validates buyer details locally. Browser and server share
 * the quote calculation. Neither places orders or processes payments.
 */
export type PublicCheckoutValues = {
  contactName: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  postalCode: string;
  country: ShopShippingCountry;
  note: string;
};

export type PublicCheckoutErrors = Partial<Record<keyof PublicCheckoutValues, string>>;

const text = (value: string, message: string, maximum = 120) =>
  value.trim().length < 2
    ? message
    : value.trim().length > maximum
      ? `Najviac ${maximum} znakov.`
      : "";

export function validatePublicCheckout(values: PublicCheckoutValues): PublicCheckoutErrors {
  const errors: PublicCheckoutErrors = {};
  const set = (field: keyof PublicCheckoutValues, message: string) => {
    if (message) errors[field] = message;
  };
  set("contactName", text(values.contactName, "Zadajte meno a priezvisko."));
  set(
    "email",
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email.trim()) && values.email.trim().length <= 254
      ? ""
      : "Zadajte platný e-mail.",
  );
  const digits = values.phone.replace(/\D/g, "");
  set(
    "phone",
    /^\+?[\d ()-]+$/.test(values.phone.trim()) &&
      values.phone.trim().length <= 25 &&
      digits.length >= 7 &&
      digits.length <= 15
      ? ""
      : "Zadajte telefónne číslo (7 až 15 číslic).",
  );
  set("street", text(values.street, "Zadajte ulicu a číslo domu."));
  set("city", text(values.city, "Zadajte mesto alebo obec.", 80));
  set(
    "postalCode",
    /^\d{3} ?\d{2}$/.test(values.postalCode.trim()) ? "" : "PSČ má mať päť číslic (napr. 123 45).",
  );
  if (values.country !== "SK" && values.country !== "CZ") errors.country = "Vyberte krajinu.";
  if (values.note.trim().length > 500) errors.note = "Poznámka môže mať najviac 500 znakov.";
  return errors;
}

export type PublicCheckoutConsents = {
  /** Required: agreement with terms and privacy information. */
  termsAccepted: boolean;
  /** Optional marketing consent; never a condition of purchase. */
  marketingConsent: boolean;
};

export type PublicCheckoutConsentErrors = Partial<Record<keyof PublicCheckoutConsents, string>>;

/**
 * Terms must be accepted before an order can be placed; marketing consent
 * is separate, optional and unchecked by default.
 */
export function validatePublicCheckoutConsents(
  consents: PublicCheckoutConsents,
): PublicCheckoutConsentErrors {
  const errors: PublicCheckoutConsentErrors = {};
  if (!consents.termsAccepted) {
    errors.termsAccepted =
      "Pred objednaním je potrebné súhlasiť s obchodnými podmienkami a ochranou osobných údajov.";
  }
  return errors;
}

export type PublicCheckoutSummary = {
  subtotalCents: number;
  discountCents: number;
  /** Product value after the coupon; the free-shipping threshold uses this. */
  discountedSubtotalCents: number;
  couponCode: string | null;
  couponMessage: string;
  shippingMethods: ShopShippingMethod[];
  shippingCents: number | null;
  /** True when the chosen shipping is free; null before choosing a method. */
  shippingFree: boolean | null;
  totalCents: number | null;
  /** Sale is not launched; the form can never submit an order or payment. */
  paymentActive: false;
  canOrder: false;
};

export function publicCheckoutSummary(input: {
  subtotalCents: number;
  couponCode?: string;
  shippingSettings: ShopShippingSettings;
  country: ShopShippingCountry;
  shippingMethodId?: string;
}): PublicCheckoutSummary {
  const subtotalCents =
    Number.isSafeInteger(input.subtotalCents) && input.subtotalCents > 0 ? input.subtotalCents : 0;
  let discountCents = 0;
  let couponCode: string | null = null;
  let couponMessage = "";
  if (input.couponCode?.trim()) {
    const result = evaluateDemoCoupon(input.couponCode, subtotalCents);
    if (result.ok) {
      discountCents = result.discountCents;
      couponCode = result.coupon.code;
    } else {
      couponMessage = result.message;
    }
  }
  const discounted = subtotalCents - discountCents;
  const shippingMethods = getShippingMethods(input.shippingSettings, input.country);
  const quote = input.shippingMethodId
    ? quoteShipping(input.shippingSettings, input.country, input.shippingMethodId, discounted)
    : null;
  return {
    subtotalCents,
    discountCents,
    discountedSubtotalCents: discounted,
    couponCode,
    couponMessage,
    shippingMethods,
    shippingCents: quote ? quote.priceCents : null,
    shippingFree: quote ? quote.freeShipping : null,
    totalCents: quote ? quote.totalCents : null,
    paymentActive: false,
    canOrder: false,
  };
}

/**
 * Delivery details are never stored or sent, so leaving or reloading the
 * checkout would silently lose everything typed. The checkout warns first
 * when any field holds real input; the default country alone is not input.
 */
export function hasPublicCheckoutUnsavedData(values: PublicCheckoutValues): boolean {
  return (Object.keys(values) as (keyof PublicCheckoutValues)[]).some(
    (field) => field !== "country" && values[field].trim() !== "",
  );
}
