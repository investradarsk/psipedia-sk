import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
// Shared public UI regressions run with the existing required hero test suite.
import "./public-design-system-v1.test.mjs";
import "./public-component-css-unification.test.mjs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

const unified = read("components/public-visual-system/unified-section-hero.tsx");
const unifiedCss = read("components/public-visual-system/unified-section-hero.module.css");
const adminVisuals = read("components/admin-section-visuals.tsx");
const editorial = read("components/editorial-section.tsx");
const portalHub = read("components/portal-hub.tsx");
const portalTopic = read("components/portal-topic.tsx");
const directory = read("components/directory-page.tsx");
const directoryCard = read("components/directory-card.tsx");
const events = read("components/events-page.tsx");
const helpOverview = read("components/help-overview.tsx");
const helpPage = read("components/help-page.tsx");
const adoption = read("components/adoption-catalog.tsx");
const lostFound = read("components/lost-found-dogs-page.tsx");
const reviews = read("components/reviews-hub.tsx");
const breeds = read("app/plemena/page.tsx");
const news = read("app/clanky/page.tsx");
const home = read("app/page.tsx");
const searchPage = read("app/hladat/page.tsx");
const portalSearch = read("lib/portal-search.ts");
const sectionRoute = read("app/[section]/page.tsx");
const contentRoute = read("app/[section]/[slug]/page.tsx");

test("one canonical UnifiedSectionHero contract owns the section header", () => {
  assert.match(unified, /data-unified-section-hero-shell/);
  assert.match(unified, /UnifiedSectionHeroShell/);
  assert.match(unified, /data-unified-section-hero/);
  assert.match(unified, /data-section-visual-key/);
  assert.match(unified, /data-unified-section-hero-media/);
  assert.match(unified, /data-unified-section-hero-copy/);
  assert.match(unified, /data-unified-section-hero-tools/);
  assert.match(unified, /<PublicHeading role="page" as="h1" data-section-hero-title>/);
  assert.match(read("components/public-heading.tsx"), /const Tag = as \?\? \(role === "page" \? "h1" : "h2"\)/);
});

test("desktop and mobile preview geometry match the homepage hero", () => {
  assert.match(unifiedCss, /object-position:\s*var\(--section-visual-desktop-x/);
  assert.match(unifiedCss, /--section-visual-desktop-y/);
  assert.match(unifiedCss, /--section-visual-desktop-zoom/);
  assert.match(read("lib/section-visual-contract.ts"), /SECTION_VISUAL_DESKTOP_ASPECT = \[118, 33\]/);
});

test("canonical hero shell owns landing geometry and mobile edge-to-edge media", () => {
  assert.match(unifiedCss, /\.shell\s*\{[\s\S]*padding-top:\s*18px[\s\S]*padding-bottom:\s*16px/);
  assert.match(unifiedCss, /@media \(max-width: 620px\)[\s\S]*\.shell\s*\{[\s\S]*padding-top:\s*12px[\s\S]*padding-bottom:\s*12px/);
  assert.match(unifiedCss, /width:\s*100dvw/);
  assert.match(unifiedCss, /border-radius:\s*0/);
  assert.match(unifiedCss, /\.hero \.intro > p\s*\{[\s\S]*margin:\s*0/);
  assert.match(unifiedCss, /\.hero \.intro > p \+ p\s*\{[\s\S]*margin-top:\s*8px/);
  assert.doesNotMatch(news, /className="page-hero"/);
  for (const source of [editorial, portalHub, portalTopic, directory, events, helpOverview, helpPage, adoption, lostFound, reviews, breeds, news]) {
    assert.match(source, /UnifiedSectionHeroShell/);
  }
});

test("mobile overlay uses a full-bleed square-corner photo and persisted crop", () => {
  assert.match(unifiedCss, /@media \(max-width: 620px\)/);
  assert.match(unifiedCss, /width:\s*100dvw/);
  assert.match(unifiedCss, /@media \(max-width: 620px\)[\s\S]*?\.visual\s*\{[^}]*border-radius:\s*0/);
  assert.match(unifiedCss, /\.copy\s*\{[^}]*justify-content:\s*flex-start/s);
  assert.match(read("lib/section-visual-contract.ts"), /SECTION_VISUAL_MOBILE_ASPECT = \[65, 53\]/);
});

test("desktop and mobile independently consume X Y zoom", () => {
  for (const token of [
    "--section-visual-desktop-x", "--section-visual-desktop-y", "--section-visual-desktop-zoom",
    "--section-visual-mobile-x", "--section-visual-mobile-y", "--section-visual-mobile-zoom",
  ]) assert.match(unified + unifiedCss, new RegExp(token));
});

test("mobile preview shows the same text-overlay safe zone as the public hero", () => {
  assert.match(adminVisuals, /styles\.mobileSafeZone/);
  assert.match(adminVisuals, /mode === "desktop"[\s\S]*styles\.desktopSafeZone/);
  assert.match(adminVisuals, /mode === "desktop"[\s\S]*"1180 : 330"[\s\S]*"390 : 318"/);
});

test("main editorial sections use canonical hero and section visual keys", () => {
  assert.match(editorial, /UnifiedSectionHero/);
  assert.match(editorial, /getSectionHeroVisual/);
  assert.match(editorial, /section\./);
  for (const slug of ["steniatka", "starostlivost", "aktivity"]) assert.match(editorial, new RegExp(slug));
});

test("editorial subsections use subsection visual keys and real topic search scope", () => {
  assert.match(editorial, /subsection\./);
  assert.match(editorial, /subpage\.slug/);
  assert.match(editorial, /name: "podsekcia", value: subpage\.slug/);
  assert.match(portalSearch, /a\.portal_subpage = \?/);
  assert.match(searchPage, /podsekcia/);
});

test("Novinky uses one homepage hero search and keeps the ArticleBrowser category filters", () => {
  assert.match(news, /getSectionHeroVisual\("section\.novinky"\)/);
  assert.doesNotMatch(news, /articles\.find\([^)]*article\.image/);
  assert.match(news, /portalSearchSlot=/);
  assert.match(news, /<HomePortalSearch/);
  assert.match(news, /inputName="hladat"/);
  assert.match(news, /<ArticleBrowser/);
  assert.match(news, /hidePrimarySearch/);
  assert.match(news, /const state = parseArticleArchive\(params\)/);
  assert.match(news, /defaultValue=\{state\.query\}/);
  assert.match(news, /archive=\{\{ state, total: archive\.total, pageSize: archive\.pageSize \}\}/);
});

test("Plemena uses one homepage-style search with BreedBrowser FCI filters", () => {
  assert.match(breeds, /getSectionHeroVisual\("section\.plemena"\)/);
  assert.doesNotMatch(breeds, /SectionHeroSearch/);
  assert.match(breeds, /portalSearchSlot=/);
  assert.match(breeds, /<HomePortalSearch/);
  assert.match(breeds, /hidePrimarySearch/);
  assert.match(breeds, /<BreedBrowser/);
  assert.match(breeds, /initialFilters=\{initialFilters\}/);
  // The approved atlas has one compare action and the shared club photo banner.
  assert.match(breeds, /<Link href="\/porovnat-plemena" className=\{styles\.compareAction\}/);
  assert.match(breeds, /<PublicMagazineBanner/);
  assert.match(breeds, /testId="breed-clubs"/);
  assert.doesNotMatch(breeds, /Čo chceš urobiť\?/);
  assert.doesNotMatch(breeds, /<BreedCrawlIndex/);
  assert.match(breeds, /buildCollectionPageJsonLd/);
  assert.match(read("components/breed-browser.tsx"), /INITIAL_PER_GROUP = 3/);
});

test("directory root and categories resolve only section visual keys", () => {
  assert.match(directory, /directory\./);
  assert.match(directory, /section\.adresar/);
  assert.doesNotMatch(directory, /visual=\{[^}]*profile\.imageUrl/);
  assert.match(directory, /\/adresar\//);
});

test("events root and categories resolve section events keys without event images", () => {
  assert.match(events, /section\.podujatia/);
  assert.match(events, /events\./);
  assert.doesNotMatch(events, /visual=\{[^}]*event\.imageUrl/);
  assert.match(events, /initialQuery/);
});

test("Help root is help-only search and hero never uses dynamic case image", () => {
  assert.match(helpOverview, /getSectionHeroVisual\("section\.pomoc-psom"\)/);
  assert.match(helpOverview, /name: "sekcia", value: "pomoc-psom"/);
  assert.match(portalSearch, /section === "pomoc-psom"/);
  assert.doesNotMatch(helpOverview, /visual=\{[^}]*imageUrl/);
});

test("Help categories preserve their existing area-specific search mechanisms", () => {
  assert.match(helpPage, /help\./);
  assert.match(helpPage, /initialQuery/);
  assert.match(adoption, /getSectionHeroVisual\("help\.adopcia"\)/);
  assert.match(adoption, /action="\/pomoc-psom\/adopcia"/);
  assert.match(lostFound, /getSectionHeroVisual\("help\.stratene-a-najdene"\)/);
  assert.match(lostFound, /action=\{basePath\}/);
});

test("Reviews root and categories preserve review scope", () => {
  assert.match(reviews, /getSectionHeroVisual\("section\.recenzie"\)/);
  assert.match(reviews, /name: "sekcia", value: "recenzie"/);
  assert.match(portalTopic, /reviews\./);
  assert.match(portalTopic, /name: "podsekcia", value: subpage\.slug/);
});

test("legacy PortalHub no longer chooses first article as hero", () => {
  assert.doesNotMatch(portalHub, /find\([^\n]*article\.image/);
  assert.doesNotMatch(portalHub, /portalSectionHeroImage/);
  assert.match(portalHub, /getSectionHeroVisual/);
});

test("homepage uses the canonical section hero renderer", () => {
  assert.match(home, /getSectionHeroVisual\("home\.hero"\)/);
  assert.match(home, /<UnifiedSectionHeroShell/);
  assert.match(home, /<UnifiedSectionHero/);
  assert.match(home, /portalSearchSlot=/);
  assert.doesNotMatch(home, /className="hero-card"/);
});

test("detail page routing remains intact and out of section hero scope", () => {
  assert.match(contentRoute, /<ArticleDetail/);
  assert.match(contentRoute, /<EventDetail/);
  assert.doesNotMatch(read("components/article-detail.tsx"), /UnifiedSectionHero/);
  assert.doesNotMatch(read("components/event-detail.tsx"), /UnifiedSectionHero/);
});

test("main route preserves SEO structured data while delegating section heroes", () => {
  assert.match(sectionRoute, /buildCollectionPageJsonLd/);
  assert.match(sectionRoute, /<ReviewsHub/);
  assert.match(sectionRoute, /<EventsPage/);
  assert.match(sectionRoute, /<PortalHub/);
});

test("SECTION-HERO-V2 keeps the approved 0107 hero config migration uniquely assigned", () => {
  const migrations = readdirSync("drizzle").filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  assert.equal(migrations.includes("0107_section_hero_config.sql"), true);
  assert.equal(migrations.filter((name) => name.startsWith("0107_")).length, 1);
});

test("cards retain dynamic images while hero sources are stable", () => {
  assert.match(directoryCard, /profile\.imageUrl/);
  assert.match(helpOverview, /item\.imageUrl/);
  assert.match(adoption, /mainImage/);
  assert.match(lostFound, /report\.mainImage/);
  const articleCard = read("components/article-card.tsx");
  const articlePresentation = read("lib/article-card-presentation.ts");
  const publicArticleCard = read("components/public-visual-system/public-article-card.tsx");
  assert.match(articleCard, /articleCardPresentation\(article\)/);
  assert.match(articleCard, /<PublicArticleCard/);
  assert.match(articlePresentation, /image: article\.image/);
  assert.match(publicArticleCard, /<ArticleMedia/);
});
