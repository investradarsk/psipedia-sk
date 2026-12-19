import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOG_NAME_DAY_TIME_ZONE,
  dogNameDayDateKey,
  resolveDogNameDay,
} from "../lib/dog-name-days.ts";

const read = (path) => readFileSync(path, "utf8");

const source = readFileSync("components/public-visual-system/public-visual-system.tsx", "utf8");
const styles = readFileSync(
  "components/public-visual-system/public-visual-system.module.css",
  "utf8",
);
const barrel = readFileSync("components/public-visual-system/index.ts", "utf8");
const breedDetail = readFileSync("app/plemena/[slug]/page.tsx", "utf8");
const searchPage = readFileSync("app/hladat/page.tsx", "utf8");
const articleCard = readFileSync("components/article-card.tsx", "utf8");
const articleListItem = readFileSync("components/article-list-item.tsx", "utf8");
const editorialSection = readFileSync("components/editorial-section.tsx", "utf8");
const newsHub = readFileSync("components/news-hub.tsx", "utf8");
const siteHeader = readFileSync("components/site-header.tsx", "utf8");
const siteHeaderStyles = readFileSync("components/site-header.module.css", "utf8");
const globalStyles = readFileSync("app/globals.css", "utf8");
const icons = readFileSync("components/icons.tsx", "utf8");
const designSystem = readFileSync("app/design-system.css", "utf8");
const homePage = readFileSync("app/page.tsx", "utf8");
const homeEditorial = readFileSync("components/home-editorial.tsx", "utf8");
const homeStyles = readFileSync("app/home-v2.module.css", "utf8");
const eventCard = readFileSync("components/event-card.tsx", "utf8");
const eventStyles = readFileSync("components/events-public.module.css", "utf8");
const articleDetailStyles = readFileSync("components/article-detail.module.css", "utf8");
const adoptionStyles = readFileSync("components/adoption.module.css", "utf8");
const helpStyles = readFileSync("components/help-public.module.css", "utf8");
const lostFoundStyles = readFileSync("components/lost-found-dogs.module.css", "utf8");
const directoryStyles = readFileSync("components/directory-public.module.css", "utf8");

test("public visual system exposes opt-in public-only foundation primitives", () => {
  for (const name of [
    "PublicFoundation",
    "PublicSectionHeader",
    "PublicContentList",
    "PublicArticleListItem",
    "PublicContentListItem",
    "PublicDataCard",
    "PublicActionLink",
    "PublicActionButton",
    "PublicIcon",
  ]) {
    assert.match(source, new RegExp(`export function ${name}\\b`), `${name} export is missing`);
    assert.match(barrel, new RegExp(`\\b${name}\\b`), `${name} barrel export is missing`);
  }
  assert.doesNotMatch(source, /(?:admin|editor)[/-]/i);
  assert.doesNotMatch(styles, /\\.(?:admin|editor)\\b/i);
  assert.doesNotMatch(styles, /(^|[,{]\\s*)(html|body|:root)\\b/m);
});

test("header policy distinguishes editorial, compact, image and data/service presentation", () => {
  assert.match(source, /type PublicHeaderVariant = "editorial" \| "compact" \| "image" \| "data"/);
  assert.match(source, /image\?: \{ src: string; alt: string \}/);
  assert.match(source, /const sideVisual = image \?/);
  assert.match(source, /: visual \?/);
  assert.match(styles, /\.headerEditorial h1,\s*\.headerImage h1/);
  assert.match(styles, /\.headerCompact h1,\s*\.headerData h1/);
  assert.match(styles, /\.headerData\s*\{[^}]*border:/s);
  assert.doesNotMatch(source, /image:\s*\{ src:/);
});

test("typography is compact and keeps editorial versus data heading hierarchy", () => {
  assert.match(styles, /--pv-type-body:\s*var\(--ps-type-profile, 1rem\)/);
  assert.match(styles, /--pv-type-body-dense:\s*var\(--ps-type-compact, \.875rem\)/);
  assert.match(styles, /--pv-type-data-heading:\s*clamp\(1\.9rem, 3\.4vw, 3\.15rem\)/);
  assert.match(styles, /--pv-type-editorial-heading:\s*clamp\(2\.35rem, 5vw, 4\.25rem\)/);
  assert.match(styles, /--pv-leading-body:\s*var\(--ps-type-body-leading, 1\.6\)/);
  assert.match(styles, /@media \(max-width: 600px\)/);
  assert.doesNotMatch(styles, /--pv-type-body(?:-dense)?:\s*\d*\.\d+rem/);
  const premium = read("app/premium-foundation.css");
  assert.match(premium, /--ps-type-profile:\s*1rem;/);
  assert.match(premium, /--ps-type-compact:\s*\.875rem;/);
  assert.match(premium, /--ps-type-body-leading:\s*1\.6;/);
});

test("content list and data cards are compact, explicit interactive surfaces", () => {
  assert.match(source, /className=\{cx\(styles\.contentItem/);
  assert.match(source, /className=\{cx\(styles\.dataCard/);
  assert.match(source, /<ArrowIcon size=\{16\}/);
  assert.match(source, /<ArrowIcon size=\{17\}/);
  assert.match(
    styles,
    /\.contentItemWithImage\s*\{[^}]*grid-template-columns:\s*148px minmax\(0, 1fr\)/s,
  );
  assert.match(styles, /\.dataCard\s*\{[^}]*min-height:\s*82px/s);
  assert.match(styles, /\.dataCard:hover\s*\{[^}]*border-color:\s*var\(--forest\)/s);
  assert.match(styles, /\.contentItem:focus-visible,\s*\.dataCard:focus-visible/s);
});

test("CTA hierarchy and icon policy stay reusable and emoji-independent", () => {
  assert.match(source, /type PublicActionVariant = "primary" \| "secondary" \| "tertiary"/);
  assert.match(styles, /\.actionPrimary\s*\{/);
  assert.match(styles, /\.actionSecondary\s*\{/);
  assert.match(styles, /\.actionTertiary\s*\{/);
  assert.match(styles, /\.action\s*\{[^}]*min-height:\s*44px/s);
  assert.match(source, /icon: ReactElement/);
  assert.match(source, /aria-hidden="true"/);
  assert.doesNotMatch(source, /🐾|🔎|📍|📅|➡️|👉/u);
});

test("DS-2A: button loading is opt-in and native disabled cannot be overridden", () => {
  const button = source
    .split("export function PublicActionButton(")[1]
    .split("export function PublicContentList(")[0];
  assert.ok(button.includes('type = "button"'));
  assert.ok(button.includes("loading = false"));
  assert.ok(button.includes('loadingLabel = "Spracúvam…"'));
  assert.ok(button.includes("loading?: boolean;"));
  assert.ok(button.includes("loadingLabel?: string;"));
  assert.ok(button.includes("disabled={disabled || loading}"));
  assert.ok(button.includes("aria-busy={loading ? true : ariaBusy}"));
  assert.ok(button.includes('aria-label={loading ? loadingLabel : props["aria-label"]}'));
  assert.match(button, /\{\.\.\.props\}[\s\S]*?disabled=\{disabled \|\| loading\}/);
  assert.ok(button.includes('role={loading ? "status" : undefined}'));
  assert.ok(button.includes('aria-live={loading ? "polite" : undefined}'));
  assert.ok(button.includes("{loading ? loadingLabel : children}"));
  assert.ok(button.includes('aria-hidden="true"'));
  assert.match(button, /icon \? \(\s*<PublicIcon icon=\{icon\} size="sm" \/>/);
  assert.doesNotMatch(button, /aria-pressed=/);
});

test("DS-2A: navigational link does not acquire fake disabled semantics", () => {
  const link = source
    .split("export function PublicActionLink(")[1]
    .split("export function PublicActionButton(")[0];
  // Attribute order has no semantic meaning; verify the native Link and its styling.
  assert.match(link, /<Link\b[^>]*className=/);
  assert.ok(link.includes("href={href}"));
  assert.match(link, /target=\{target\}\s+rel=\{rel\}/);
  assert.doesNotMatch(link, /disabled|loading|aria-pressed|preventDefault/);
  assert.match(source, /type PublicActionVariant = "primary" \| "secondary" \| "tertiary"/);
});

test("DS-2A: disabled, active, focus and reduced-motion states stay in local CSS", () => {
  assert.match(styles, /\.action\s*\{[^}]*min-height:\s*44px/s);
  assert.ok(styles.includes(".action:disabled {"));
  assert.ok(styles.includes(".actionLoading:disabled {"));
  assert.ok(styles.includes(".action:active:not(:disabled) {"));
  assert.ok(styles.includes(".action:focus-visible,"));
  // A high-opacity two-tone ring is visible against light and dark surfaces.
  assert.match(
    styles,
    /\.action:focus-visible\s*\{\s*outline:\s*3px solid var\(--forest-dark\);\s*outline-offset:\s*3px;\s*box-shadow:\s*0 0 0 3px var\(--white\);\s*\}/s,
  );
  assert.match(
    styles,
    /@media \(forced-colors: active\)\s*\{\s*\.action:focus-visible\s*\{\s*outline-color:\s*Highlight;\s*box-shadow:\s*none;/s,
  );
  for (const variant of ["Primary", "Secondary", "Tertiary"]) {
    assert.ok(styles.includes(".action" + variant + ":hover:not(:disabled) {"));
    assert.ok(styles.includes(".action" + variant + ":active:not(:disabled) {"));
  }
  assert.ok(styles.includes("animation: publicActionSpin .8s linear infinite"));
  assert.ok(styles.includes("@media (prefers-reduced-motion: reduce)"));
  assert.match(styles, /\.loadingIndicator\s*\{\s*animation:\s*none;/);
  // Inspect only the exact .action rule and a complete width declaration.
  // Do not confuse legitimate max-width: 100% with width: 100%.
  const actionBody = styles.match(/\.action\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(actionBody, "The base .action block must exist");
  assert.doesNotMatch(actionBody, /(?:^|;)\s*width:\s*100%(?:\s*;|$)/m);
  assert.doesNotMatch(styles, /(^|[,{]\s*)(html|body|:root)\b/m);
});

test("mobile contract protects 390px layouts from horizontal overflow", () => {
  assert.match(styles, /@media \(max-width: 390px\)/);
  assert.match(styles, /grid-template-columns:\s*88px minmax\(0, 1fr\)/);
  assert.match(
    styles,
    /\.headerCopy,\s*\.headerVisual,\s*\.contentCopy,\s*\.dataCardBody\s*\{[^}]*min-width:\s*0/s,
  );
  assert.match(styles, /max-width:\s*100%/);
  assert.match(styles, /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(styles, /position:\s*(?:fixed|sticky)/);
});

test("article list adapter delegates media, metadata and fallback to the canonical row", () => {
  const contract = source.slice(
    source.indexOf("export function PublicArticleListItem"),
    source.indexOf("export function PublicContentListItem"),
  );
  const renderer = read("components/public-visual-system/public-article-card.tsx");
  assert.match(contract, /title: ReactNode/);
  assert.match(contract, /topic: ReactNode/);
  assert.match(contract, /date\?: ReactNode/);
  assert.match(contract, /<PublicArticleCard\s+variant="row"/);
  assert.match(renderer, /fallbackOnError/);
  assert.match(renderer, /legacyMode=\{image.mode\}/);
  assert.match(renderer, /legacyFocusX=\{image.focusX\}/);
  assert.match(renderer, /legacyFocusY=\{image.focusY\}/);
  assert.match(renderer, /<PublicMediaFallback label="Článok zatiaľ nemá fotografiu"/);
  assert.match(renderer, /<time dateTime=\{dateTime\}/);
  assert.match(articleListItem, /variant="row"/);
  assert.doesNotMatch(articleListItem, /readTime|<ImageDisplay/);
});

test("BRAND-1 keeps semantic palette aliases and HEADER-NAV-2 preserves the public navigation contract", () => {
  assert.match(globalStyles, /--brand-forest:\s*var\(--forest\)/);
  assert.match(globalStyles, /--brand-canvas:\s*var\(--cream\)/);
  assert.match(globalStyles, /--brand-accent:\s*var\(--coral\)/);
  assert.match(globalStyles, /--brand-focus:\s*var\(--coral-dark\)/);
  assert.match(siteHeader, /ChevronDownIcon/);
  assert.match(siteHeader, /data-active=\{isPathActive/);
  assert.doesNotMatch(siteHeader, /⌄/u);
  assert.match(icons, /export function ChevronDownIcon/);
  assert.match(siteHeader, /data-header-masthead/);
  assert.match(siteHeader, /data-header-nav-band/);
  assert.match(siteHeader, /data-mobile-name-day/);
  assert.match(siteHeaderStyles, /@media \(min-width: 1200px\)/);
  assert.match(siteHeaderStyles, /\.desktopNavBand/);
  assert.match(siteHeaderStyles, /text-transform:\s*uppercase/);
  assert.match(siteHeaderStyles, /--brand-accent-strong/);
  assert.match(siteHeaderStyles, /min-height:\s*49px/);
});

test("dog name day resolver uses Europe\/Bratislava boundaries and fails closed", () => {
  assert.equal(DOG_NAME_DAY_TIME_ZONE, "Europe/Bratislava");
  assert.equal(dogNameDayDateKey(new Date("2026-09-18T21:59:00Z")), "09-18");
  assert.equal(dogNameDayDateKey(new Date("2026-09-18T22:01:00Z")), "09-19");
  assert.deepEqual(resolveDogNameDay(new Date("2026-09-19T10:00:00Z"), []), []);
  assert.deepEqual(
    resolveDogNameDay(new Date("2026-09-19T10:00:00Z"), [
      { month: 9, day: 19, name: "Bruno", status: "published" },
      { month: 9, day: 19, name: " Bety ", status: "published" },
      { month: 9, day: 19, name: "bruno", status: "published" },
      { month: 9, day: 19, name: "", status: "published" },
      { month: 9, day: 19, name: "Draft", status: "draft" },
    ]),
    ["Bruno", "Bety"],
  );
});

test("Premium Editorial V2 uses scoped media and control radii without changing legacy defaults", () => {
  assert.match(designSystem, /--ps-radius-media:\s*0;/);
  const premium = read("app/premium-foundation.css");
  const layout = read("app/layout.tsx");
  const premiumTheme = premium.match(/:root:not\(:has\(\[data-admin-workspace\]\)\)\s*\{[^}]*\}/s)?.[0] ?? "";
  assert.match(premiumTheme, /--ps-radius-media:\s*10px;/);
  assert.match(premiumTheme, /--ps-radius-control:\s*9px;/);
  assert.match(premiumTheme, /--ps-radius-card:\s*14px;/);
  assert.ok(layout.indexOf('import "./design-system.css"') >= 0);
  assert.ok(layout.indexOf('import "./premium-foundation.css"') > layout.indexOf('import "./design-system.css"'));
  assert.match(styles, /\.photoVisual\s*\{[^}]*border-radius:\s*var\(--ps-radius-media,\s*0\)/s);
  assert.match(styles, /\.articleListMedia\s*\{[^}]*border-radius:\s*var\(--ps-radius-media,\s*0\)/s);
  assert.match(styles, /\.contentMedia\s*\{[^}]*border-radius:\s*var\(--ps-radius-media,\s*0\)/s);
  assert.match(homeStyles, /\.homeV2 :global\(\.hero-card\)[\s\S]*?border-radius:\s*0/);
  assert.match(
    articleDetailStyles,
    /V2-06: approved photo radius[\s\S]*?\.modernArticle \.heroMedia,[\s\S]*?border-radius:\s*var\(--ps-radius-media\)/,
  );
  assert.match(
    adoptionStyles,
    /PUBLIC-POLISH-2 photo contract[\s\S]*?\.card\s*\{\s*border-radius:\s*0/,
  );
  assert.match(
    helpStyles,
    /PUBLIC-POLISH-2 photo contract[\s\S]*?\.card\s*\{\s*border-radius:\s*0/,
  );
  assert.match(
    lostFoundStyles,
    /PUBLIC-POLISH-2 photo contract[\s\S]*?\.detailImage[\s\S]*?border-radius:\s*0/,
  );
  assert.match(
    directoryStyles,
    /PUBLIC-POLISH-2 photo contract[\s\S]*?\.cardImage[\s\S]*?border-radius:\s*0/,
  );
  // Shared CTA keeps the existing --ps-radius-control token via the public design alias.
  assert.match(styles, /\.action\s*\{[^}]*border-radius:\s*var\(--(?:ps|pv)-radius-control/s);
});

test("PUBLIC-POLISH-2 homepage section CTAs follow their content", () => {
  const layout = homeEditorial.slice(
    homeEditorial.indexOf("function HomeArticleFeatureLayout("),
    homeEditorial.indexOf("function HomeMagazineColumns("),
  );
  assert.match(layout, /data-home-article-panel/);
  assert.ok(layout.indexOf("{action}") > layout.indexOf("secondary.map"));
  assert.match(homeEditorial, /<HomeArticleFeatureLayout articles=\{articles\} testId=\{testId\} action=\{action\} \/>/);
  assert.match(homeEditorial, /<HomeArticleFeatureLayout\s+articles=\{articles\}\s+testId="latest"\s+action=\{action\}\s+afterSecondSecondary=\{betweenLatestCards\}\s*\/>/);
  assert.match(homeEditorial, /data-home-section-cta=\{testId\}/);
  assert.match(homeEditorial, /data-home-section-cta="latest"/);

  // PR #815 moved these CTAs to shared magazine components. The sidebar
  // action must follow its children, and editorial section CTAs follow features
  // (or their empty states) via HomeEditorialSection above.
  const sidebarStart = homeEditorial.indexOf("export function HomeMagazineSidebar(");
  const sidebarChildren = homeEditorial.indexOf("{children}", sidebarStart);
  const sidebarAction = homeEditorial.indexOf(
    'className="home-magazine-sidebar-action"',
    sidebarChildren,
  );
  const sidebarEnd = homeEditorial.indexOf("export function HomeMagazineBanner(", sidebarStart);
  assert.ok(
    sidebarStart >= 0 &&
      sidebarChildren > sidebarStart &&
      sidebarAction > sidebarChildren &&
      sidebarEnd > sidebarAction,
  );

  // The canonical sidebar title is now short; layout order remains unchanged.
  const vetSidebar = homePage.indexOf('title="Veterinári"');
  const vetList = homePage.indexOf('className="home-vet-list"', vetSidebar);
  const vetEmpty = homePage.indexOf("data-home-veterinarians-empty", vetSidebar);
  const vetEnd = homePage.indexOf("</HomeMagazineSidebar>", vetSidebar);
  assert.ok(vetSidebar >= 0 && vetList > vetSidebar && vetEmpty > vetList && vetEnd > vetEmpty);

  const helpSection = homePage.indexOf("<div data-home-help>");
  const helpGrid = homePage.indexOf('className="home-help-grid"', helpSection);
  const helpEmpty = homePage.indexOf("data-home-help-empty", helpSection);
  const helpSectionCtaProps = homePage.indexOf('testId="help"', helpSection);
  assert.ok(
    helpSection >= 0 &&
      helpGrid > helpSection &&
      helpEmpty > helpGrid &&
      helpSectionCtaProps > helpEmpty,
  );
});

test("PUBLIC-POLISH-2 event cards preserve photo display and accessible fallbacks", () => {
  // The newer EventImage component provides a category illustration when
  // an event has no usable photo. Older deployments keep the image-free layout.
  if (eventCard.includes('import { EventImage } from "@/components/event-image";')) {
    const eventImage = read("components/event-image.tsx");
    assert.match(eventCard, /const ownImage = getEventOwnImage\(event\.imageUrl\)/);
    assert.match(eventCard, /data-event-has-image=\{ownImage \? "true" : "false"\}/);
    const renderedEventImages = eventCard.match(
      /<EventImage\s+imageUrl=\{event\.imageUrl\}\s+eventId=\{event\.id\}\s+eventType=\{event\.eventType\}\s+mode=\{event\.imageDisplay\}\s+config=\{event\.thumbnailImageDisplay\}/g,
    ) ?? [];
    assert.equal(renderedEventImages.length, 2, "grid and list EventImage keep the full photo display contract");
    assert.match(eventImage, /getEventFallbackImage\(eventType\)/);
    assert.match(eventImage, /return real \? \(\s*<ImageDisplay/);
    assert.match(eventImage, /legacyMode=\{mode\}/);
    assert.match(eventImage, /onImageFailure: \(\) =>/);
  } else {
    assert.match(eventCard, /event\.imageUrl \? styles\.eventCardWithImage/);
    assert.match(eventCard, /data-event-has-image=\{event\.imageUrl \? "true" : "false"\}/);
    assert.match(
      eventCard,
      /<SmartCardImage src=\{event\.imageUrl\} mode=\{event\.imageDisplay\} alt="" loading="lazy" decoding="async"/,
    );
  }
  assert.match(eventStyles, /\.cardMedia\s*\{[^}]*border-radius:\s*0/s);
  assert.match(
    eventStyles,
    /\.eventCardWithImage[\s\S]*grid-template-columns:\s*78px 128px minmax\(0, 1fr\) auto/s,
  );
});

test("HEADER-NAV-2 separates the editorial masthead, forest navigation band and mobile name-day row", () => {
  assert.match(
    siteHeaderStyles,
    /grid-template-columns:\s*max-content minmax\(220px, 1fr\) max-content/,
  );
  assert.match(
    siteHeaderStyles,
    /\.desktopNavBand\s*\{[\s\S]*?background:[\s\S]*?var\(--brand-forest\)/,
  );
  assert.match(siteHeaderStyles, /\.desktopNav[\s\S]*?min-height:\s*46px/);
  const desktopStrip = siteHeaderStyles.slice(siteHeaderStyles.indexOf("/* Reuse the approved full-width mobile name-day strip on desktop. */"));
  assert.match(desktopStrip, /@media \(min-width: 1200px\)\s*\{\s*\.desktopNameDay\s*\{\s*display:\s*none;\s*\}\s*\.mobileNameDay\s*\{[^}]*display:\s*flex;[^}]*border-bottom:/s);
  assert.match(siteHeader, /href="\/psie-meniny" className=\{styles\.mobileNameDay\} data-mobile-name-day/);
  assert.match(siteHeaderStyles, /\.mobileNameDay:focus-visible,[\s\S]*?outline:\s*3px solid/);
  assert.match(siteHeaderStyles, /\.mobileNameDay\s*\{[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(
    siteHeaderStyles,
    /@media \(min-width: 1200px\) and \(max-width: 1350px\)[\s\S]*?font-size:\s*\.68rem/,
  );
  assert.match(
    siteHeaderStyles,
    /@media \(max-width: 1199px\)[\s\S]*?\.mobileNameDay\s*\{\s*display:\s*flex;/,
  );
});

test("global article surfaces consume the featured/grid/row family", () => {
  const renderer = read("components/public-visual-system/public-article-card.tsx");
  assert.match(renderer, /"featured" \| "grid" \| "row"/);
  assert.match(articleCard, /<PublicArticleCard/);
  assert.match(articleListItem, /variant="row"/);
  assert.match(homeEditorial, /variant="featured"/);
  assert.match(homeEditorial, /variant="compact"/);
  assert.match(newsHub, /<ArticleListItem/);
  assert.match(editorialSection, /<ArticleListItem/);
  assert.match(breedDetail, /<ProfileArticlesPanel/);
  const profileArticles = read("components/profile-articles-banner.tsx");
  assert.match(profileArticles, /<PublicArticleListItem/);
});

test("unified search retains heterogeneous result data while articles use the shared row", () => {
  assert.match(searchPage, /result\.items\.map\(\(item\) =>/);
  assert.match(searchPage, /\{item\.type\}/);
  assert.match(searchPage, /\{item\.title\}/);
  assert.match(searchPage, /item\.description/);
  assert.match(searchPage, /<PublicArticleListItem/);
});

test("PUBLIC-UX-FOUNDATION-1 provides one two-mode crawlable subcategory navigator", () => {
  const navigator = read("components/public-visual-system/public-subcategory-navigator.tsx");
  const navigatorCss = read(
    "components/public-visual-system/public-subcategory-navigator.module.css",
  );
  const portalTabs = read("components/portal-section-tabs.tsx");
  const publicIndex = read("components/public-visual-system/index.ts");

  assert.match(navigator, /PublicSubcategoryNavigatorMode = "landing" \| "compact"/);
  assert.match(navigator, /data-public-subcategory-mode="landing"/);
  assert.match(navigator, /data-public-subcategory-mode="compact"/);
  assert.match(navigator, /section-tabs-inner/);
  assert.match(navigator, /section-tab/);
  assert.match(navigator, /<Link[\s\S]*href=\{item\.href\}/);
  assert.match(navigator, /aria-current=\{item\.current \? "page" : undefined\}/);
  assert.match(navigator, /loading=\{item\.image\.loading \?\? "lazy"\}/);
  assert.match(navigator, /width=\{item\.image\.width \?\? 640\}/);
  assert.match(navigator, /height=\{item\.image\.height \?\? 360\}/);
  // Stateless server-rendered links may expose an optional onSelect handler
  // for navigation telemetry without owning state or client-side filtering.
  assert.doesNotMatch(navigator, /useState|useEffect/);
  assert.match(navigator, /onClick=\{onSelect\}/);
  assert.doesNotMatch(navigator, /\.slice\(/);
  assert.match(navigatorCss, /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(
    navigatorCss,
    /@media \(max-width: 620px\)[\s\S]*grid-auto-columns:\s*minmax\(228px, 79%\)/,
  );
  assert.match(navigatorCss, /scroll-snap-type:\s*x mandatory/);
  // The current compact links deliberately use 48px targets (44px minimum
  // accessibility contract), without changing the approved public/mobile CSS.
  const compactTargets = [
    ...navigatorCss.matchAll(/\.compactItem\s*\{[^}]*min-height:\s*(\d+)px/g),
  ].map((match) => Number(match[1]));
  assert.ok(
    compactTargets.some((height) => height >= 44),
    "compact links must provide a 44px-or-larger touch target",
  );
  assert.match(navigatorCss, /-webkit-line-clamp:\s*2/);
  assert.match(navigatorCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(portalTabs, /<PublicSubcategoryNavigator/);
  assert.match(portalTabs, /mode="compact"/);
  assert.match(publicIndex, /PublicSubcategoryNavigator/);
});

test("PUBLIC-UX-FOUNDATION-1 provides a reusable compact contextual banner", () => {
  const banner = read("components/public-visual-system/public-context-banner.tsx");
  const bannerCss = read("components/public-visual-system/public-context-banner.module.css");
  const publicIndex = read("components/public-visual-system/index.ts");

  assert.match(banner, /PublicContextBannerTone = "forest" \| "sage" \| "coral" \| "sand"/);
  assert.match(banner, /data-public-context-banner/);
  assert.match(banner, /<PublicBannerContent/);
  assert.match(banner, /loading=\{image\.loading \?\? "lazy"\}/);
  assert.match(banner, /width=\{image\.width \?\? 720\}/);
  assert.match(banner, /height=\{image\.height \?\? 480\}/);
  assert.match(read("app/banner-visuals.css"), /\[data-public-banner-content\]\s*\{[^}]*display:\s*grid/);
  assert.match(banner, /PublicBannerContent/);
  assert.match(bannerCss, /@media \(max-width: 720px\)[\s\S]*aspect-ratio:\s*16 \/ 7/);
  assert.match(publicIndex, /PublicContextBanner/);
});

test("PUBLIC-UX-FOUNDATION-1 centralizes future public spacing without changing approved shell geometry", () => {
  const layoutCss = read("components/public-visual-system/public-landing-layout.module.css");
  const hero = read("components/public-visual-system/unified-section-hero.tsx");

  assert.match(layoutCss, /--public-space-functional:\s*20px/);
  assert.match(layoutCss, /--public-space-section:\s*30px/);
  assert.match(
    layoutCss,
    /@media \(max-width: 620px\)[\s\S]*--public-space-functional:\s*18px[\s\S]*--public-space-section:\s*24px/,
  );
  assert.match(
    hero,
    /const hasTools = Boolean\(\s*resolvedSearch \|\| resolvedCta \|\| metaSlot \|\| config\.metaLabel \|\| quickLinks\.length,?\s*\)/,
  );
  assert.match(hero, /\{hasTools \? \([\s\S]*data-unified-section-hero-tools[\s\S]*\) : null\}/);
});

test("mobile public shells use one 12px gutter and bottom grip supports keyboard dismissal", () => {
  assert.match(designSystem, /max\(12px, env\(safe-area-inset-left, 0px\)\)/);
  assert.match(designSystem, /max\(12px, env\(safe-area-inset-right, 0px\)\)/);
  const editorialStyles = read("components/editorial-section.module.css");
  assert.doesNotMatch(
    editorialStyles,
    /\.foundation :global\(\.public-shell\)/,
    "editorial routes must not override the canonical public gutter",
  );
  assert.doesNotMatch(siteHeader, /tabIndex=\{-1\}\s+data-menu-dismiss-grip/);
  assert.match(siteHeader, /data-menu-dismiss-grip/);
  assert.match(siteHeader, /menuReturnFocusRef\.current\?\.focus\(\)/);
  assert.ok(siteHeader.includes('button:not([disabled]):not([tabindex="-1"])'));
});

// DS-4 regression contract: approved Hero and primary search are intentionally
// outside this change; test only banner composition and responsive ownership.
test("DS-4 shared banners own organizer layout without page-local CSS overrides", () => {
  const component = read("components/public-visual-system/public-context-banner.tsx");
  const styles = read("components/public-visual-system/public-context-banner.module.css");
  const events = read("components/events-page.tsx");
  const eventsCss = read("components/events-public.module.css");
  assert.match(component, /inline\?: boolean/);
  assert.match(component, /data-public-context-banner-layout/);
  assert.match(events, /<PublicMagazineBanner\s+compact\s+size="large"\s+photoTone="volunteer"\s+testId="events-organizer-cta"/);
  const sharedBannerCss = read("app/banner-visuals.css");
  assert.doesNotMatch(styles, /grid-template-columns:/);
  assert.match(sharedBannerCss, /\[data-public-banner-content\]\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) !important/);
  assert.match(sharedBannerCss, /@container ps-editorial-banner \(max-width: 520px\)[\s\S]*min-height: 48px/);
  assert.doesNotMatch(eventsCss, /\.calendarOrganizer \[data-public-context-banner\]/);
});

test("DS-4 promotional, image and safety banners preserve distinct content with shared mobile CTA sizing", () => {
  const home = read("components/home-editorial.tsx");
  const homeCss = read("components/public-visual-system/public-magazine-banner.module.css");
  const help = read("components/help-overview.tsx");
  const helpCss = read("components/public-visual-system/public-help-banner.module.css");
  const articleCss = read("components/article-promo.module.css");
  const hubCss = read("components/content-hub-cta.module.css");
  assert.match(home, /<PublicMagazineBanner/);
  assert.match(
    read("components/public-visual-system/public-magazine-banner.tsx"),
    /data-home-banner=\{testId\}/,
  );
  assert.match(
    read("app/banner-visuals.css"),
    /@media \(max-width: 720px\)[\s\S]*min-height: 48px/,
  );
  assert.match(help, /lostFoundSubmitPromo/);
  assert.match(helpCss, /\.overviewPromo_(care|rescue|volunteer)\s*\{/);
  assert.match(helpCss, /\.reportBanner[\s\S]*border-left:4px solid var\(--help-accent\)/);
  assert.match(helpCss, /DS-4:[\s\S]*\.overviewPromoCopy > a[\s\S]*min-height: 48px/);
  assert.match(articleCss, /DS-4:[\s\S]*\.cta \{ min-height: 48px; \}/);
  assert.match(hubCss, /DS-4:[\s\S]*\.primary, \.secondary[\s\S]*min-height: 48px/);
  assert.match(hubCss, /\.card\[data-health-urgent\][\s\S]*border-left: 4px solid/);
});

test("context CTA reuses semantic PublicActionLink with the canonical banner visual", () => {
  const hub = read("components/content-hub-cta.tsx");
  const sourceLink = source
    .split("export function PublicActionLink(")[1]
    .split("export function PublicActionButton(")[0];
  assert.match(hub, /<PublicActionLink href=\{action\.href\} appearance="context"/);
  assert.match(sourceLink, /appearance === "context"\s*\? className\s*: cx\(styles\.action/);
  assert.match(sourceLink, /appearance === "context" \? children : <span>\{children\}<\/span>/);
  assert.match(sourceLink, /data-public-action=\{variant\}/);
});
