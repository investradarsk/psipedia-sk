import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

const hero = read("components/public-visual-system/unified-section-hero.tsx");
const heroCss = read("components/public-visual-system/unified-section-hero.module.css");
const visualContract = read("lib/section-visual-contract.ts");
const sectionStore = read("lib/section-store.ts");
const portal = read("lib/portal.ts");
const admin = read("components/admin-section-visuals.tsx");
const adminCss = read("components/admin-section-visuals.module.css");
const events = read("components/events-page.tsx");
const home = read("app/page.tsx");
const directoryPage = read("components/directory-page.tsx");

test("SECTION-HERO-V2 keeps one canonical hero and a homepage-style separate tools panel", () => {
  assert.match(hero, /export function UnifiedSectionHero/);
  assert.match(hero, /data-unified-section-hero-visual/);
  assert.match(hero, /data-unified-section-hero-tools/);
  assert.match(hero, /<div className=\{styles\.visual\}[\s\S]*<\/div>[\s\S]*hasTools \? \(/);
  assert.match(heroCss, /\.visual[\s\S]*min-height:\s*330px/);
  assert.match(heroCss, /\.tools[\s\S]*background:\s*#fff/);
  assert.match(heroCss, /\.tools[\s\S]*margin:\s*14px auto 0/);
});

test("SECTION-HERO-V2 preview matches real homepage hero geometry", () => {
  assert.match(visualContract, /SECTION_VISUAL_DESKTOP_ASPECT = \[118, 33\]/);
  assert.match(visualContract, /SECTION_VISUAL_MOBILE_ASPECT = \[65, 53\]/);
  assert.match(heroCss, /min-height:\s*318px/);
  assert.doesNotMatch(heroCss, /aspect-ratio:\s*4 \/ 3/);
  assert.match(admin, /mode === "desktop" \? "1180 : 330" : "390 : 318"/);
  assert.match(adminCss, /\.desktopPreview[\s\S]*aspect-ratio:\s*118 \/ 33/);
  assert.match(adminCss, /\.mobilePreview[\s\S]*aspect-ratio:\s*65 \/ 53/);
});

test("mobile photo and text share one hero visual while tools remain outside", () => {
  assert.match(heroCss, /@media \(max-width: 620px\)/);
  assert.match(heroCss, /\.visual[\s\S]*width:\s*100dvw/);
  assert.match(heroCss, /\.copy[\s\S]*justify-content:\s*flex-start/);
  assert.match(heroCss, /\.shade[\s\S]*linear-gradient\(0deg/);
  assert.match(heroCss, /\.tools[\s\S]*margin:\s*12px auto 0/);
});

test("desktop overlay text uses light contrast while the search panel is not in its safe zone", () => {
  assert.match(heroCss, /\.breadcrumbs[\s\S]*color:\s*#fff/);
  assert.match(heroCss, /\.eyebrow\s*\{[^}]*background:\s*transparent/);
  assert.match(heroCss, /\.eyebrow::before\s*\{[^}]*background:\s*var\(--ps-premium-accent/);
  assert.match(heroCss, /\.copy h1[\s\S]*color:\s*#fff/);
  assert.match(heroCss, /\.intro[\s\S]*color:\s*#fff/);
  assert.match(admin, /breadcrumb · eyebrow · H1 · intro/);
  assert.doesNotMatch(admin, /text · vyhľadávanie · CTA/);
});

test("admin edits content, search copy, CTA, meta and quick links without exposing scope or CSS", () => {
  for (const copy of [
    "Eyebrow",
    "H1 / názov",
    "Krátky popis",
    "Placeholder",
    "Text tlačidla",
    "CTA zapnuté",
    "Text CTA",
    "URL CTA",
    "CTA variant",
    "Krátky meta text",
    "Quick links",
  ]) assert.equal(admin.includes(copy), true, "missing admin field: " + copy);
  assert.match(admin, /Backend, route a scope zostávajú zamknuté v kóde/);
  assert.doesNotMatch(admin, /visualKey.*onChange|search backend.*onChange/i);
  assert.match(admin, /Text je dlhý a môže zväčšiť hero/);
});

test("admin search text cannot alter the route, hidden filters or category scope", () => {
  assert.match(hero, /const overrides: SearchElementProps = \{\}/);
  assert.match(hero, /config\.searchPlaceholder[\s\S]*overrides\.placeholder/);
  assert.match(hero, /config\.searchButtonLabel[\s\S]*overrides\.buttonLabel/);
  assert.match(hero, /cloneElement\(searchSlot as ReactElement<SearchElementProps>, overrides\)/);
  assert.doesNotMatch(hero, /cloneElement\(searchSlot[\s\S]*action\s*:/);
  assert.doesNotMatch(hero, /cloneElement\(searchSlot[\s\S]*hidden\s*:/);
  assert.doesNotMatch(hero, /cloneElement\(searchSlot[\s\S]*inputName\s*:/);
});

test("hero config uses existing canonical stores and section_visuals stays image-only", () => {
  assert.match(sectionStore, /hero_config_json/);
  assert.match(sectionStore, /subpages_json/);
  assert.match(sectionStore, /stored\.heroConfig/);
  assert.match(read("lib/section-visual-store.ts"), /getManagedPortalSection/);
  assert.match(read("drizzle/0107_section_hero_config.sql"), /ALTER TABLE portal_section_settings[\s\S]*ADD COLUMN hero_config_json/);
  assert.doesNotMatch(read("drizzle/0106_section_visuals.sql"), /searchPlaceholder|ctaLabel|quickLinks|hero_config_json/);
});

test("CTA and quick link URLs fail closed and CTA variants are constrained", () => {
  assert.match(sectionStore, /value\.startsWith\("\/"\) \|\| \/\^https:/);
  assert.match(sectionStore, /CTA URL musí byť interná/);
  assert.match(sectionStore, /Quick link URL musí byť interná/);
  assert.match(sectionStore, /item\.ctaVariant === "primary" \|\| item\.ctaVariant === "accent" \|\| item\.ctaVariant === "secondary"/);
  assert.match(heroCss, /\.managedCta\[data-variant="accent"\][\s\S]*#b94732/);
});

test("events keep the safe managed CTA default while the public listing uses one organizer CTA", () => {
  assert.match(portal, /slug: "podujatia"[\s\S]*ctaLabel: "\+ Pridať podujatie"[\s\S]*ctaVariant: "accent"/);
  assert.doesNotMatch(events, /Rýchle vstupy používajú existujúce verejné kategórie/);
  assert.doesNotMatch(events, /Vyberte si, čo vás zaujíma|landingCategories/);
  assert.doesNotMatch(events, /afterCalendar=\{/);
  const organizer = events.indexOf('eyebrow="Organizuješ podujatie?"');
  const categories = events.indexOf("data-event-category-navigation");
  const calendar = events.indexOf("<EventCalendar");
  const affiliate = events.indexOf("<AffiliateRotatingBanner");
  assert.ok(categories > 0 && categories < organizer && organizer < affiliate && affiliate < calendar);
  assert.equal(events.match(/eyebrow="Organizuješ podujatie\?"/g)?.length, 1);
  assert.match(events, /ctaEnabled:\s*false/);
  assert.match(events, /<PublicMagazineBanner[\s\S]*?testId="events-organizer-cta"[\s\S]*?href="\/podujatia\/pridat-podujatie"/);
});

test("missing hero config falls back to route copy and static canonical defaults", () => {
  assert.match(hero, /const managedTitle = contentSource === "route" \? title : visual\.heroContent\?\.title \|\| title/);
  assert.match(hero, /const config: SectionHeroConfig = visual\.heroContent\?\.config \?\? \{\}/);
  assert.match(read("lib/section-visual-store.ts"), /heroContent: subpage/);
  assert.match(sectionStore, /heroConfig: \{ \.\.\.\(base\.heroConfig \?\? \{\}\), \.\.\.cleanHeroConfig/);
  assert.match(sectionStore, /if \(!db\) return defaultManagedSections\(\)/);
});
test("directory hero uses the canonical UnifiedSectionHeroShell gutter", () => {
  assert.match(directoryPage, /<UnifiedSectionHeroShell(?:\s+[^>]*)?>/);
  assert.match(directoryPage, /className=\{!active \? styles\.compactDesktopHero : undefined\}/);
  assert.match(directoryPage, /<UnifiedSectionHero\s+contentSource="route"/);
  assert.doesNotMatch(directoryPage, /<PageContainer className=\{styles\.headerShell\} data-directory-public-header>/);
  assert.equal(directoryPage.includes("className={`shell ${styles.headerShell}`} data-directory-public-header"), false);
});

test("homepage uses the managed shared hero while retaining its home.hero image source", () => {
  assert.match(home, /getSectionHeroVisual\("home\.hero"\)/);
  assert.match(home, /<UnifiedSectionHeroShell/);
  assert.match(home, /<UnifiedSectionHero/);
  assert.match(home, /portalSearchSlot=\{[\s\S]*?<HomePortalSearch[\s\S]*?label: "Veterinár"/);
  assert.match(home, /data-home-hero/);
  assert.doesNotMatch(home, /className="hero-card"/);
});

test("detail pages keep standalone headings and images, never the section HERO", () => {
  const detail = read("components/detail-primitives/detail-primitives.tsx");
  const article = read("components/article-detail.tsx");
  const fciStandard = read("app/plemena/[slug]/fci-standard/page.tsx");
  const eshopDetail = read("app/recenzie/eshopy/[slug]/page.tsx");
  assert.doesNotMatch(detail, /<UniversalPageHero|<UnifiedSectionHero/);
  assert.doesNotMatch(article, /<UniversalPageHero|<UnifiedSectionHero/);
  assert.doesNotMatch(fciStandard, /<UniversalPageHero|<UnifiedSectionHero/);
  assert.doesNotMatch(eshopDetail, /<UniversalPageHero|<UnifiedSectionHero/);
  assert.match(detail, /className=\{styles\.hero\}/);
  assert.match(detail, /className=\{styles\.heroMedia\}/);
  assert.match(detail, /className=\{styles\.heroCopy\}>\{copy\}<\/div>/);
  assert.match(article, /<h1>\{article\.title\}<\/h1>/);
});

test("hero images still come only from section visuals, never list entities", () => {
  for (const path of [
    "components/directory-page.tsx",
    "components/events-page.tsx",
    "components/help-overview.tsx",
    "components/adoption-catalog.tsx",
    "components/lost-found-dogs-page.tsx",
    "components/reviews-hub.tsx",
    "app/clanky/page.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /getSectionHeroVisual/);
    assert.doesNotMatch(source, /visual=\{[^}]*(?:profile|event|article|dog|report)\.(?:image|imageUrl|mainImage)/);
  }
});


test("V2-05 landing styles use Premium tokens without replacing photographic heroes", () => {
  const homeCss = read("app/home-v2.module.css");
  const landingCss = read("components/public-visual-system/public-landing-layout.module.css");
  const navCss = read("components/public-visual-system/public-subcategory-navigator.module.css");
  const editorialCss = read("components/editorial-section.module.css");
  const universal = read("components/public-visual-system/universal-page-hero.tsx");
  assert.match(heroCss, /\.hero\[data-unified-section-hero\] \.visual\s*\{\s*border-radius:\s*var\(--ps-radius-banner-large/);
  assert.match(heroCss, /\.copy h1\s*\{[^}]*font-family:\s*var\(--ps-font-heading/);
  assert.match(heroCss, /\.image\s*\{[^}]*object-fit:\s*cover[^}]*--section-visual-desktop-x/);
  assert.match(heroCss, /@media \(max-width: 620px\)[\s\S]*--section-visual-mobile-x/);
  assert.match(heroCss, /@media \(min-width: 621px\) and \(max-width: 820px\)/);
  assert.match(heroCss, /\.hero\[data-unified-section-hero\] \.portalSearch\s*\{[^}]*margin-top:\s*-25px/);
  assert.match(universal, /<UnifiedSectionHero[\s\S]*mediaSlot=\{mediaSlot\}[\s\S]*<HomePortalSearch/);
  assert.match(landingCss, /\.heading h2\s*\{[^}]*font-family:\s*var\(--ps-font-heading/);
  assert.match(landingCss, /\.eyebrow::before\s*\{[^}]*--ps-premium-accent/);
  assert.match(navCss, /\.compactItem\s*\{[^}]*font-family:\s*var\(--ps-font-body/);
  assert.match(navCss, /\.compactItemCurrent\s*\{[^}]*background:\s*var\(--forest/);
  assert.match(navCss, /grid-auto-rows:\s*minmax\(52px, auto\)/);
  assert.match(editorialCss, /\.puppyTone,\s*\.careTone,\s*\.activityTone\s*\{[^}]*--section-accent:\s*var\(--forest\)/);
  assert.match(editorialCss, /\[data-banner-semantic="urgent"\] \.calloutIcon/);
  assert.match(homeCss, /\.home-section-heading h2\)[\s\S]*?font-family:\s*var\(--ps-font-heading/);
  assert.match(home, /getSectionHeroVisual\("home\.hero"\)/);
  assert.match(home, /portalSearchSlot=\{[\s\S]*?<HomePortalSearch/);
});
