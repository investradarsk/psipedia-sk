import test from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_ANALYTICS_EVENTS,
  SHOP_ANALYTICS_FORBIDDEN_FIELDS,
  SHOP_ANALYTICS_SAMPLE,
  formatSamplePercent,
  funnelStepPercent,
  sanitizeShopAnalyticsPayload,
} from "../lib/shop-analytics-plan.ts";

test("events cover product view, add to cart and checkout start", () => {
  const ids = SHOP_ANALYTICS_EVENTS.map((event) => event.id);
  assert.ok(ids.includes("view_product"));
  assert.ok(ids.includes("add_to_cart"));
  assert.ok(ids.includes("begin_checkout"));
  const purchase = SHOP_ANALYTICS_EVENTS.find((event) => event.id === "purchase");
  assert.equal(purchase.status, "až po spustení predaja");
});

test("no event field carries personal data", () => {
  for (const event of SHOP_ANALYTICS_EVENTS) {
    const joined = event.fields.join(" ").toLowerCase();
    for (const forbidden of ["e-mail", "meno", "adresa", "telefón", "ip"]) {
      assert.ok(!joined.includes(forbidden), `${event.id} must not carry ${forbidden}`);
    }
  }
  assert.ok(SHOP_ANALYTICS_FORBIDDEN_FIELDS.includes("meno psa z personalizácie"));
});

test("sanitize keeps only allowed aggregate keys", () => {
  const clean = sanitizeShopAnalyticsPayload({
    productSlug: "tricko-jazvecik",
    category: "Oblečenie",
    supplier: "printify",
    quantity: 1,
    priceCents: 2490,
    day: "2026-12-24",
    email: "niekto@example.sk",
    customerName: "Jana",
    petName: "REX",
    ip: "1.2.3.4",
    nested: { a: 1 },
  });
  assert.deepEqual(Object.keys(clean).sort(), [
    "category",
    "day",
    "priceCents",
    "productSlug",
    "quantity",
    "supplier",
  ]);
});

test("sample funnel percentages are Slovak formatted and safe", () => {
  assert.equal(funnelStepPercent(860, 1240), 69.4);
  assert.equal(formatSamplePercent(69.4), "69,4 %");
  assert.equal(funnelStepPercent(10, 0), null);
  assert.equal(formatSamplePercent(null), "—");
  assert.ok(SHOP_ANALYTICS_SAMPLE.length >= 4);
});
