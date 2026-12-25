import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function adminShopCss() {
  const files = readdirSync(new URL("components/", root))
    .filter(
      (name) =>
        name.startsWith("admin-shop") &&
        name.endsWith(".css") &&
        name !== "admin-shop-storefront-preview.module.css",
    )
    .map((name) => `components/${name}`);
  files.push("app/admin/eshop/eshop-admin.module.css");
  return files.map((file) => [file, read(file)]);
}

test("admin shop uses Psipedia design tokens, not near-brand colours", () => {
  for (const [file, css] of adminShopCss()) {
    assert.doesNotMatch(
      css,
      /#174b38|#0f392a|#f8f4eb|#fffdf8|#b94732|#526459|#edf2eb|#23352b|#24342a|#23372b|#f7f5ef|#d8e2d2|#4b5563/i,
      `${file} still has an off-brand colour`,
    );
    assert.match(css, /var\(--(forest|muted|line|sage|paper|ink)/, `${file} uses no brand token`);
  }
});

test("admin shop panels are unified cards with mobile spacing", () => {
  const css = read("app/admin/eshop/eshop-admin.module.css");
  assert.match(css, /\.details,[\s\S]*?border-radius: 16px/);
  assert.match(css, /background: var\(--paper, #fffdf9\)/);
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
    assert.match(css, /th \{[^}]*color: var\(--forest, #174d3a\)/, file);
  }
  for (const [file, css] of adminShopCss()) {
    assert.doesNotMatch(css, /border-radius: ?(6|7|9|10)px/, `${file} has a mixed radius`);
  }
});

test("all shop css uses only the brand palette and unified radii", () => {
  const files = [
    "app/obchod/obchod.module.css",
    "app/admin/eshop/eshop-admin.module.css",
    ...readdirSync(new URL("components/", root))
      .filter((name) => name.includes("shop") && name.endsWith(".css"))
      .map((name) => `components/${name}`),
  ];
  // Bežný admin používa V1 tokeny z globals.css; verejný obchod a jeho
  // admin náhľad prémiové tokeny verejného webu z premium-foundation.css.
  // K tomu jednotné stavové farby (chyba/varovanie) a biela.
  const palette = new Set([
    "#17352b",
    "#29483e",
    "#dce8d8",
    "#edf3e9",
    "#52665d",
    "#dfe3d9",
    "#fff",
    "#b91c1c",
    "#fdecec",
    "#8a5a00",
    "#fff6e0",
    "#e8b64c",
    "#174d3a",
    "#102f26",
    "#f7f2e9",
    "#fffdf9",
    "#b44939",
    "#badde0",
  ]);
  const radii = new Set([
    "8px",
    "12px",
    "16px",
    "24px",
    "999px",
    "50%",
    "var(--ps-radius-card)",
    "var(--ps-radius-control)",
    "var(--admin-ui-radius)",
    "var(--admin-ui-field-radius)",
    "50% 50% 46% 54% / 56% 50% 50% 44%",
  ]);
  assert.ok(files.length > 30, "expected all shop stylesheets");
  for (const file of files) {
    const css = read(file).toLowerCase();
    for (const colour of css.match(/#[0-9a-f]{3,8}\b/g) ?? []) {
      assert.ok(palette.has(colour), `${file} uses off-palette ${colour}`);
    }
    for (const [, radius] of css.matchAll(/border-radius:\s*([^;]+);/g)) {
      assert.ok(radii.has(radius.trim()), `${file} uses stray radius ${radius.trim()}`);
    }
  }
});

test("admin storefront preview mirrors the public Psipedia colours and fonts", () => {
  const preview = read("components/admin-shop-storefront-preview.module.css");
  assert.match(preview, /--ps-font-body: "Psipedia Inter"/);
  assert.match(preview, /--ps-font-heading: "Psipedia Newsreader"/);
  assert.match(preview, /--forest: #174d3a;/);
  assert.match(preview, /--forest-dark: #102f26;/);
  assert.match(preview, /--cream: #f7f2e9;/);
  assert.match(preview, /--paper: #fffdf9;/);
  assert.match(preview, /--coral: #b44939;/);
  assert.match(preview, /\.hero h1 \{[\s\S]*?var\(--ps-font-heading, "Psipedia Newsreader"/);
  const realPreview = read("components/admin-real-shop-preview.module.css");
  assert.doesNotMatch(realPreview, /#174d3a|#0f392a|#f8f4eb|#fffdf9|#b94732/i);
  assert.match(realPreview, /\.productPage h1\.productPageTitle \{[\s\S]*?Psipedia Newsreader/);
});

test("admin shop panel headings use the Psipedia heading font", () => {
  const heading = /font-family: var\(--ps-font-heading, "Psipedia Newsreader"/;
  for (const [file, css] of adminShopCss()) {
    for (const [, selector] of css.matchAll(/^\.[\w-]+ h[23] \{/gm)) {
      assert.match(css, heading, `${file} heading ${selector} lacks Newsreader`);
    }
  }
  const shell = read("app/admin/eshop/eshop-admin.module.css");
  assert.match(shell, /\.nav h2 \{\n\s+font-family: var\(--ps-font-heading/);
  assert.match(shell, /\.summary \{\n\s+font-family: var\(--ps-font-heading/);
  assert.match(
    read("components/admin-shop-launch-readiness.module.css"),
    /\.headline \{\n\s+font-family: var\(--ps-font-heading/,
  );
});

test("every admin shop panel has a mobile layout in the approved design", () => {
  for (const [file, css] of adminShopCss()) {
    assert.match(css, /@media \(max-width: \d+px\)/, `${file} has no mobile layout`);
  }
  for (const file of [
    "components/admin-shop-analytics.module.css",
    "components/admin-shop-email-templates.module.css",
    "components/admin-shop-first-products.module.css",
    "components/admin-shop-launch-notice.module.css",
    "components/admin-shop-reviews.module.css",
    "components/admin-shop-vouchers.module.css",
  ]) {
    assert.match(
      read(file),
      /@media \(max-width: 640px\) \{[\s\S]*\.grid \{\s*grid-template-columns: 1fr;/,
      `${file} grid does not collapse on mobile`,
    );
  }
  for (const file of [
    "components/admin-shop-analytics.module.css",
    "components/admin-shop-margins.module.css",
    "components/admin-shop-print-readiness.module.css",
  ]) {
    assert.match(
      read(file),
      /@media \(max-width: 640px\) \{[\s\S]*\.tableWrap \{\s*overflow-x: auto;/,
      `${file} table does not scroll on mobile`,
    );
  }
});

test("admin shop panels and tables are polished on desktop", () => {
  const shell = read("app/admin/eshop/eshop-admin.module.css");
  assert.match(shell, /@media \(min-width: 961px\) \{[\s\S]*border-radius: 24px/);
  assert.match(shell, /\.summary:hover \{\s*background: var\(--sage, #dce8d8\)/);
  for (const file of [
    "components/admin-shop-analytics.module.css",
    "components/admin-shop-margins.module.css",
    "components/admin-shop-print-readiness.module.css",
    "components/admin-shop-shipping.module.css",
  ]) {
    const css = read(file);
    assert.match(css, /@media \(min-width: 961px\)/, file);
    assert.match(css, /tbody tr:hover \{\s*background: var\(--sage-light, #edf3e9\)/, file);
    assert.match(css, /padding: 10px 12px/, file);
  }
});
