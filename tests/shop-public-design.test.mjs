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

// Verejný obchod používa prémiové tokeny verejného webu
// (app/premium-foundation.css), nie staršiu admin paletu z globals.css.
const offBrand = [
  "#166534",
  "#14532d",
  "#174b38",
  "#0f392a",
  "#f8f4eb",
  "#fffdf8",
  "#b94732",
  "#f47757",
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
    assert.match(css, /var\(--forest\)/, `${path} should use the forest token`);
    assert.match(css, /var\(--muted\)/, `${path} should use the muted token`);
  }
});

test("public shop fonts come from the Psipedia website", () => {
  const foundation = read("app/premium-foundation.css");
  assert.match(foundation, /--forest: #174d3a;/);
  assert.match(foundation, /--cream: #f7f2e9;/);
  assert.match(foundation, /--paper: #fffdf9;/);
  assert.match(foundation, /--coral: #b44939;/);
  const shop = read("app/obchod/obchod.module.css");
  assert.match(shop, /\.page \{[^}]*font-family: var\(\s*--ps-font-body,\s*"Psipedia Inter"/);
  assert.match(
    shop,
    /\.page :is\(h1, h2, h3\) \{[^}]*font-family: var\(--ps-font-heading, "Psipedia Newsreader"/,
  );
  assert.match(
    shop,
    /\.cardTitle \{[^}]*font-family: var\(--ps-font-heading, "Psipedia Newsreader"/,
  );
  assert.match(
    read("components/public-shop-catalog.module.css"),
    /\.cardTitle \{[^}]*Psipedia Newsreader/,
  );
  assert.match(
    read("components/public-shop-recently-viewed.module.css"),
    /\.title \{[^}]*Psipedia Newsreader/,
  );
  assert.match(
    read("components/public-shop-content-block.module.css"),
    /\.block h2 \{[^}]*Psipedia Newsreader/,
  );
});

test("card and control radii are unified", () => {
  for (const path of shopCss) {
    const css = read(path);
    assert.doesNotMatch(css, /border-radius:\s*10px/, `${path} has a stray 10px radius`);
    assert.doesNotMatch(css, /border-radius:\s*0\.(5|75)rem/, `${path} mixes rem radii`);
  }
});

test("shop hero, cards and sticky mobile bar use the Psipedia design", () => {
  const page = read("app/obchod/page.tsx");
  const hero = read("components/public-shop-catalog.tsx");
  assert.match(page, /<PublicShopHero featured=\{products\[0\]\} \/>/);
  assert.match(hero, /heroBadges/, "hero lists truthful badges");
  assert.match(hero, /Predaj zatiaľ nie je spustený/, "hero keeps the not-launched note");
  assert.match(hero, /src=\{featured.image\}/, "hero uses the real supplier image");
  assert.match(
    read("tests/fixtures/private-shop-ui/main.tsx"),
    /<PublicShopHero featured=\{publicProducts\[0\]\} \/>/,
  );

  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(shopCssText, /\.hero \{[^}]*linear-gradient\(135deg, var\(--forest\)/);
  assert.match(shopCssText, /\.hero:has\(\.heroProduct\) \{[^}]*grid-template-columns:/);
  assert.match(shopCssText, /\.card:hover/);
  assert.match(shopCssText, /box-shadow: var\(--shadow-sm/);
  assert.match(shopCssText, /\.categoryBadge \{[^}]*border-radius: 999px/);
  assert.match(shopCssText, /\.price \{[^}]*font-weight: 800/);
  assert.match(
    shopCssText,
    /@media \(max-width: 640px\) \{[\s\S]*\.stickyBar \{[^}]*position: sticky/,
    "sticky add-to-cart bar is mobile only",
  );
  assert.match(shopCssText, /prefers-reduced-motion/);

  const catalogCss = read("components/public-shop-catalog.module.css");
  assert.match(catalogCss, /\.card:hover/);
  assert.match(catalogCss, /\.categoryBadge/);
  assert.match(catalogCss, /\.price \{[^}]*font-weight: 800/);

  const detail = read("app/obchod/[slug]/page.tsx");
  assert.match(detail, /styles\.stickyBar/);
  assert.match(detail, /href="#pridat-do-kosika"/);
  assert.match(detail, /id="pridat-do-kosika"/);
});

test("cart and checkout use purchase steps, cards and a highlighted summary", () => {
  const steps = read("components/public-shop-steps.tsx");
  assert.match(steps, /"Košík", "Doprava", "Kontrola"/);
  assert.match(steps, /aria-label="Kroky nákupu"/);
  assert.match(steps, /aria-current=\{state === "current" \? "step" : undefined\}/);

  const cartPage = read("app/obchod/kosik/page.tsx");
  assert.match(cartPage, /<PublicShopSteps current=\{1\} \/>/);
  const checkoutPage = read("app/obchod/pokladna/page.tsx");
  assert.match(checkoutPage, /<PublicShopSteps current=\{2\} \/>/);

  const stepsCss = read("components/public-shop-steps.module.css");
  assert.match(stepsCss, /\.current \.marker \{[^}]*background: var\(--forest/);
  assert.match(stepsCss, /@media \(max-width: 640px\)/);

  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(cartCss, /\.item \{[^}]*border-radius: 16px/);
  assert.match(cartCss, /\.item \{[^}]*box-shadow: var\(--shadow-sm/);
  assert.match(cartCss, /\.priceOverview \{[^}]*background: var\(--sage-light/);
  assert.match(cartCss, /\.totalLine:last-child \{[^}]*font-weight: 800/);
  assert.match(cartCss, /\.primaryLink \{[^}]*background: var\(--forest/);
  assert.match(cartCss, /@media \(max-width: 640px\) \{[\s\S]*\.primaryLink/);

  const checkoutCss = read("components/public-shop-checkout.module.css");
  assert.match(checkoutCss, /\.card,[^}]*\.summaryCard \{[^}]*border-radius: 16px/);
  assert.match(checkoutCss, /\.summaryCard \{[^}]*background: var\(--sage-light/);
  assert.match(checkoutCss, /\.shippingOption:has\(input:checked\)/);
  assert.match(checkoutCss, /\.primary,[^}]*\.coupon button \{[^}]*border-radius: 12px/);
  assert.match(
    checkoutCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.fields \{[^}]*grid-template-columns: 1fr/,
  );
  assert.doesNotMatch(checkoutCss, /#f59e0b|#fffbeb/, "notice uses Psipedia tokens");
});

test("account, info pages and shop footer use cards in the Psipedia design", () => {
  const accountCss = read("components/public-shop-account.module.css");
  assert.match(accountCss, /\.account > section \{[^}]*border-radius: 16px/);
  assert.match(accountCss, /\.account > section \{[^}]*box-shadow: var\(--shadow-sm/);
  assert.match(accountCss, /\.sections a \{[^}]*border-radius: 999px/);
  assert.match(accountCss, /\.account button \{[^}]*background: var\(--forest/);
  assert.match(
    accountCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.forms \{[^}]*grid-template-columns: 1fr/,
  );

  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(shopCssText, /\.infoCard \{[^}]*border-radius: 16px/);
  assert.match(shopCssText, /\.infoCard h2 \{[^}]*color: var\(--forest/);
  assert.match(shopCssText, /\.backLink \{[^}]*border-radius: 999px/);
  assert.match(shopCssText, /\.pageTitle \{[^}]*color: var\(--ink/);

  const infoPage = read("components/public-shop-info-page.tsx");
  assert.match(infoPage, /styles\.infoCard/);
  assert.match(infoPage, /styles\.backLink/);

  const footerCss = read("components/public-shop-footer.module.css");
  assert.match(footerCss, /\.footer \{[^}]*border-radius: 16px/);
  assert.match(footerCss, /\.footer \{[^}]*background: var\(--sage-light/);
  assert.match(footerCss, /\.links a \{[^}]*border-radius: 999px/);
  assert.match(footerCss, /@media \(max-width: 640px\)/);
  // Hlavička a pätička obchodu: značka v Newsreader, bez duplicitného CSS.
  assert.match(footerCss, /\.brandName \{[^}]*Psipedia Newsreader/);
  assert.match(footerCss, /\.brandEyebrow \{[^}]*color: var\(--coral/);
  assert.equal(footerCss.match(/^\.mobileNav \{/gm).length, 1);
  const footer = read("components/public-shop-footer.tsx");
  assert.match(footer, /Obchod Psipedia\.sk/);
  assert.match(shopCssText, /\.heroActions a:focus-visible/);
  assert.match(shopCssText, /\.heroProduct span \{[^}]*Psipedia Newsreader/);
});

test("product detail uses gallery, variant pills and unified sections", () => {
  const detail = read("app/obchod/[slug]/page.tsx");
  assert.match(detail, /styles\.detailLayout/);
  assert.match(detail, /styles\.detailSummary/);
  assert.match(detail, /styles\.gallery/);
  assert.match(detail, /styles\.relatedSection/);
  assert.match(detail, /styles\.cardActions/);

  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(shopCssText, /\.detailLayout \{[^}]*grid-template-columns:/);
  assert.match(shopCssText, /\.detailSummary \{[^}]*border-radius: 16px/);
  assert.match(shopCssText, /\.gallery img:first-child \{[^}]*grid-column: 1 \/ -1/);
  assert.match(
    shopCssText,
    /@media \(max-width: 820px\) \{[\s\S]*\.detailLayout \{[^}]*grid-template-columns: 1fr/,
    "detail stacks on mobile",
  );

  const cart = read("components/public-shop-cart.tsx");
  assert.match(cart, /styles\.variantPills/);
  assert.match(cart, /type="radio"/);
  assert.match(cart, /personalizationPreview/);
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(cartCss, /\.variantPill span \{[^}]*border-radius: 999px/);
  assert.match(cartCss, /\.variantPill input:checked \+ span \{[^}]*background: var\(--forest/);
  assert.match(cartCss, /\.variantPill input:focus-visible \+ span/);

  const reviewsCss = read("components/public-shop-reviews.module.css");
  assert.match(reviewsCss, /\.reviews \{[^}]*border-radius: 16px/);
  assert.match(reviewsCss, /\.ratingOption:has\(input:checked\)/);
  const sizeCss = read("components/public-shop-size-guide.module.css");
  assert.match(sizeCss, /\.section \{[^}]*border-radius: 16px/);
  assert.match(sizeCss, /\.section \{[^}]*overflow-x: auto/);
});

test("shop block on home and articles is a Psipedia hero card behind the gate", () => {
  const block = read("components/public-shop-content-block.tsx");
  assert.match(block, /isPublicShopGateOpen\(\)/);
  assert.match(block, /shouldShowShopBlock/);
  assert.match(block, /return null/);
  assert.match(block, /styles\.text/);

  const css = read("components/public-shop-content-block.module.css");
  assert.match(css, /\.block \{[^}]*border-radius: 24px/);
  assert.match(css, /\.block \{[^}]*linear-gradient\(135deg, var\(--forest/);
  assert.match(css, /\.block \{[^}]*color: var\(--cream/);
  assert.match(css, /\.block \{[^}]*box-shadow: var\(--shadow-lg/);
  assert.match(css, /\.eyebrow \{[^}]*color: var\(--sage/);
  assert.match(css, /\.action \{[^}]*background: var\(--cream/);
  assert.match(css, /\.action \{[^}]*min-height: 44px/);
  assert.match(css, /\.related \{[^}]*border-radius: 16px/);
  assert.match(css, /\.related li \{[^}]*background: var\(--sage-light/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test("approved mobile mockup: dark hero, two-column cards, bottom navigation", () => {
  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(shopCssText, /\.hero \{[^}]*border-radius: 24px/);
  assert.match(shopCssText, /\.hero \{[^}]*color: var\(--cream\)/);
  assert.match(shopCssText, /\.heroEyebrow \{[^}]*color: var\(--gold\)/);
  assert.match(
    shopCssText,
    /@media \(max-width: 640px\) \{[\s\S]*\.grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  const catalogCss = read("components/public-shop-catalog.module.css");
  assert.match(catalogCss, /\.card \{[^}]*border-radius: 16px/);
  assert.match(catalogCss, /\.card \{[^}]*background: var\(--paper\)/);
  assert.match(
    catalogCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  const footer = read("components/public-shop-footer.tsx");
  assert.match(footer, /Mobilná navigácia obchodu/);
  for (const href of ["/", "/obchod", "/obchod/kosik", "/obchod/konto"]) {
    assert.ok(footer.includes(`href="${href}"`), `mobile nav links to ${href}`);
  }
  const footerCss = read("components/public-shop-footer.module.css");
  assert.match(footerCss, /\.mobileNav \{[^}]*display: none/);
  assert.match(
    footerCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.mobileNav \{[^}]*position: fixed/,
  );
  // Admin náhľad/správa používa ten istý schválený dizajn.
  const adminCss = read("components/admin-shop-storefront-preview.module.css");
  assert.match(adminCss, /\.hero \{[^}]*linear-gradient\(135deg, var\(--forest\)/);
  assert.match(adminCss, /\.hero \{[^}]*border-radius: 24px/);
  assert.match(adminCss, /\.card \{[^}]*border-radius: 16px/);
  assert.match(adminCss, /\.cardBody h3 \{[^}]*Psipedia Newsreader/);
  assert.match(
    adminCss,
    /@media \(max-width: 680px\) \{[\s\S]*\.grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  const adminPreview = read("components/admin-real-shop-preview.tsx");
  assert.match(adminPreview, /Mobilná navigácia obchodu/);
  assert.match(adminPreview, /quickNav\.bar/);
  assert.match(adminPreview, /mobile-quick-navigation\.module\.css/);
  assert.doesNotMatch(adminPreview, /aria-label="Kategórie produktov"/);
  const quickCss = read("components/mobile-quick-navigation.module.css");
  assert.match(quickCss, /\.bar \{[\s\S]*position: fixed/);
});

test("detail, košík a pokladňa: lepkavé akcie nad mobilnou navigáciou", () => {
  const shopCssText = read("app/obchod/obchod.module.css");
  // Lepkavá lišta detailu nesmie byť prekrytá spodnou mobilnou navigáciou.
  assert.match(
    shopCssText,
    /\.stickyBar \{[^}]*bottom: calc\(88px \+ env\(safe-area-inset-bottom, 0px\)\)/,
  );
  // Kompaktnejšie karty v mobilných 2 stĺpcoch (aj súvisiace produkty).
  assert.match(
    shopCssText,
    /@media \(max-width: 640px\) \{[\s\S]*\.cardBody \{[^}]*padding: 10px 12px 12px/,
  );
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(
    cartCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.actions \{[^}]*position: sticky;[^}]*bottom: calc\(88px/,
  );
  const checkoutCss = read("components/public-shop-checkout.module.css");
  assert.match(
    checkoutCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.primary \{[^}]*position: sticky;[^}]*bottom: calc\(88px/,
  );
});

test("konto a informačné stránky: schválený mobilný dizajn", () => {
  const accountCss = read("components/public-shop-account.module.css");
  // Sekcie konta ako posúvateľné pilulky, obľúbené v mobilných 2 stĺpcoch.
  assert.match(
    accountCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.sections \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto/,
  );
  assert.match(
    accountCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.favorites \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    accountCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.favorites a \{[^}]*Psipedia Newsreader/,
  );
  assert.match(
    accountCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.field input,[\s\S]*max-width: none/,
  );
  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(
    shopCssText,
    /@media \(max-width: 640px\) \{[\s\S]*\.pageTitle \{[^}]*font-size: 1\.7rem/,
  );
  assert.match(
    shopCssText,
    /@media \(max-width: 640px\) \{[\s\S]*\.infoCard \{[^}]*margin-block: 12px;[^}]*padding: 16px/,
  );
  const footerCss = read("components/public-shop-footer.module.css");
  assert.match(
    footerCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.links \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  // Spodná mobilná navigácia zostáva a pätička má nad ňou miesto.
  assert.match(
    footerCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.footer \{[^}]*margin-bottom: 76px/,
  );
});

test("shop empty and loading states use the approved mobile design", () => {
  const loading = read("app/obchod/loading.tsx");
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /role="status"/);
  const loadingCss = read("app/obchod/loading.module.css");
  assert.match(loadingCss, /var\(--cream\)/);
  assert.match(loadingCss, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(loadingCss, /prefers-reduced-motion/);
  for (const path of [
    "components/public-shop-notice.module.css",
    "components/public-shop-catalog.module.css",
    "components/public-shop-account.module.css",
  ]) {
    const css = read(path);
    assert.match(css, /border-radius: 16px/, `${path} empty state radius`);
    assert.match(css, /@media \(max-width: 640px\)/, `${path} mobile empty state`);
  }
  assert.match(read("components/public-shop-account.tsx"), /styles\.empty/);
  assert.match(read("components/public-shop-catalog.tsx"), /styles\.empty/);
});

test("catalogue search and filters use the approved mobile design", () => {
  const catalog = read("components/public-shop-catalog.tsx");
  assert.match(catalog, /styles\.searchClear/);
  assert.match(catalog, /aria-label="Vymazať hľadaný výraz"/);
  assert.match(catalog, /styles\.activeFilters/);
  assert.match(catalog, /aria-label="Aktívne filtre"/);
  assert.match(catalog, /enterKeyHint="search"/);
  const css = read("components/public-shop-catalog.module.css");
  assert.match(css, /\.controls \{[^}]*border-radius: 16px;[^}]*background: var\(--paper\)/);
  assert.match(css, /\.field input,[\s\S]*?border-radius: 12px;[\s\S]*?background: var\(--cream\)/);
  assert.match(
    css,
    /\.activeFilters button \{[^}]*border-radius: 999px;[^}]*background: var\(--sage-light\)/,
  );
  // Na mobile 16px písmo v poliach bráni automatickému priblíženiu iOS.
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*\.field input,[\s\S]*font-size: 16px/);
});

test("product detail gallery, variants and personalization use the approved mobile design", () => {
  const shopCss = read("app/obchod/obchod.module.css");
  assert.match(
    shopCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.gallery \{[^}]*order: 1;[^}]*overflow-x: auto;[^}]*scroll-snap-type: x mandatory/,
  );
  assert.match(
    shopCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.detailSummary \{[^}]*order: 2;[^}]*border-radius: 16px;[^}]*background: var\(--paper\)/,
  );
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(
    cartCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.variantPill \{[^}]*flex: 1 1 calc\(50% - 4px\)/,
  );
  assert.match(
    cartCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.addBox input \{[^}]*border-radius: 12px;[^}]*background: var\(--cream\);[^}]*font-size: 16px/,
  );
  assert.match(cartCss, /\.personalizationPreview \{[^}]*Psipedia Newsreader/);
});

test("cart and checkout forms and summary use the approved mobile design", () => {
  const checkoutCss = read("components/public-shop-checkout.module.css");
  assert.match(
    checkoutCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.fields input,[\s\S]*border-radius: 12px;[^}]*background: var\(--cream\);[^}]*font-size: 16px/,
  );
  assert.match(checkoutCss, /\.summaryCard \{\s*background: var\(--sage-light\)/);
  assert.match(checkoutCss, /\.totalLine \{[^}]*Psipedia Newsreader[^}]*color: var\(--forest\)/);
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(
    cartCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.itemBody input,[\s\S]*border-radius: 12px;[^}]*background: var\(--cream\);[^}]*font-size: 16px/,
  );
  assert.match(cartCss, /\.priceOverview \{\s*background: var\(--sage-light\)/);
});

test("account and info pages use the approved design on desktop too", () => {
  const accountCss = read("components/public-shop-account.module.css");
  assert.match(accountCss, /\.account h2 \{[^}]*Psipedia Newsreader/);
  assert.match(
    accountCss,
    /\.field input,[\s\S]*?border-radius: 12px;[\s\S]*?background: var\(--cream\)/,
  );
  assert.match(accountCss, /\.account button \{[^}]*border-radius: 999px/);
  assert.match(
    accountCss,
    /\.favorites \{[^}]*grid-template-columns: repeat\(auto-fill, minmax\(15rem, 1fr\)\)/,
  );
  assert.match(
    accountCss,
    /\.favorites li \{[^}]*border-radius: 16px;[^}]*background: var\(--paper\)/,
  );
  const shopCss = read("app/obchod/obchod.module.css");
  assert.match(shopCss, /\.pageTitle \{[^}]*Psipedia Newsreader/);
  assert.match(shopCss, /\.infoCard h2 \{[^}]*Psipedia Newsreader/);
});

test("catalog categories use the approved design on desktop and mobile", () => {
  const shopCss = read("app/obchod/obchod.module.css");
  assert.match(
    shopCss,
    /\.categoryHeader \{[^}]*border-radius: 24px;[^}]*linear-gradient\(135deg, var\(--forest\) 0%, var\(--forest-dark\) 100%\)[^}]*color: var\(--cream\)/,
  );
  assert.match(shopCss, /\.categoryEyebrow \{[^}]*color: var\(--gold\)/);
  assert.match(shopCss, /\.categoryHeader h1 \{[^}]*Psipedia Newsreader/);
  assert.match(
    shopCss,
    /\.categoryCount \{[^}]*border-radius: 999px;[^}]*background: var\(--cream\)/,
  );
  assert.match(
    shopCss,
    /\.categoryLinks a \{[^}]*border-radius: 999px;[^}]*background: var\(--paper\)/,
  );
  assert.match(
    shopCss,
    /@media \(max-width: 640px\) \{[\s\S]*\.categoryHeader \{\s*border-radius: 16px;/,
  );
  const categoryPage = read("app/obchod/kategoria/[id]/page.tsx");
  assert.match(categoryPage, /styles\.categoryHeader/);
  assert.match(categoryPage, /Kategória obchodu/);
});

test("overall design audit: only Psipedia palette, radii scale and heading font", () => {
  const allowed = new Set([
    "#174d3a",
    "#102f26",
    "#17352b",
    "#52665d",
    "#dce8d8",
    "#edf3e9",
    "#f7f2e9",
    "#fffdf9",
    "#dfe3d9",
    "#b44939",
    "#e8b64c",
    "#badde0",
    "#b91c1c",
    "#fdecec",
    "#8a5a00",
    "#fff6e0",
  ]);
  const radii = new Set(["8px", "12px", "16px", "24px", "999px"]);
  for (const path of shopCss) {
    const css = read(path).toLowerCase();
    for (const hex of css.match(/#[0-9a-f]{6}\b/g) ?? []) {
      assert.ok(allowed.has(hex), `${path} uses off-palette ${hex}`);
    }
    for (const radius of css.match(/border-radius: ([0-9]+px)/g) ?? []) {
      const value = radius.replace("border-radius: ", "");
      assert.ok(radii.has(value), `${path} uses off-scale radius ${value}`);
    }
    for (const family of css.match(/font-family: [^;]+/g) ?? []) {
      assert.match(
        family,
        /psipedia (inter|newsreader)|--ps-font-|inherit/,
        `${path} uses foreign font: ${family}`,
      );
    }
  }
});

test("product detail desktop and recently viewed use the approved design", () => {
  const shopCss = read("app/obchod/obchod.module.css");
  assert.match(shopCss, /\.detailTitle \{[^}]*Psipedia Newsreader/);
  assert.match(shopCss, /\.sectionTitle \{[^}]*Psipedia Newsreader/);
  assert.match(
    shopCss,
    /@media \(min-width: 821px\) \{[\s\S]*\.detailSummary \{\s*position: sticky;[^}]*border-radius: 24px;/,
  );
  assert.match(
    shopCss,
    /@media \(min-width: 821px\) \{[\s\S]*\.gallery img:first-child \{\s*border-radius: 24px;/,
  );
  const recentCss = read("components/public-shop-recently-viewed.module.css");
  assert.match(recentCss, /\.header h2 \{[^}]*Psipedia Newsreader/);
  assert.match(
    recentCss,
    /\.category \{[^}]*border-radius: 999px;[^}]*background: var\(--sage-light\);[^}]*color: var\(--forest\)/,
  );
  assert.match(
    recentCss,
    /@media \(min-width: 821px\) \{[\s\S]*\.section \{\s*padding: 24px;\s*border-radius: 24px;/,
  );
  const recent = read("components/public-shop-recently-viewed.tsx");
  assert.match(recent, /styles\.category\}>\{product\.category\}/);
});

test("cart and checkout desktop use the approved design", () => {
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(
    cartCss,
    /@media \(min-width: 961px\) \{[\s\S]*grid-template-areas:\s*"items overview"\s*"items actions";/,
  );
  assert.match(
    cartCss,
    /@media \(min-width: 961px\) \{[\s\S]*\.priceOverview \{[^}]*position: sticky;[^}]*border-radius: 24px;/,
  );
  assert.match(
    cartCss,
    /@media \(min-width: 961px\) \{[\s\S]*\.itemBody > a \{[^}]*Psipedia Newsreader/,
  );
  const checkoutCss = read("components/public-shop-checkout.module.css");
  assert.match(
    checkoutCss,
    /@media \(min-width: 961px\) \{[\s\S]*"order summary"[\s\S]*"shipping primary"/,
  );
  assert.match(
    checkoutCss,
    /@media \(min-width: 961px\) \{[\s\S]*\.summaryCard \{[^}]*position: sticky;[^}]*border-radius: 24px;/,
  );
  assert.match(
    checkoutCss,
    /@media \(min-width: 961px\) \{[\s\S]*\.checkout input,[\s\S]*background: var\(--cream\);/,
  );
});

// The two preview surfaces must not regress to the pre-#1864 oval art or
// the obsolete mobile rule that hid the only visible category discovery row.
test("shop home keeps the compact editorial hero and visible mobile categories", () => {
  const adminStyle = read("components/admin-real-shop-preview.module.css");
  const publicStyle = read("app/obchod/obchod.module.css");
  const previewStyle = read("components/admin-shop-storefront-preview.module.css");
  for (const css of [adminStyle, publicStyle]) {
    assert.match(css, /\.editorialHeroPhoto \{[^}]*position: absolute;[^}]*linear-gradient/);
    assert.doesNotMatch(css, /\.editorialHeroPhoto \{[^}]*border-radius: 50%/);
  }
  assert.doesNotMatch(
    previewStyle,
    /\[aria-label="Nakupujte podľa kategórie"\]\s*\{[^}]*display:\s*none/,
  );
  assert.match(
    adminStyle,
    /\.categoryGrid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    adminStyle,
    /\.categoryGrid\[data-expanded="false"\] \.categoryCard:nth-child\(n \+ 5\)/,
  );
  assert.match(
    read("components/admin-real-shop-preview.tsx"),
    /aria-expanded=\{categoryCardsExpanded\}/,
  );
  assert.match(previewStyle, /\.store \.hero \{[^}]*min-height: 204px/);
});
