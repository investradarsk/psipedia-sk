import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("public shop controls meet touch target and focus visibility basics", () => {
  for (const path of [
    "app/obchod/obchod.module.css",
    "components/public-shop-cart.module.css",
    "components/public-shop-checkout.module.css",
    "components/public-shop-favorites.module.css",
    "components/public-shop-footer.module.css",
    "components/public-shop-account.module.css",
  ]) {
    const css = read(path);
    assert.match(css, /min-height: 44px/, `${path} needs 44px touch targets`);
    assert.match(css, /:focus-visible/, `${path} needs a visible keyboard focus`);
  }
});

test("checkout errors are linked to their fields and fields autocomplete", () => {
  const source = read("components/public-shop-checkout.tsx");
  assert.match(source, /aria-describedby=\{errors\[name\]/);
  assert.match(source, /id=\{`checkout-\$\{name\}-error`\}/);
  for (const token of ["name", "email", "tel", "street-address", "postal-code"]) {
    assert.match(source, new RegExp(`autoComplete: "${token}"`), `missing autocomplete ${token}`);
  }
});

test("cart controls name the product they act on", () => {
  const source = read("components/public-shop-cart.tsx");
  assert.match(source, /aria-label=\{`Variant produktu \$\{item\.title\}`\}/);
  assert.match(source, /aria-label=\{`Množstvo produktu \$\{item\.title\}`\}/);
  assert.match(source, /aria-label=\{`Odstrániť \$\{item\.title\} z košíka`\}/);
});

test("empty catalogue explains itself and offers a way onward", () => {
  const source = read("app/obchod/page.tsx");
  assert.match(source, /PublicShopNotice kind="catalog-empty"/);
  assert.match(read("components/public-shop-notice.tsx"), /role="status"/);
  assert.match(read("lib/shop-public-errors.ts"), /Katalóg je zatiaľ prázdny/);
});
