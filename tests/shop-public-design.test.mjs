import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

const shopCss = [
  "app/obchod/obchod.module.css",
  ...readdirSync(new URL("components", root))
    .filter((name) => name.startsWith("public-shop-") && name.endsWith(".module.css"))
    .map((name) => `components/${name}`),
];

// Farby mimo dizajnových tokenov Psipedie (app/globals.css), ktoré sa
// v obchode objavili v skorších etapách a nemajú sa vrátiť.
const offBrand = [
  "#166534",
  "#14532d",
  "#174d3a",
  "#64748b",
  "#475569",
  "#4b5563",
  "#374151",
  "#d8e2d2",
  "#cbd5e1",
  "#e5e7eb",
  "#f3f4f6",
  "#f1f5f9",
  "#f8fafc",
  "#0f172a",
];

test("public shop css uses Psipedia design tokens, not off-brand colours", () => {
  assert.ok(shopCss.length > 5, "expected the public shop stylesheets");
  for (const path of shopCss) {
    const css = read(path).toLowerCase();
    for (const colour of offBrand) {
      assert.ok(!css.includes(colour), `${path} still uses off-brand ${colour}`);
    }
  }
});

test("catalogue, cart and checkout share the brand palette", () => {
  for (const path of [
    "app/obchod/obchod.module.css",
    "components/public-shop-catalog.module.css",
    "components/public-shop-cart.module.css",
    "components/public-shop-checkout.module.css",
  ]) {
    const css = read(path);
    assert.match(css, /var\(--forest, #174b38\)/, `${path} should use the forest token`);
    assert.match(css, /var\(--muted, #52665d\)/, `${path} should use the muted token`);
  }
});

test("card and control radii are unified", () => {
  for (const path of shopCss) {
    const css = read(path);
    assert.doesNotMatch(css, /border-radius:\s*10px/, `${path} has a stray 10px radius`);
    assert.doesNotMatch(css, /border-radius:\s*0\.(5|75)rem/, `${path} mixes rem radii`);
  }
});
