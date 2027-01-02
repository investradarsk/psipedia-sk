import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("editorial section tabs use the managed subsection source of truth", () => {
  const tabs = read("components/portal-section-tabs.tsx");
  assert.match(tabs, /section\.subpages\.filter/);
  assert.match(tabs, /subpage\.visible !== false/);
  assert.match(tabs, /portalSubpageHref\(section, subpage\)/);
  assert.match(tabs, /mobileLayout="grid"/);
  assert.match(tabs, /mode="compact"/);
  assert.match(tabs, /current: activeSlug === subpage\.slug/);
  assert.doesNotMatch(tabs, /pred-kupou-psa|zdravie|psie-sporty/);
  assert.doesNotMatch(tabs, /Adresa URL|adminFieldLabels/);
  assert.doesNotMatch(tabs, /\?category=|\?kategoria=|URLSearchParams/);
});

test("managed subsection writes reject technical labels and malformed slugs", () => {
  const store = read("lib/section-store.ts");
  assert.match(store, /adminFieldLabels/);
  assert.match(store, /normalizedLabel\.endsWith\(" adresa url"\)/);
  assert.match(store, /Adresa podsekcie musí byť platný slug bez úvodnej alebo koncovej pomlčky/);
  // Public reads normalize legacy subsection data in memory, without writes.
  assert.match(store, /function parseSubpages/);
  assert.match(store, /Public GET is strictly read-only/);
  assert.doesNotMatch(store, /system:data-repair/);
});

test("section editor keeps subsection name and address in separate fields", () => {
  const editor = read("components/admin-section-editor.tsx");
  assert.match(editor, /<span>Názov<\/span>/);
  assert.match(editor, /value=\{subpage\.label\}/);
  assert.match(
    editor,
    /updateSubpage\(section\.slug, subIndex, \{ label: event\.currentTarget\.value \}\)/,
  );
  assert.match(editor, /<span>Slug \/ adresa<\/span>/);
  assert.match(editor, /value=\{settingsSubpage\.slug\}/);
  assert.match(editor, /updateSubpage\(settingsSection\.slug, settingsTarget\.subIndex, \{/);
});

test("editorial hubs expose direct content before the area directory", () => {
  const hub = read("components/portal-hub.tsx");
  const tabsPosition = hub.indexOf("<PortalSectionTabs section={section}");
  const contentPosition = hub.indexOf("{isEditorialHub && latestContent}");
  const directoryPosition = hub.indexOf("portal-directory");
  assert.ok(tabsPosition >= 0, "hub musí používať spoločné SectionTabs");
  assert.ok(contentPosition > tabsPosition, "obsah musí nasledovať po sekčnej navigácii");
  assert.ok(
    directoryPosition > contentPosition,
    "články musia byť dostupné pred rozcestníkom oblastí",
  );
  assert.match(hub, /featuredArticleSlugs/);
});

test("portal hub callouts cannot pull back over section tabs", () => {
  const css = read("app/design-system.css");
  const hub = read("components/portal-hub.tsx");

  assert.match(
    css,
    /\.portal-section-tabs\s*\+\s*\.care-urgent,\s*\.portal-section-tabs\s*\+\s*\.activity-fit,\s*\.portal-section-tabs\s*\+\s*\.puppy-start\s*\{[\s\S]*?margin-top:\s*var\(--ps-space-stack\);[\s\S]*?\}/,
    "hub callouty musia po SectionTabs rezervovať kladnú vertikálnu medzeru",
  );
  assert.match(
    css,
    /\.portal-section-tabs\s*\+\s*\.portal-topic-body\s*\{[\s\S]*?margin-top:\s*0;[\s\S]*?padding-top:\s*var\(--ps-space-stack\);[\s\S]*?\}/,
    "PortalTopic musí používať jedinú kladnú medzeru bez dvojitého marginu",
  );
  assert.doesNotMatch(
    css,
    /\.portal-section-tabs\s*\+\s*\.shell\s*\{/,
    "spacing nesmie byť naviazaný na globálny shell, ktorý zdieľa aj admin",
  );

  const tabsPosition = hub.indexOf("<PortalSectionTabs section={section}");
  for (const className of ["care-urgent", "activity-fit", "puppy-start"]) {
    assert.ok(
      hub.indexOf(className) > tabsPosition,
      `${className} musí nasledovať po spoločnej sekčnej navigácii`,
    );
  }
});

test("structured topic landing pages keep the section system and active tab", () => {
  const topic = read("components/portal-topic.tsx");
  const editorial = read("components/editorial-section.tsx");
  // Structured topics now delegate to the shared editorial renderer.
  assert.match(
    topic,
    /if \(isStructuredTopic\)\s*return <EditorialSectionTopic section=\{section\} subpage=\{subpage\} articles=\{articles\} pagination=\{pagination\} listingSchemaPath=\{listingSchemaPath\} \/>/,
  );
  assert.match(editorial, /<PortalSectionTabs section=\{section\} activeSlug=\{subpage\.slug\}/);
  assert.match(topic, /subpage\.homeSteps/);
  assert.match(topic, /subpage\.warningSigns/);
  assert.match(topic, /subpage\.expertAdvice/);
  assert.match(topic, /subpage\.serviceLinks/);
  assert.match(topic, /featuredArticleSlugs/);
});

test("section category navigation uses Help-style grid and pages only above six", () => {
  const css = read("components/public-visual-system/public-subcategory-navigator.module.css");
  const nav = read("components/public-visual-system/public-subcategory-navigator.tsx");
  const pager = read("components/public-visual-system/public-subcategory-paged-track.tsx");
  assert.match(nav, /mobileLayout === "grid" && items\.length > PUBLIC_SUBCATEGORY_PAGE_SIZE/);
  assert.match(nav, /styles\.compactGridMobile/);
  assert.match(css, /\.compactGridMobile \.pagedPage/);
  assert.match(css, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /scroll-snap-type:\s*x mandatory/);
  assert.match(pager, /aria-label="Ďalších šesť kategórií"/);
  assert.match(pager, /aria-current=\{index === activePage/);
});

test("SECTION-PUBLIC uses the shared visual foundation without global CSS ownership", () => {
  const section = read("components/editorial-section.tsx");
  const css = read("components/editorial-section.module.css");
  assert.match(section, /UnifiedSectionHero/);
  assert.match(section, /getSectionHeroVisual/);
  assert.match(section, /PublicContentList/);
  assert.match(section, /data-section-subcategories/);
  assert.match(section, /data-section-topic-groups/);
  assert.match(section, /data-section-article-group/);
  assert.match(section, /HorizontalCarouselControls/);
  assert.match(section, /StructuredData/);
  assert.match(section, /buildCollectionPageJsonLd/);
  assert.doesNotMatch(section, /<SectionHero\b/);
  // All three editorial hubs use a five-article preview with a featured lead;
  // individual topic pages still retain their complete article list.
  assert.match(section, /<SectionContentList\s+articles=\{related\}/);
  assert.match(section, /limit=\{5\}\s+featuredLead/);
  assert.match(section, /articles=\{topicArticles\}/);
  assert.match(section, /limit=\{Math\.max\(10, topicArticles\.length\)\}/);
  assert.doesNotMatch(section, /[\u{1F300}-\u{1FAFF}]/u);
  assert.match(css, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(max-width: 390px\)/);
});

test("PUBLIC-HUBS-UX-1 keeps one landing navigator on editorial roots and compact navigation on topic pages", () => {
  const section = read("components/editorial-section.tsx");
  const hubStart = section.indexOf("export async function EditorialSectionHub");
  const topicStart = section.indexOf("export async function EditorialSectionTopic");
  assert.ok(hubStart >= 0 && topicStart > hubStart);
  const hub = section.slice(hubStart, topicStart);
  const topic = section.slice(topicStart);
  assert.match(hub, /data-section-topic-groups/);
  assert.match(hub, /className=\{styles.desktopTopicPicker\}/);
  assert.match(hub, /<PortalSectionTabs section=\{section\}/);
  assert.doesNotMatch(hub, /data-section-topic-card/);
  assert.match(topic, /<PortalSectionTabs section=\{section\} activeSlug=\{subpage\.slug\}/);
});

test("PUBLIC-HUBS-UX-1 keeps one local search on article and breed landings", () => {
  const news = read("app/clanky/page.tsx");
  const breeds = read("app/plemena/page.tsx");
  assert.doesNotMatch(news, /SectionHeroSearch/);
  assert.match(news, /<ArticleBrowser/);
  assert.match(news, /const state = parseArticleArchive\(params\)/);
  assert.match(news, /defaultValue=\{state\.query\}/);
  assert.match(news, /archive=\{\{ state, total: archive\.total, pageSize: archive\.pageSize \}\}/);
  assert.doesNotMatch(breeds, /SectionHeroSearch/);
  assert.match(breeds, /<BreedBrowser/);
  assert.match(breeds, /initialFilters=\{initialFilters\}/);
  // Atlas no longer renders duplicate crawl cards; canonical breed URLs stay in JSON-LD.
  assert.match(breeds, /buildCollectionPageJsonLd/);
  assert.match(breeds, /items: breeds\.map\(\(breed\) => \(\{ name: breed\.name, path:/);
  assert.doesNotMatch(breeds, /<BreedCrawlIndex/);
  assert.doesNotMatch(breeds, /<PublicSubcategoryNavigator/);
});

test("SECTION-PUBLIC preserves urgent health guidance and removes generic puppy template labels", () => {
  const section = read("components/editorial-section.tsx");
  assert.match(section, /Keď ide o čas/);
  assert.match(section, /Má pes akútny problém\?/);
  assert.match(section, /Kedy volať ihneď/);
  assert.match(section, /Nájsť veterinára/);
  assert.match(section, /topicArticles/);
  assert.doesNotMatch(section, /Krok za krokom|Čo urobiť teraz/);
});

test("SECTION-PUBLIC keeps puppies, care and activities on one shared visual contract", () => {
  const section = read("components/editorial-section.tsx");
  const css = read("components/editorial-section.module.css");
  assert.match(section, /function sectionToneClass/);
  assert.match(section, /function HubCallout/);
  assert.match(section, /steniatka:/);
  assert.match(section, /starostlivost:/);
  assert.match(section, /aktivity:/);
  assert.match(section, /sectionToneClass\(sectionSlug\)/);
  assert.match(section, /data-section-subcategories/);
  assert.match(section, /data-section-topic-groups/);
  assert.match(section, /HorizontalCarouselControls/);
  assert.match(css, /\.puppyTone/);
  assert.match(css, /\.careTone/);
  assert.match(css, /\.activityTone/);
  assert.match(css, /--section-accent/);
  assert.match(css, /\.calloutIcon/);
  assert.match(css, /var\(--section-accent-soft\)/);
});

test("SECTION-PUBLIC keeps compact categories visible in mobile groups of six", () => {
  const tabs = read("components/portal-section-tabs.tsx");
  const css = read("components/public-visual-system/public-subcategory-navigator.module.css");
  assert.match(tabs, /styles\.nav/);
  assert.match(tabs, /mobileLayout="grid"/);
  assert.match(css, /\/\* PUBLIC NAV: no hidden horizontal rails/);
  assert.match(tabs, /columns=\{6\}/);
  assert.match(css, /\.compactGridMobile \.pagedTrack/);
  assert.match(css, /\.pagedPage \{ display: contents; \}/);
  assert.match(css, /\.compactTrack \{\s*display: grid;/);
  assert.match(css, /scroll-snap-type:\s*none/);
  assert.match(css, /\.compactItem \{[\s\S]*?min-height:\s*48px/);
  assert.match(
    css,
    /@media \(max-width: 620px\) \{ \.compactTrack \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    css,
    /@media \(max-width: 380px\) \{ \.compactTrack \{ grid-template-columns: minmax\(0, 1fr\)/,
  );
  assert.match(css, /\.compactItemCurrent/);
});

test("SECTION-PUBLIC keeps canonical training taxonomy and legacy redirect compatibility", () => {
  const portal = read("lib/portal.ts");
  const redirect = read("app/aktivity/-vycvik-a-aktivity-trening/route.ts");
  assert.match(portal, /slug:\s*"trening",\s*label:\s*"Tréning"/);
  assert.doesNotMatch(portal, /slug:\s*"-vycvik-a-aktivity-trening"/);
  assert.match(
    redirect,
    /NextResponse\.redirect\(new URL\("\/aktivity\/trening", request\.url\), 301\)/,
  );
});

test("SECTION-PUBLIC upgrades the repository-managed first-days puppy page", () => {
  const portal = read("lib/portal.ts");
  assert.match(portal, /slug:\s*"prve-dni",\s*label:\s*"Prvé dni doma"/);
  assert.match(portal, /Prvé dni doma sú najmä o bezpečí, odpočinku a predvídateľnom režime/);
  assert.match(portal, /seoTitle:\s*"Prvé dni so šteniatkom – pokojný štart doma"/);
  assert.match(portal, /metaDescription:\s*"Praktický prehľad prvých dní so šteniatkom/);
  assert.match(portal, /Zdravie a starostlivosť", href:\s*"\/starostlivost"/);
});

test("ADMIN-CORE navigation validates hierarchy, internal paths and active duplicates", () => {
  const store = read("lib/navigation-store.ts");
  assert.match(store, /normalizeInternalHref/);
  assert.match(store, /Navigácia obsahuje cyklus v parent\/child väzbách/);
  assert.match(store, /Navigácia podporuje iba jednu úroveň podmenu/);
  assert.match(store, /Aktívne položky/);
  assert.match(store, /smerujú na rovnakú adresu/);
  assert.match(store, /parsed\.origin !== "https:\/\/psipedia\.sk"/);
});

test("ADMIN-CORE navigation editor exposes a lightweight structural preview", () => {
  const editor = read("components/admin-navigation-editor.tsx");
  // Admin legacy styling is route-scoped and no longer included in public globals.css.
  const css = read("app/admin/admin-root-extracted.css");
  assert.match(editor, /Preview výslednej štruktúry/);
  assert.match(editor, /Nie je to druhý renderer verejného headeru/);
  assert.match(editor, /previewFamilies/);
  assert.match(editor, /role="alert"/);
  assert.match(css, /\.admin-navigation-preview/);
  assert.match(css, /\.admin-navigation-fields input,[\s\S]*?min-height:\s*44px/);
});

test("ADMIN-CORE preserves the public SiteHeader contract with server-projected navigation", () => {
  const header = read("components/site-header.tsx");
  const projection = read("lib/public-header-navigation.ts");
  const layout = read("app/layout.tsx");
  // Visibility, hierarchy and fallback subpages are now composed on the server,
  // so the client header receives a compact, already-public navigation model.
  assert.match(projection, /navigationItems\.filter\(\(item\) => item\.visible\)/);
  assert.match(projection, /storedChildren\.length \? storedChildren : fallbackChildren/);
  assert.match(projection, /visible\.filter\(\(item\) => !item\.parentId\)/);
  // The D1 navigation query starts before cookie/session work; the already
  // resolved rows are projected on the server after both promises settle.
  assert.match(layout, /const navigationPromise = getNavigationItems\(\)/);
  assert.match(layout, /await Promise\.all\(\[\s*navigationPromise,/);
  assert.match(layout, /buildPublicHeaderNavigation\(navigationRows, portalSections\)/);
  assert.match(header, /const nav = navigationItems;/);
  assert.match(header, /setMenuOpen\(false\)/);
  assert.doesNotMatch(header, /import \{ portalSections \}/);
});

test("paginated editorial topics and breed archive keep schema and canonical page identity aligned", () => {
  const section = read("components/editorial-section.tsx");
  const topic = section.slice(section.indexOf("export async function EditorialSectionTopic"));
  assert.match(topic, /const schemaPath = listingSchemaPath === undefined \? path : listingSchemaPath/);
  assert.match(topic, /schemaPath && topicArticles\.length \? buildCollectionPageJsonLd/);
  assert.match(topic, /path: schemaPath/);
  assert.match(topic, /items: topicArticles\.map\(/);
  assert.match(topic, /\{schema && <StructuredData value=\{schema\} \/>\}/);
  const breeds = read("app/clanky/plemena/page.tsx");
  assert.match(breeds, /indexPagination: true, paginationParam: "strana"/);
  assert.match(breeds, /if \(requestedPage > totalPages\) redirect\(archiveHref\(fciGroup, query, totalPages\)\)/);
  assert.match(breeds, /policy\.index && result\.articles\.length \? buildCollectionPageJsonLd/);
  assert.match(breeds, /path: policy\.canonicalPath/);
  assert.match(breeds, /Strana \{page\} z \{totalPages\}/);
});
