import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PUBLIC_PRICE_NO_DELIVERY_PROMISE,
  PUBLIC_PRICE_NO_HIDDEN_FEES,
  lowestPublicFreeShippingThreshold,
  publicFreeShippingState,
  publicFreeShippingText,
  publicPriceBreakdownLines,
} from "../lib/shop-public-price-breakdown.ts";
import { publicCheckoutSummary } from "../lib/shop-public-checkout.ts";

const courier = { title: "Kuriér", priceCents: 490, freeFromCents: 5000 };

test("breakdown lines list products, discount, shipping and total only", () => {
  const lines = publicPriceBreakdownLines({
    subtotalCents: 6000,
    discountCents: 600,
    couponCode: "PSIPEDIA10",
    shippingCents: 490,
  });
  assert.deepEqual(
    lines.map((line) => [line.key, line.cents]),
    [
      ["products", 6000],
      ["discount", -600],
      ["after-discount", 5400],
      ["shipping", 490],
      ["total", 5890],
    ],
  );
  assert.match(lines[1].label, /PSIPEDIA10/);
  const withoutCoupon = publicPriceBreakdownLines({
    subtotalCents: 6000,
    shippingCents: null,
  });
  assert.deepEqual(
    withoutCoupon.map((line) => [line.key, line.cents]),
    [
      ["products", 6000],
      ["shipping", null],
      ["total", null],
    ],
  );
});

test("free shipping threshold uses discounted subtotal and explains remaining amount", () => {
  assert.deepEqual(publicFreeShippingState(courier, 5400), {
    kind: "reached",
    freeFromCents: 5000,
    remainingCents: 0,
  });
  assert.deepEqual(publicFreeShippingState(courier, 4500), {
    kind: "remaining",
    freeFromCents: 5000,
    remainingCents: 500,
  });
  assert.match(publicFreeShippingText(courier, 5400), /je zadarmo.*po zľave/);
  assert.match(publicFreeShippingText(courier, 4500), /chýba vám ešte/);
  assert.equal(
    publicFreeShippingState({ priceCents: 0, freeFromCents: null }, 0).kind,
    "always-free",
  );
  assert.equal(
    publicFreeShippingText({ title: "Pošta", priceCents: 390, freeFromCents: null }, 9000),
    "",
  );
});

test("lowest free shipping threshold ignores always-free and paid-only methods", () => {
  assert.equal(
    lowestPublicFreeShippingThreshold([
      { priceCents: 0, freeFromCents: null },
      { priceCents: 390, freeFromCents: null },
      { priceCents: 490, freeFromCents: 5000 },
      { priceCents: 590, freeFromCents: 4000 },
    ]),
    4000,
  );
  assert.equal(lowestPublicFreeShippingThreshold([]), null);
});

test("checkout summary exposes discounted subtotal and free shipping flag", () => {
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
    ],
  };
  const free = publicCheckoutSummary({
    subtotalCents: 6000,
    couponCode: "PSIPEDIA10",
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(free.discountedSubtotalCents, 5400);
  assert.equal(free.shippingFree, true);
  assert.equal(free.shippingCents, 0);
  assert.equal(free.totalCents, 5400);
  const unchosen = publicCheckoutSummary({
    subtotalCents: 6000,
    shippingSettings,
    country: "SK",
  });
  assert.equal(unchosen.shippingFree, null);
  assert.equal(unchosen.totalCents, null);
});

test("cart and checkout show price overview without hidden fees or delivery promises", () => {
  const cart = readFileSync("components/public-shop-cart.tsx", "utf8");
  const checkout = readFileSync("components/public-shop-checkout.tsx", "utf8");
  for (const component of [cart, checkout]) {
    assert.match(component, /Prehľad cien/);
    assert.match(component, /PUBLIC_PRICE_NO_HIDDEN_FEES/);
    assert.match(component, /PUBLIC_PRICE_NO_DELIVERY_PROMISE/);
    assert.doesNotMatch(component, /doručíme do|dodanie do \d|do \d+ pracovných dní/);
  }
  assert.match(checkout, /Zadarmo/);
  assert.match(cart, /doprava zadarmo od|môže byť doprava zadarmo/);
  assert.match(PUBLIC_PRICE_NO_HIDDEN_FEES, /Žiadne ďalšie poplatky/);
  assert.match(PUBLIC_PRICE_NO_DELIVERY_PROMISE, /nesľubujeme/);
});
