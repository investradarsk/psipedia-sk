import test from "node:test";
import assert from "node:assert/strict";
import { computeShopMargin, summarizeShopMargins, LOW_MARGIN_PERCENT } from "../lib/shop-margin.ts";

test("margin without shipping is sale minus production cost", () => {
  const margin = computeShopMargin({ saleCents: 2490, productionCostCents: 1200 });
  assert.equal(margin.marginCents, 1290);
  assert.equal(margin.marginPercent, 51.8);
  assert.equal(margin.includesShipping, false);
  assert.equal(margin.status, "ok");
});

test("shipping lowers the margin and is flagged as included", () => {
  const margin = computeShopMargin({
    saleCents: 2490,
    productionCostCents: 1200,
    shippingCents: 499,
  });
  assert.equal(margin.marginCents, 791);
  assert.equal(margin.marginPercent, 31.8);
  assert.equal(margin.includesShipping, true);
});

test("negative and low margins are flagged", () => {
  assert.equal(
    computeShopMargin({ saleCents: 1000, productionCostCents: 900, shippingCents: 200 }).status,
    "negative",
  );
  const low = computeShopMargin({ saleCents: 2000, productionCostCents: 1750 });
  assert.equal(low.marginPercent, 12.5);
  assert.equal(low.status, "low");
  assert.ok(low.marginPercent < LOW_MARGIN_PERCENT);
});

test("unknown inputs stay unknown, never zero", () => {
  for (const input of [
    { saleCents: null, productionCostCents: 100 },
    { saleCents: 0, productionCostCents: 100 },
    { saleCents: 1000, productionCostCents: null },
    { saleCents: -5, productionCostCents: 100 },
    { saleCents: 1000.5, productionCostCents: 100 },
  ]) {
    const margin = computeShopMargin(input);
    assert.equal(margin.status, "unknown");
    assert.equal(margin.marginCents, null);
    assert.equal(margin.marginPercent, null);
  }
});

test("summary counts every status", () => {
  const summary = summarizeShopMargins([
    computeShopMargin({ saleCents: 2490, productionCostCents: 1200 }),
    computeShopMargin({ saleCents: 2000, productionCostCents: 1750 }),
    computeShopMargin({ saleCents: 1000, productionCostCents: 1200 }),
    computeShopMargin({ saleCents: null, productionCostCents: 100 }),
  ]);
  assert.deepEqual(summary, { total: 4, negative: 1, low: 1, ok: 1, unknown: 1 });
});
