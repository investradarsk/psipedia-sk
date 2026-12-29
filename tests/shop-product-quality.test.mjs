import test from "node:test";
import assert from "node:assert/strict";
import {
  assessShopProductQuality,
  normalizedProductTitle,
} from "../lib/shop-product-quality.ts";

const good = (overrides = {}) => ({
  key: "Printify:1",
  title: "Tričko Labrador – ranná káva",
  description: "Mäkké tričko s motívom labradora, potlač na prednej strane, pranie na 30 °C.",
  category: "Tričká",
  priceCents: 2490,
  image: "https://images.example/mockup.jpg",
  galleryCount: 4,
  variants: [{ available: true }, { available: true }, { available: false }],
  ...overrides,
});
const codes = (summary, key) =>
  summary.products.find((p) => p.key === key).issues.map((i) => i.code);

test("complete product is ready with no issues", () => {
  const summary = assessShopProductQuality([good()]);
  assert.equal(summary.total, 1);
  assert.equal(summary.ready, 1);
  assert.equal(summary.readyPercent, 100);
  assert.deepEqual(summary.products[0].issues, []);
  assert.deepEqual(summary.issueCounts, []);
});

test("empty catalogue reports null percent instead of dividing by zero", () => {
  const summary = assessShopProductQuality([]);
  assert.equal(summary.total, 0);
  assert.equal(summary.readyPercent, null);
  assert.deepEqual(summary.products, []);
});

test("missing photo, price, title and variants are blockers", () => {
  const summary = assessShopProductQuality([
    good({
      title: "  ",
      image: null,
      galleryCount: 0,
      priceCents: null,
      variants: [{ available: false }],
    }),
  ]);
  assert.deepEqual(codes(summary, "Printify:1").sort(), [
    "missing-image",
    "missing-price",
    "missing-title",
    "no-available-variant",
  ]);
  assert.equal(summary.ready, 0);
  assert.equal(summary.withBlockers, 1);
  assert.equal(summary.products[0].title, "(bez názvu)");
});

test("unverified availability warns instead of blocking; no variants blocks", () => {
  const summary = assessShopProductQuality([
    good({ key: "a", title: "A", variants: [{ available: null }] }),
    good({ key: "b", title: "B", variants: [] }),
  ]);
  assert.deepEqual(codes(summary, "a"), ["unverified-availability"]);
  assert.deepEqual(codes(summary, "b"), ["no-available-variant"]);
  assert.equal(summary.withWarningsOnly, 1);
});

test("warnings: short description, uncategorized, single photo, tiny price", () => {
  const summary = assessShopProductQuality([
    good({
      description: "Pekné tričko.",
      category: "Nezaradené",
      galleryCount: 1,
      priceCents: 24,
    }),
  ]);
  assert.deepEqual(codes(summary, "Printify:1").sort(), [
    "short-description",
    "single-photo",
    "suspiciously-low-price",
    "uncategorized",
  ]);
  assert.equal(summary.ready, 1, "warnings alone do not block readiness");
});

test("duplicate titles are flagged ignoring case, spacing and diacritics", () => {
  const summary = assessShopProductQuality([
    good({ key: "a", title: "Hrnček  Čivava" }),
    good({ key: "b", title: "hrncek civava" }),
    good({ key: "c", title: "Hrnček jazvečík" }),
  ]);
  assert.deepEqual(codes(summary, "a"), ["duplicate-title"]);
  assert.deepEqual(codes(summary, "b"), ["duplicate-title"]);
  assert.deepEqual(codes(summary, "c"), []);
  assert.equal(normalizedProductTitle("  Tričko   ŽĹŤ "), "tricko zlt");
});

test("summary sorts worst first and counts issues blockers-first", () => {
  const summary = assessShopProductQuality([
    good({ key: "ok", title: "V poriadku" }),
    good({ key: "warn", title: "Varovanie", description: "" }),
    good({ key: "bad", title: "Zlý", image: null, galleryCount: 0, priceCents: 0 }),
    good({ key: "warn2", title: "Varovanie 2", description: "" }),
  ]);
  assert.deepEqual(
    summary.products.map((p) => p.key),
    ["bad", "warn", "warn2", "ok"],
  );
  assert.equal(summary.readyPercent, 75);
  assert.equal(summary.issueCounts[0].severity, "blocker");
  assert.equal(
    summary.issueCounts.find((i) => i.code === "short-description").count,
    2,
  );
});
