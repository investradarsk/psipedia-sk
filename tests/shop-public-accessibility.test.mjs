import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shopCartCountLabel, shopMobileNavCurrent } from "../lib/shop-public-mobile-nav.ts";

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
  assert.match(source, /ariaLabel=\{`Množstvo produktu \$\{item\.title\}`\}/);
  assert.match(source, /aria-label=\{`Odstrániť \$\{item\.title\} z košíka`\}/);
});

test("empty catalogue explains itself and offers a way onward", () => {
  const source = read("app/obchod/page.tsx");
  assert.match(source, /PublicShopNotice kind="catalog-empty"/);
  assert.match(read("components/public-shop-notice.tsx"), /role="status"/);
  assert.match(read("lib/shop-public-errors.ts"), /Katalóg je zatiaľ prázdny/);
});

test("gallery and filters are keyboard and screen-reader friendly", () => {
  const detail = read("app/obchod/[slug]/page.tsx");
  assert.match(detail, /aria-describedby="galeria-navod"/);
  // Galéria je statická mriežka: nesmie sľubovať ovládanie šípkami ani
  // pridávať zbytočný tab-stop bez obsluhy klávesnice.
  assert.doesNotMatch(detail, /tabIndex=\{0\}/);
  assert.doesNotMatch(detail, /šípkami/);
  assert.match(detail, /<figcaption>/);
  const catalog = read("components/public-shop-catalog.tsx");
  assert.match(catalog, /aria-controls="zoznam-produktov"/);
  assert.match(catalog, /id="pocet-vysledkov"/);
  assert.match(catalog, /role="status"\s+aria-live="polite"/);
  assert.match(catalog, /Odstrániť filter kategórie/);
  const checkout = read("components/public-shop-checkout.tsx");
  assert.match(checkout, /<fieldset/);
  assert.match(checkout, /aria-label="Chyby vo formulári"/);
});

test("mobile bottom navigation marks the current page and section", () => {
  assert.equal(shopMobileNavCurrent("/obchod", "/obchod"), "page");
  assert.equal(shopMobileNavCurrent("/obchod/kosik", "/obchod/kosik"), "page");
  assert.equal(shopMobileNavCurrent("/obchod/konto", "/obchod/konto"), "page");
  assert.equal(shopMobileNavCurrent("/", "/"), "page");
  // Detail produktu a info stránky patria pod záložku Obchod, pokladňa pod Košík.
  assert.equal(shopMobileNavCurrent("/obchod/tricko-rex", "/obchod"), "true");
  assert.equal(shopMobileNavCurrent("/obchod/doprava-a-platba", "/obchod"), "true");
  assert.equal(shopMobileNavCurrent("/obchod/pokladna", "/obchod/kosik"), "true");
  assert.equal(shopMobileNavCurrent("/obchod/pokladna", "/obchod"), undefined);
  assert.equal(shopMobileNavCurrent("/obchod/kosik", "/obchod"), undefined);
  assert.equal(shopMobileNavCurrent("/clanky", "/"), undefined);
  assert.equal(shopMobileNavCurrent(null, "/obchod"), undefined);
  assert.equal(shopCartCountLabel(1), "1 položka");
  assert.equal(shopCartCountLabel(3), "3 položky");
  assert.equal(shopCartCountLabel(7), "7 položiek");

  const footer = read("components/public-shop-footer.tsx");
  assert.match(footer, /aria-current=\{current\("\/obchod"\)\}/);
  assert.match(footer, /aria-current=\{current\("\/obchod\/kosik"\)\}/);
  assert.match(footer, /shopCartCountLabel\(cartCount\)/);
  const footerCss = read("components/public-shop-footer.module.css");
  // Aktívna záložka nie je len inej farby.
  assert.match(footerCss, /\.mobileNav a\[aria-current\][^}]*text-decoration: underline/);
});

test("removing a control does not drop keyboard focus to the page start", () => {
  const catalog = read("components/public-shop-catalog.tsx");
  assert.match(catalog, /focusSearch\(event\)/);
  assert.match(catalog, /resultStatus\.current\?\.focus\(\)/);
  assert.match(catalog, /tabIndex=\{-1\}/);

  const cart = read("components/public-shop-cart.tsx");
  assert.match(cart, /noticeRef\.current\?\.focus\(\)/);
  assert.match(cart, /je odstránené z košíka/);
  assert.match(cart, /je odstránené z uložených na neskôr/);

  const account = read("components/public-shop-account.tsx");
  assert.match(account, /favoritesHeading\.current\?\.focus\(\)/);
  assert.match(account, /aria-label=\{`Odstrániť \$\{product\.title\} z obľúbených`\}/);

  const recentlyViewed = read("components/public-shop-recently-viewed.tsx");
  assert.match(recentlyViewed, /heading\.current\?\.focus\(\)/);
  assert.match(recentlyViewed, /História nedávno pozretých produktov je vymazaná/);
});

test("clearing the quantity field to retype does not remove the item", () => {
  const cart = read("components/public-shop-cart.tsx");
  assert.match(cart, /function QuantityInput/);
  assert.match(cart, /parsed >= 1 && parsed <= 99/);
  assert.match(cart, /onBlur=\{\(\) => setDraft\(null\)\}/);
  assert.doesNotMatch(cart, /Number\(event\.target\.value\) \|\| 1/);
});

test("account address errors are linked to fields and first error gets focus", () => {
  const account = read("components/public-shop-account.tsx");
  assert.match(account, /aria-invalid=\{Boolean\(addressErrors\[key\]\)\}/);
  assert.match(account, /konto-adresa-\$\{key\}-chyba/);
  assert.match(account, /getElementById\(`konto-adresa-\$\{firstError\}`\)\?\.focus\(\)/);
});

test("card images do not repeat the link title for screen readers", () => {
  const catalog = read("components/public-shop-catalog.tsx");
  assert.doesNotMatch(catalog, /alt=\{product\.title\}/);
  const account = read("components/public-shop-account.tsx");
  assert.doesNotMatch(account, /alt=\{product\.title\}/);
});

test("mobile form inputs are at least 16px so iOS does not zoom on focus", () => {
  for (const path of [
    "components/public-shop-reviews.module.css",
    "components/public-shop-tracking.module.css",
    "components/public-shop-launch-notice.module.css",
    "components/public-shop-catalog.module.css",
    "components/public-shop-cart.module.css",
    "components/public-shop-checkout.module.css",
  ]) {
    assert.match(read(path), /font-size: 16px/, `${path} needs 16px mobile inputs`);
  }
});
