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

test("shop hero, cards and sticky mobile bar use the Psipedia design", () => {
  const page = read("app/obchod/page.tsx");
  assert.match(page, /styles\.hero/, "catalogue has a hero block");
  assert.match(page, /heroBadges/, "hero lists truthful badges");
  assert.match(page, /Predaj zatiaľ nie je spustený/, "hero keeps the not-launched note");

  const shopCssText = read("app/obchod/obchod.module.css");
  assert.match(shopCssText, /\.hero \{[^}]*linear-gradient\([^)]*var\(--forest/);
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

test("gentle animations and feedback respect reduced motion", () => {
  const cart = read("components/public-shop-cart.tsx");
  assert.match(cart, /styles\.addedFeedback/);
  assert.match(cart, /styles\.addButtonAdded/);
  assert.match(cart, /role="status"/);
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(cartCss, /@keyframes addedFeedbackIn/);
  assert.match(cartCss, /@keyframes addButtonPulse/);
  assert.match(
    cartCss,
    /\.addBox button:hover:not\(:disabled\) \{[^}]*transform: translateY\(-1px\)/,
  );
  assert.match(cartCss, /\.addBox button:active:not\(:disabled\)/);

  const favorites = read("components/public-shop-favorites.tsx");
  assert.match(favorites, /styles\.heartIcon/);
  const favoritesCss = read("components/public-shop-favorites.module.css");
  assert.match(favoritesCss, /@keyframes heartPop/);
  assert.match(
    favoritesCss,
    /\.heart\[aria-pressed="true"\] \.heartIcon \{[^}]*animation: heartPop/,
  );
  assert.match(favoritesCss, /\.heart:hover \{[^}]*transform: translateY\(-1px\)/);

  const buttonCssFiles = [
    "components/public-shop-cart.module.css",
    "components/public-shop-catalog.module.css",
    "components/public-shop-checkout.module.css",
    "components/public-shop-account.module.css",
    "components/public-shop-favorites.module.css",
    "components/public-shop-footer.module.css",
    "components/public-shop-reviews.module.css",
    "components/public-shop-launch-notice.module.css",
    "components/public-shop-tracking.module.css",
    "app/obchod/obchod.module.css",
  ];
  for (const file of buttonCssFiles) {
    const css = read(file);
    assert.match(css, /transition:/, `${file} has button transitions`);
    assert.match(css, /:hover \{[^}]*transform: translateY\(-1px\)/, `${file} hover lift`);
    assert.match(css, /:active/, `${file} active feedback`);
    assert.match(
      css,
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*transition: none/,
      `${file} reduced motion disables transitions`,
    );
    assert.match(
      css,
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*transform: none/,
      `${file} reduced motion disables transforms`,
    );
  }
  assert.match(cartCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation: none/);
  assert.match(favoritesCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation: none/);
});

test("shared SVG icons and empty states use the Psipedia design", () => {
  const icons = read("components/public-shop-icons.tsx");
  for (const name of ["cart", "heart", "truck", "returns", "paw", "search", "package"]) {
    assert.match(icons, new RegExp(`\\b${name}:`), `icon ${name} exists`);
  }
  assert.match(icons, /<svg/);
  assert.match(icons, /aria-hidden="true"/);
  assert.match(icons, /stroke="currentColor"/);
  assert.doesNotMatch(icons, /♥|♡|🛒|🚚/);

  const favorites = read("components/public-shop-favorites.tsx");
  assert.match(favorites, /<PublicShopIcon name="heart" filled=\{active\} \/>/);
  assert.doesNotMatch(favorites, /♥|♡/);

  const cart = read("components/public-shop-cart.tsx");
  assert.match(cart, /<PublicShopIcon name="cart" \/>/);
  assert.match(cart, /styles\.cartCount/);
  const cartCss = read("components/public-shop-cart.module.css");
  assert.match(cartCss, /\.cartCount \{[^}]*border-radius: 999px/);
  assert.match(cartCss, /\.cartCount \{[^}]*background: var\(--coral-dark/);

  for (const component of [
    "components/public-shop-trust.tsx",
    "components/public-shop-footer.tsx",
  ]) {
    const source = read(component);
    assert.match(source, /"\/obchod\/doprava-a-platba": "truck"/);
    assert.match(source, /"\/obchod\/vratenie-tovaru": "returns"/);
  }

  const notice = read("components/public-shop-notice.tsx");
  assert.match(notice, /"cart-empty": "cart"/);
  assert.match(notice, /"catalog-empty": "paw"/);
  assert.match(notice, /styles\.iconBadge/);
  const noticeCss = read("components/public-shop-notice.module.css");
  assert.match(noticeCss, /\.iconBadge \{[^}]*border-radius: 999px/);
  assert.match(noticeCss, /\.notice \{[^}]*text-align: center/);
  assert.match(noticeCss, /prefers-reduced-motion/);

  const catalog = read("components/public-shop-catalog.tsx");
  assert.match(catalog, /styles\.emptyState/);
  assert.match(catalog, /<PublicShopIcon name="search" \/>/);
  const catalogCss = read("components/public-shop-catalog.module.css");
  assert.match(catalogCss, /\.emptyState \{[^}]*border-radius: 16px/);
  assert.match(catalogCss, /\.emptyIcon \{[^}]*background: var\(--sage-light/);

  const account = read("components/public-shop-account.tsx");
  assert.match(account, /<PublicShopIcon name="package" \/>/);
  assert.match(account, /<PublicShopIcon name="heart" \/>/);
  assert.match(account, /styles\.emptyAction/);
  const accountCss = read("components/public-shop-account.module.css");
  assert.match(accountCss, /\.emptyState \{[^}]*border: 1px dashed/);
  assert.match(accountCss, /\.emptyAction \{[^}]*min-height: 44px/);
  assert.match(accountCss, /prefers-reduced-motion/);
});

test("typografia, medzery a kontrast obchodu aj adminu sú jednotné", () => {
  const adminCss = [
    "app/admin/eshop/eshop-admin.module.css",
    ...readdirSync(new URL("components", root))
      .filter((name) => name.startsWith("admin-shop-") && name.endsWith(".module.css"))
      .map((name) => `components/${name}`),
  ];
  for (const path of [...shopCss, ...adminCss]) {
    const css = read(path);
    // Žiadne príliš malé písmo ani rozptýlené veľkosti mimo stupnice.
    assert.doesNotMatch(css, /font-size: (?:9|10|11)px/, path);
    assert.doesNotMatch(css, /font-size: 0\.(?:66|82|92)rem/, path);
    // Jednotné riadkovanie: text 1.5/1.55, nadpisy 1.15–1.35.
    assert.doesNotMatch(css, /line-height: 1\.(?:28|3|45|6|65);/, path);
    // Slabý kontrast #758176 (4,0:1) sa nemá vrátiť; muted má 6,0:1.
    assert.doesNotMatch(css, /#758176/i, path);
  }
  for (const path of shopCss) {
    const css = read(path);
    // Medzery sekcií v px na 4px mriežke, nie v rem.
    assert.doesNotMatch(css, /margin: [^;]*rem/, path);
    assert.doesNotMatch(css, /margin: 18px/, path);
  }
});
