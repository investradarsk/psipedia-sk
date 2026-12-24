import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function adminShopCss() {
  const files = readdirSync(new URL("components/", root))
    .filter((name) => name.startsWith("admin-shop") && name.endsWith(".css"))
    .map((name) => `components/${name}`);
  files.push("app/admin/eshop/eshop-admin.module.css");
  return files.map((file) => [file, read(file)]);
}

test("admin shop uses Psipedia design tokens, not near-brand colours", () => {
  for (const [file, css] of adminShopCss()) {
    assert.doesNotMatch(
      css,
      /#174d3a|#526459|#edf2eb|#23352b|#24342a|#23372b|#fffdf9|#b44939|#f7f5ef|#d8e2d2|#4b5563/i,
      `${file} still has an off-brand colour`,
    );
    assert.match(css, /var\(--(forest|muted|line|sage|paper|ink)/, `${file} uses no brand token`);
  }
});

test("admin shop panels are unified cards with mobile spacing", () => {
  const css = read("app/admin/eshop/eshop-admin.module.css");
  assert.match(css, /\.details,[\s\S]*?border-radius: 16px/);
  assert.match(css, /background: var\(--paper, #fffdf8\)/);
  assert.match(css, /box-shadow: var\(--shadow-sm/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /\.summary \{[\s\S]*?min-height: 44px/);
});

test("admin shop tables share a branded header and unified radii", () => {
  for (const file of [
    "components/admin-shop-analytics.module.css",
    "components/admin-shop-margins.module.css",
    "components/admin-shop-print-readiness.module.css",
    "components/admin-shop-shipping.module.css",
  ]) {
    const css = read(file);
    assert.match(css, /th \{[^}]*background: var\(--sage-light, #edf3e9\)/, file);
    assert.match(css, /th \{[^}]*color: var\(--forest, #174b38\)/, file);
  }
  for (const [file, css] of adminShopCss()) {
    assert.doesNotMatch(css, /border-radius: ?(6|7|9|10)px/, `${file} has a mixed radius`);
  }
});
