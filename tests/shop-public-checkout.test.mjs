import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  hasPublicCheckoutUnsavedData,
  publicCheckoutSummary,
  validatePublicCheckout,
  validatePublicCheckoutConsents,
} from "../lib/shop-public-checkout.ts";

const values = {
  contactName: "Jana Nováková",
  email: "jana@example.sk",
  phone: "+421 900 123 456",
  street: "Hlavná 1",
  city: "Nitra",
  postalCode: "949 01",
  country: "SK",
  note: "",
};

const shippingSettings = {
  revision: 1,
  methods: [
    {
      id: "sk-kurier",
      country: "SK",
      title: "Kuriér",
      enabled: true,
      priceCents: 490,
      freeFromCents: 5000,
      position: 1,
    },
    {
      id: "cz-kurier",
      country: "CZ",
      title: "Kuriér CZ",
      enabled: true,
      priceCents: 590,
      freeFromCents: null,
      position: 1,
    },
    {
      id: "sk-vypnuta",
      country: "SK",
      title: "Vypnutá",
      enabled: false,
      priceCents: 100,
      freeFromCents: null,
      position: 2,
    },
  ],
};

test("valid SK and CZ delivery data passes, invalid fields are reported", () => {
  assert.deepEqual(validatePublicCheckout(values), {});
  assert.deepEqual(validatePublicCheckout({ ...values, country: "CZ", postalCode: "11000" }), {});
  const errors = validatePublicCheckout({
    ...values,
    contactName: "",
    email: "nie-email",
    phone: "123",
    postalCode: "9490",
  });
  assert.ok(errors.contactName && errors.email && errors.phone && errors.postalCode);
});

test("summary applies coupon to products and admin shipping rate for the country", () => {
  const summary = publicCheckoutSummary({
    subtotalCents: 4000,
    couponCode: "PSIPEDIA10",
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(summary.discountCents, 400);
  assert.equal(summary.shippingCents, 490);
  assert.equal(summary.totalCents, 4090);
  assert.deepEqual(
    summary.shippingMethods.map((method) => method.id),
    ["sk-kurier"],
  );
  assert.equal(summary.paymentActive, false);
  assert.equal(summary.canOrder, false);
});

test("free shipping threshold uses discounted subtotal, unknown coupon is explained", () => {
  const free = publicCheckoutSummary({
    subtotalCents: 6000,
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(free.shippingCents, 0);
  const unknown = publicCheckoutSummary({
    subtotalCents: 6000,
    couponCode: "NEEXISTUJE",
    shippingSettings,
    country: "CZ",
  });
  assert.equal(unknown.discountCents, 0);
  assert.ok(unknown.couponMessage);
  assert.equal(unknown.totalCents, null);
});

test("checkout route is gated, noindex and requests only a quote", () => {
  const page = readFileSync("app/obchod/pokladna/page.tsx", "utf8");
  const component = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(page, /index: false/);
  assert.match(page, /notFound\(\)/);
  assert.match(component, /platba nie je aktívna/);
  assert.match(component, /fetch\("\/api\/obchod\/checkout-quote"/);
  assert.doesNotMatch(component, /JSON.stringify\(values|XMLHttpRequest|sendBeacon/);
});

test("terms consent is required, marketing consent is optional", () => {
  assert.match(
    validatePublicCheckoutConsents({ termsAccepted: false, marketingConsent: false }).termsAccepted,
    /obchodnými podmienkami/,
  );
  assert.deepEqual(
    validatePublicCheckoutConsents({ termsAccepted: true, marketingConsent: false }),
    {},
  );
  const source = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(source, /Súhlasím s/);
  assert.match(source, /Nepovinné, súhlas môžem kedykoľvek/);
  assert.match(source, /useState\(false\);\s*\n\s*const \[marketingConsent/);
});

test("phone raw length is capped, not only the digit count", () => {
  assert.ok(
    validatePublicCheckout({ ...values, phone: "+" + "() ".repeat(50) + "421900123456" }).phone,
  );
  assert.deepEqual(validatePublicCheckout(values), {});
});

test("typed checkout data warns before leaving, untouched form does not", () => {
  const empty = { ...values, contactName: "", email: "", phone: "", street: "", city: "", postalCode: "", note: "" };
  assert.equal(hasPublicCheckoutUnsavedData(empty), false);
  assert.equal(hasPublicCheckoutUnsavedData({ ...empty, country: "CZ" }), false);
  assert.equal(hasPublicCheckoutUnsavedData({ ...empty, email: "  " }), false);
  assert.equal(hasPublicCheckoutUnsavedData({ ...empty, city: "Nitra" }), true);
  assert.equal(hasPublicCheckoutUnsavedData(values), true);
  const source = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(source, /addEventListener\("beforeunload", warn\)/);
  assert.match(source, /removeEventListener\("beforeunload", warn\)/);
});

test("coupon result is announced and the error is tied to the field", () => {
  const source = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(source, /aria-describedby=\{summary\.couponMessage \? "checkout-coupon-error"/);
  assert.match(source, /id="checkout-coupon-error" role="alert"/);
  assert.match(source, /summary\.couponCode && summary\.discountCents > 0/);
  assert.match(source, /Kupón \{summary\.couponCode\} bol použitý/);
  assert.match(source, /className=\{styles\.success\} role="status"/);
});

test("missing shipping method moves focus to the delivery choice", () => {
  const source = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(source, /id="checkout-shipping" ref=\{shippingRef\} tabIndex=\{-1\}/);
  assert.match(source, /Vyberte spôsob dopravy\."\);[\s\S]*?shippingRef\.current\?\.focus\(\)/);
});

test("Enter in the coupon field applies the coupon like the button", () => {
  const source = readFileSync("components/public-shop-checkout.tsx", "utf8");
  assert.match(source, /<form\s+className=\{styles\.coupon\}/);
  assert.match(source, /event\.preventDefault\(\);\s*\n\s*resetQuote\(\);\s*\n\s*setAppliedCoupon\(coupon\);/);
  assert.match(source, /<button type="submit">Použiť kupón<\/button>/);
  assert.doesNotMatch(source, /<div className=\{styles\.coupon\}>/);
});
