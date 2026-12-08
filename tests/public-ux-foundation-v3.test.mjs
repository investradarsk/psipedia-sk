import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("mobile menu height is viewport-aware and never feeds its own height into the sticky offset", () => {
  const header = source("components/site-header.tsx");
  const css = source("app/design-system.css");
  assert.match(header, /mastheadHeight \+ bandHeight \+ borderHeight/);
  assert.match(header, /--psipedia-mobile-menu-top/);
  assert.doesNotMatch(header, /Math\.ceil\(header\.getBoundingClientRect\(\)\.height\)/);
  assert.match(css, /100dvh - var\(--psipedia-mobile-menu-top/);
  assert.match(css, /safe-area-inset-bottom/);
});

test("shared mobile hero stays edge-to-edge without changing visual resolution or public search", () => {
  const hero = source("components/public-visual-system/unified-section-hero.module.css");
  const resolver = source("components/public-visual-system/unified-section-hero.tsx");
  assert.match(hero, /width: 100dvw/);
  assert.match(hero, /border-radius: 0/);
  assert.match(hero, /--ps-control-min-height/);
  assert.match(resolver, /visual\.imageUrl/);
  assert.match(resolver, /managedSearch\(searchSlot, config, activeShortcuts\)/);
});

test("mobile Partner entry and the full public navigation remain present", () => {
  const header = source("components/site-header.tsx");
  assert.match(header, /const partnerHref = partnerAuthenticated \? "\/partner" : "\/partner\/prihlasenie"/);
  assert.match(header, /data-partner-login-entry/);
  assert.match(header, /aria-label="Mobilná navigácia"/);
  assert.match(header, /menuReturnFocusRef\.current/);
});


test("approved mobile quick navigation has four public links and leaves private routes and home untouched", () => {
  const nav = source("components/mobile-quick-navigation.tsx");
  const css = source("components/mobile-quick-navigation.module.css");
  const header = source("components/site-header.tsx");
  for (const [href, label] of [["/plemena", "Plemená"], ["/adresar", "Služby pre psov"], ["/podujatia", "Podujatia"], ["/pomoc-psom", "Pomoc psom"]]) {
    assert.ok(nav.includes(`href: "${href}", label: "${label}"`));
  }
  assert.match(nav, /path === "\/"/);
  assert.match(nav, /"\/admin", "\/partner"/);
  assert.match(nav, /aria-current=\{active/);
  assert.match(header, /<MobileQuickNavigation pathname=\{pathname\} obscured=\{menuOpen \|\| searchOpen\}/);
  assert.match(css, /\.bar \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 620px\)/);
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /padding-bottom: calc\(var\(--ps-mobile-quick-nav-height\)/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\[aria-modal="true"\]/);
  assert.match(nav, /"\/mapa"/, "dedicated map retains its own bottom sheet");
  assert.doesNotMatch(source("components/map/map-public.module.css"), /var\(--ps-mobile-quick-nav-height/);
});

test("mobile article navigation hides only in the reading body and resets on route change", () => {
  const nav = source("components/mobile-quick-navigation.tsx");
  const css = source("components/mobile-quick-navigation.module.css");
  assert.match(nav, /<MobileQuickNavigationBar key=\{path\}/);
  assert.match(nav, /document\.querySelector[^\n]*data-article-reading-end/);
  assert.match(nav, /direction > 0[^\n]*setReadingHidden\(true\)/);
  assert.match(nav, /direction < 0[^\n]*setReadingHidden\(false\)/);
  assert.match(nav, /data-reading-hidden=\{readingHidden/);
  assert.ok(css.includes('[data-reading-hidden="true"]:not(:focus-within)'));
});
