import test from "node:test";
import assert from "node:assert/strict";
import {
  computeShopMargin,
  filterShopMarginRows,
  sortShopMarginRows,
  summarizeShopMargins,
  LOW_MARGIN_PERCENT,
} from "../lib/shop-margin.ts";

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

const row = (product, variant, saleCents, productionCostCents) => ({
  product,
  variant,
  margin: computeShopMargin({ saleCents, productionCostCents }),
});

const sampleRows = () => [
  row("Mikina Labrador", "XL", 4490, 2000), // ok
  row("Tričko Ňufák", "M", 2490, 2600), // negative
  row("Hrnček Pes", "330 ml", 1690, 1500), // low
  row("Taška Šteniatko", "Biela", null, 900), // unknown
  row("Mikina Labrador", "S", 4490, 4700), // negative, worse
];

test("problems filter keeps negative, low and unknown, drops ok", () => {
  const problems = filterShopMarginRows(sampleRows(), "problems", "");
  assert.deepEqual(
    problems.map((r) => r.product),
    ["Tričko Ňufák", "Hrnček Pes", "Taška Šteniatko", "Mikina Labrador"],
  );
  assert.equal(filterShopMarginRows(sampleRows(), "ok", "").length, 1);
  assert.equal(filterShopMarginRows(sampleRows(), "all", "").length, 5);
});

test("search matches product and variant without diacritics", () => {
  assert.deepEqual(
    filterShopMarginRows(sampleRows(), "all", "nufak").map((r) => r.variant),
    ["M"],
  );
  assert.deepEqual(
    filterShopMarginRows(sampleRows(), "all", "MIKINA xl").map((r) => r.variant),
    ["XL"],
  );
  assert.equal(filterShopMarginRows(sampleRows(), "negative", "hrncek").length, 0);
});

test("worst sort surfaces negative, low, unknown, then ok", () => {
  const sorted = sortShopMarginRows(sampleRows(), "worst");
  assert.deepEqual(
    sorted.map((r) => r.margin.status),
    ["negative", "negative", "low", "unknown", "ok"],
  );
  // Within negative, the lower margin percent comes first.
  assert.ok(sorted[0].margin.marginPercent < sorted[1].margin.marginPercent);
});

test("best sort puts highest known margin first, unknown last; input untouched", () => {
  const rows = sampleRows();
  const sorted = sortShopMarginRows(rows, "best");
  assert.equal(sorted[0].product, "Mikina Labrador");
  assert.equal(sorted[0].variant, "XL");
  assert.equal(sorted.at(-1).margin.status, "unknown");
  assert.equal(rows[0].variant, "XL");
  assert.notEqual(sorted, rows);
});

test("product sort is alphabetical by product then variant", () => {
  assert.deepEqual(
    sortShopMarginRows(sampleRows(), "product").map((r) => r.product + " " + r.variant),
    [
      "Hrnček Pes 330 ml",
      "Mikina Labrador S",
      "Mikina Labrador XL",
      "Taška Šteniatko Biela",
      "Tričko Ňufák M",
    ],
  );
});
