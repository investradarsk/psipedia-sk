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

test("launch notice and review errors mark fields and focus the first error", () => {
  const launch = read("components/public-shop-launch-notice.tsx");
  assert.match(launch, /id="launch-notice-email"/);
  assert.match(launch, /aria-invalid=\{fieldErrors\.email \|\| undefined\}/);
  assert.match(launch, /aria-invalid=\{fieldErrors\.consent \|\| undefined\}/);
  assert.match(launch, /getElementById\(firstError\)\?\.focus\(\)/);

  const reviews = read("components/public-shop-reviews.tsx");
  assert.match(reviews, /id="shop-review-errors"/);
  assert.match(reviews, /aria-invalid=\{fieldErrors\.authorName \|\| undefined\}/);
  assert.match(reviews, /aria-invalid=\{fieldErrors\.text \|\| undefined\}/);
  assert.match(reviews, /getElementById\(firstError\)\?\.focus\(\)/);
});

test("editing the tracking order number clears the stale error and notice", () => {
  const tracking = read("components/public-shop-tracking.tsx");
  assert.match(tracking, /function changeOrderNumber\(value: string\)/);
  assert.match(tracking, /setErrors\(\[\]\);\s*\n\s*setNotice\(""\);/);
  assert.match(tracking, /onChange=\{\(event\) => changeOrderNumber\(event\.target\.value\)\}/);
});

test("editing the account address clears its stale error and saved notice", () => {
  const account = read("components/public-shop-account.tsx");
  assert.match(account, /const changeAddress =/);
  assert.match(account, /delete next\[key\]/);
  assert.match(account, /onChange=\{\(event\) => changeAddress\(key, event\.target\.value\)\}/);
  assert.match(account, /changeAddress\("country"/);
});

test("editing a checkout field clears its stale validation error", () => {
  const checkout = read("components/public-shop-checkout.tsx");
  assert.match(checkout, /const set = \(field: keyof PublicCheckoutValues, value: string\)/);
  assert.match(checkout, /delete next\[field\]/);
  assert.match(checkout, /onChange=\{\(event\) => set\(name, event\.target\.value\)\}/);
  assert.match(checkout, /set\("country", event\.target\.value\)/);
});

test("editing the coupon code clears its stale result and discount", () => {
  const checkout = read("components/public-shop-checkout.tsx");
  assert.match(
    checkout,
    /normalizeCouponCode\(event\.target\.value\) !==\s+normalizeCouponCode\(appliedCoupon\)/,
  );
  assert.match(checkout, /setAppliedCoupon\(""\)/);
});

test("editing a review field clears the stale error list and notice", () => {
  const reviews = read("components/public-shop-reviews.tsx");
  assert.match(reviews, /function clearStaleFeedback\(field: "rating" \| "authorName" \| "text"\)/);
  assert.match(reviews, /setErrors\(\[\]\)/);
  assert.match(reviews, /setNotice\(""\)/);
  assert.match(reviews, /clearStaleFeedback\("rating"\)/);
  assert.match(reviews, /clearStaleFeedback\("authorName"\)/);
  assert.match(reviews, /clearStaleFeedback\("text"\)/);
});

test("editing a launch notice field clears the stale error list and message", () => {
  const notice = read("components/public-shop-launch-notice.tsx");
  assert.match(notice, /function clearStaleFeedback\(field\?: "email" \| "consent"\)/);
  assert.match(notice, /setErrors\(\[\]\)/);
  assert.match(notice, /setMessage\(""\)/);
  assert.match(notice, /clearStaleFeedback\("email"\)/);
  assert.match(notice, /clearStaleFeedback\(\)/);
  assert.match(notice, /clearStaleFeedback\("consent"\)/);
});

test("Escape in catalogue search clears only the search term", () => {
  const catalog = read("components/public-shop-catalog.tsx");
  assert.match(catalog, /aria-keyshortcuts="\/ Escape"/);
  assert.match(catalog, /event\.key !== "Escape" \|\| query === ""/);
  assert.match(catalog, /event\.preventDefault\(\);\s*\n\s*change\(\{ query: "" \}\);/);
});

test("shop form fields hint the mobile keyboard enter key", () => {
  const tracking = read("components/public-shop-tracking.tsx");
  assert.match(tracking, /enterKeyHint="search"/);
  const checkout = read("components/public-shop-checkout.tsx");
  assert.match(checkout, /enterKeyHint="done"/);
  assert.match(checkout, /enterKeyHint="next"/);
  const account = read("components/public-shop-account.tsx");
  assert.match(account, /autoComplete="current-password" enterKeyHint="done"/);
  assert.match(account, /autoComplete="new-password" enterKeyHint="done"/);
  assert.match(account, /enterKeyHint="next"/);
  assert.match(read("components/public-shop-launch-notice.tsx"), /enterKeyHint="next"/);
  assert.match(read("components/public-shop-reviews.tsx"), /enterKeyHint="next"/);
});

test("code and e-mail fields disable mobile autocorrect and capitalisation", () => {
  const checkout = read("components/public-shop-checkout.tsx");
  // Coupon codes are typed in capitals without autocorrect rewriting them.
  assert.match(checkout, /autoCapitalize="characters"\s*\n\s*autoCorrect="off"\s*\n\s*spellCheck=\{false\}/);
  // The checkout e-mail field opts into the same protection via code: true.
  assert.match(checkout, /autoCapitalize=\{options\.code \? "none" : undefined\}/);
  assert.match(checkout, /autoCorrect=\{options\.code \? "off" : undefined\}/);
  assert.match(checkout, /spellCheck=\{options\.code \? false : undefined\}/);
  assert.match(checkout, /autoComplete: "email",\s*\n\s*code: true,/);
  const tracking = read("components/public-shop-tracking.tsx");
  assert.match(tracking, /autoCapitalize="characters"\s*\n\s*autoCorrect="off"\s*\n\s*spellCheck=\{false\}/);
  const account = read("components/public-shop-account.tsx");
  assert.equal(
    account.match(/autoCapitalize="none"\s*\n\s*autoCorrect="off"\s*\n\s*spellCheck=\{false\}/g)?.length,
    2,
  );
  assert.match(
    read("components/public-shop-launch-notice.tsx"),
    /autoCapitalize="none"\s*\n\s*autoCorrect="off"\s*\n\s*spellCheck=\{false\}/,
  );
});

test("saved address postal code uses the numeric mobile keyboard like checkout", () => {
  const account = read("components/public-shop-account.tsx");
  assert.match(account, /inputMode=\{options\.inputMode\}/);
  assert.match(account, /maxLength=\{options\.maxLength\}/);
  assert.match(
    account,
    /addressField\("postalCode", "PSČ", "postal-code", \{ inputMode: "numeric", maxLength: 6 \}\)/,
  );
});

test("account and launch-notice e-mail fields use the e-mail mobile keyboard", () => {
  const account = read("components/public-shop-account.tsx");
  assert.equal(account.match(/type="email"\s*\n\s*inputMode="email"/g)?.length, 2);
  assert.match(
    read("components/public-shop-launch-notice.tsx"),
    /type="email"\s*\n\s*inputMode="email"/,
  );
});

test("account form fields carry name attributes for password managers and autofill", () => {
  const account = read("components/public-shop-account.tsx");
  assert.equal(account.match(/name="email"/g)?.length, 2);
  assert.equal(account.match(/name="password"/g)?.length, 2);
  assert.match(account, /<input name="name" autoComplete="name"/);
  assert.match(account, /id=\{`konto-adresa-\$\{key\}`\}\s*\n\s*name=\{key\}/);
});

test("checkout form fields carry name attributes for autofill", () => {
  const checkout = read("components/public-shop-checkout.tsx");
  assert.match(checkout, /id=\{`checkout-\$\{name\}`\}\s*\n\s*name=\{name\}/);
  assert.match(checkout, /id="checkout-coupon"\s*\n\s*name="coupon"/);
  assert.match(checkout, /id="checkout-country"\s*\n\s*name="country"/);
});
