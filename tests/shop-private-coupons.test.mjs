import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEMO_COUPONS,
  evaluateDemoCoupon,
  normalizeCouponCode,
} from "../lib/shop-private-coupons.ts";
import { createDemoOrder } from "../lib/shop-private-orders.ts";
import { parseShopTestRecords } from "../lib/shop-private-test-records.ts";

test("demo coupons are clearly labelled and normalize typed codes", () => {
  assert.ok(DEMO_COUPONS.every((coupon) => coupon.label.startsWith("DEMO:")));
  assert.equal(normalizeCouponCode(" psipedia-10 "), "PSIPEDIA10");
  assert.equal(evaluateDemoCoupon("psipedia10", 6470).discountCents, 647);
  assert.equal(evaluateDemoCoupon("NEZNAMY", 6470).ok, false);
  assert.equal(evaluateDemoCoupon("PSIPEDIA10", 0).ok, false);
});

test("percent discount floors to cents and respects the cap", () => {
  assert.equal(evaluateDemoCoupon("PSIPEDIA10", 999).discountCents, 99);
  assert.equal(evaluateDemoCoupon("PSIPEDIA10", 100000).discountCents, 2000);
});

test("fixed coupon requires its minimum subtotal", () => {
  const below = evaluateDemoCoupon("VITAJ5", 2999);
  assert.equal(below.ok, false);
  assert.match(below.message, /30,00 €/);
  assert.equal(evaluateDemoCoupon("VITAJ5", 3000).discountCents, 500);
});

const line = {
  id: "a",
  productId: "shirt",
  title: "Tričko",
  supplier: "Printify",
  variantKey: "id:1",
  variant: "M",
  variants: [{ key: "id:1", label: "M" }],
  owner: "Test",
  dog: "Pes",
  cents: 2490,
  quantity: 2,
};
const base = {
  id: "DEMO-001",
  createdAt: "2026-12-23T12:00:00Z",
  lines: [line],
  country: "SK",
  shippingName: "Kuriér",
};

test("demo order snapshots the coupon and totals after discount plus shipping", () => {
  const order = createDemoOrder({
    ...base,
    coupon: { code: "VITAJ5", discountCents: 500 },
    quote: {
      country: "SK",
      methodId: "courier",
      priceCents: 490,
      totalCents: 4970,
      freeShipping: false,
    },
  });
  assert.equal(order.couponCode, "VITAJ5");
  assert.equal(order.discountCents, 500);
  assert.equal(order.subtotalCents, 4980);
  assert.equal(order.totalCents, 4970);
  const plain = createDemoOrder({
    ...base,
    quote: {
      country: "SK",
      methodId: "courier",
      priceCents: 490,
      totalCents: 5470,
      freeShipping: false,
    },
  });
  assert.equal(plain.couponCode, null);
  assert.equal(plain.discountCents, 0);
});

test("forged or stale coupon discounts are rejected", () => {
  const quote = {
    country: "SK",
    methodId: "courier",
    priceCents: 490,
    totalCents: 4970,
    freeShipping: false,
  };
  assert.equal(
    createDemoOrder({ ...base, quote, coupon: { code: "VITAJ5", discountCents: 999 } }),
    null,
  );
  assert.equal(
    createDemoOrder({ ...base, quote, coupon: { code: "HACK", discountCents: 500 } }),
    null,
  );
  assert.equal(
    createDemoOrder({
      ...base,
      lines: [{ ...line, quantity: 1 }],
      quote: { ...quote, totalCents: 2480 },
      coupon: { code: "VITAJ5", discountCents: 500 },
    }),
    null,
  );
});

const storedOrder = {
  id: "DEMO-09c5fd21-cade-4561-a415-23b2dd6afbaf",
  createdAt: "2026-12-23T12:00:00.000Z",
  state: "new",
  customerId: null,
  country: "SK",
  shippingName: "Test",
  shippingCents: 490,
  subtotalCents: 4980,
  totalCents: 4970,
  couponCode: "VITAJ5",
  discountCents: 500,
  lines: [
    {
      id: "bff3a22c-2a4d-40c8-8350-25e590324aa8",
      productId: "shirt",
      supplier: "Printify",
      title: "Tričko",
      variant: "M",
      variantKey: "id:1",
      owner: "Test",
      dog: "Testovací pes",
      cents: 2490,
      quantity: 2,
    },
  ],
};

test("stored test records keep coupon snapshots and reject tampered discounts", () => {
  const parsed = parseShopTestRecords({ revision: 1, orders: [storedOrder], customers: [] });
  assert.equal(parsed.orders[0].couponCode, "VITAJ5");
  assert.throws(() =>
    parseShopTestRecords({
      revision: 1,
      orders: [{ ...storedOrder, discountCents: 900, totalCents: 4570 }],
      customers: [],
    }),
  );
});

test("records stored before demo coupons still parse with no discount", () => {
  const { couponCode, discountCents, ...legacy } = storedOrder;
  const parsed = parseShopTestRecords({
    revision: 1,
    orders: [{ ...legacy, totalCents: 5470 }],
    customers: [],
  });
  assert.equal(parsed.orders[0].couponCode, null);
  assert.equal(parsed.orders[0].discountCents, 0);
});

test("cart and checkout quote shipping from the discounted subtotal", () => {
  const cart = readFileSync(new URL("../components/admin-shop-cart.tsx", import.meta.url), "utf8");
  const form = readFileSync(
    new URL("../components/admin-shop-checkout-form.tsx", import.meta.url),
    "utf8",
  );
  assert.match(cart, /discountedSubtotalCents/);
  assert.match(cart, /Testovací kupón \(len DEMO\)/);
  assert.match(form, /subtotalCents\s*-\s*discountCents/);
});
