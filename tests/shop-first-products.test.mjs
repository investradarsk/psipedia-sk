import test from "node:test";
import assert from "node:assert/strict";
import {
  SHOP_FIRST_PRODUCTS,
  formatEur,
  maxCostForTargetMargin,
} from "../lib/shop-first-products.ts";

test("first products cover Printify shirts and Printful mug and tote", () => {
  assert.equal(SHOP_FIRST_PRODUCTS.length, 5);
  assert.equal(SHOP_FIRST_PRODUCTS.filter((p) => p.supplier === "Printify").length, 3);
  assert.equal(SHOP_FIRST_PRODUCTS.filter((p) => p.supplier === "Printful").length, 2);
  const ids = new Set(SHOP_FIRST_PRODUCTS.map((p) => p.id));
  assert.equal(ids.size, SHOP_FIRST_PRODUCTS.length);
});

test("every product has name, description, category and suggested price", () => {
  for (const product of SHOP_FIRST_PRODUCTS) {
    assert.ok(product.name.length > 0);
    assert.ok(product.description.length > 20);
    assert.ok(product.category.length > 0);
    assert.ok(product.suggestedPriceCents > 0);
    assert.equal(product.targetMarginPercent, 30);
  }
});

test("max cost keeps the target margin at the suggested price", () => {
  const shirt = SHOP_FIRST_PRODUCTS[0];
  assert.equal(maxCostForTargetMargin(shirt), 1743);
  const marginPercent =
    ((shirt.suggestedPriceCents - maxCostForTargetMargin(shirt)) / shirt.suggestedPriceCents) * 100;
  assert.ok(marginPercent >= 30);
});

test("formatEur renders Slovak price", () => {
  assert.equal(formatEur(2490), "24,90 €");
  assert.equal(formatEur(1490), "14,90 €");
});
