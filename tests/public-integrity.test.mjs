import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const importTs = async (path) => import(pathToFileURL(new URL(path, root).pathname).href);

test("Slovak count formatter handles article forms", async () => {
  const { formatSlovakCount } = await importTs("lib/slovak-count.ts");
  const forms = { one: "článok", few: "články", many: "článkov" };
  assert.equal(formatSlovakCount(1, forms), "1 článok");
  assert.equal(formatSlovakCount(2, forms), "2 články");
  assert.equal(formatSlovakCount(4, forms), "4 články");
  assert.equal(formatSlovakCount(5, forms), "5 článkov");
  assert.equal(formatSlovakCount(13, forms), "13 článkov");
});

test("organization copy cleaner removes only merge-history sentences and preserves paragraphs", async () => {
  const { cleanPublicOrganizationCopy } = await importTs("lib/public-integrity.ts");
  const input = "Pomáhame psom v núdzi a hľadáme im bezpečné domovy.\n\nStarší samostatný profil bol zlúčený, aby sa nepublikoval dvakrát.\n\nVenujeme sa adopciám.";
  assert.equal(
    cleanPublicOrganizationCopy(input),
    "Pomáhame psom v núdzi a hľadáme im bezpečné domovy.\n\nVenujeme sa adopciám.",
  );
});

test("placeholder detector catches obvious production garbage without rejecting normal copy", async () => {
  const { isSuspiciousPlaceholderText, isSuspiciousNumericText } = await importTs("lib/public-integrity.ts");
  assert.equal(isSuspiciousPlaceholderText("gfhfghfghfgh"), true);
  assert.equal(isSuspiciousPlaceholderText("qwerty"), true);
  assert.equal(isSuspiciousPlaceholderText("krátka hladká srsť"), false);
  assert.equal(isSuspiciousNumericText("454545"), true);
  assert.equal(isSuspiciousNumericText("45 cm"), false);
});

test("both historic Banska Bystrica slugs resolve directly to the current article", async () => {
  const { legacyArticleRedirectPath } = await importTs("lib/legacy-public-redirects.ts");
  const current = "banska-bystrica-pravidla-pre-psov-bez-vodzky";
  for (const slug of [
    "banska-bystrica-nove-pravidla-psy-vencoviska",
    "banska-bystrica-riesi-nove-pravidla-pre-psov-majitelia-sa-py",
  ]) {
    assert.equal(legacyArticleRedirectPath(slug), `/novinky/${current}`);
  }
  assert.equal(legacyArticleRedirectPath(current), null);
});

test("legacy malformed article slugs have permanent redirect aliases and cleanup migration", async () => {
  const redirects = await fs.readFile(new URL("../lib/legacy-public-redirects.ts", import.meta.url), "utf8");
  const migration = await fs.readFile(new URL("../drizzle/0058_public_integrity_cleanup.sql", import.meta.url), "utf8");
  for (const slug of [
    "co-pes-nco-pes-nesmie-jestesmie-jest-25-potravin-ktore-mu-mozu-vazne-ublizit",
    "zakladny-vycvik-psat",
    "ako-vybrat-dobreho-chovatela-zdravie-podmienky-chovu-a-otazk",
    "viac-chronickych-ochoreni-moze-vyrazne-skratit-zivot-psa-uka",
    "banska-bystrica-riesi-nove-pravidla-pre-psov-majitelia-sa-py",
  ]) {
    assert.ok(redirects.includes(slug), "missing redirect alias for " + slug);
    assert.ok(migration.includes(slug), "missing cleanup migration for " + slug);
  }
});

test("public route contracts cover help, legacy shelters, lost/found hub and canonical news landing", async () => {
  const help = await fs.readFile(new URL("../components/help-browser.tsx", import.meta.url), "utf8");
  const shelters = await fs.readFile(new URL("../app/adresar/utulky-a-zachrana/page.tsx", import.meta.url), "utf8");
  const lostFound = await fs.readFile(new URL("../app/pomoc-psom/stratene-a-najdene/page.tsx", import.meta.url), "utf8");
  const magazine = await fs.readFile(new URL("../app/clanky/page.tsx", import.meta.url), "utf8");
  assert.match(help, /samostatnom prehľade adopcií/);
  assert.match(shelters, /permanentRedirect\("\/pomoc-psom\/utulky"\)/);
  const reportPage = await fs.readFile(new URL("../components/lost-found-dogs-page.tsx", import.meta.url), "utf8");
  const reportNav = await fs.readFile(new URL("../components/public-visual-system/public-help-category-nav.tsx", import.meta.url), "utf8");
  const reportPaths = await fs.readFile(new URL("../lib/lost-found-dogs.ts", import.meta.url), "utf8");
  assert.match(lostFound, /<LostFoundDogsPage type="all"/);
  assert.match(reportPage, /reportScope=\{type\}/);
  assert.match(reportNav, /dogReportBasePath\("LOST"\)/);
  assert.match(reportNav, /dogReportBasePath\("FOUND"\)/);
  assert.match(reportPaths, /\/pomoc-psom\/stratene-psy/);
  assert.match(reportPaths, /\/pomoc-psom\/najdene-psy/);
  // Editorial naming can change between "Novinky" and "Všetky články";
  // keep the search landing's hero and SEO metadata consistent instead of
  // pinning a historical marketing title.
  const metadataTitle = magazine.match(/buildListingPageMetadata\(\{\s*title:\s*(?:[^\n]*?\s:\s*)?"([^"]+)"/)?.[1];
  const heroTitle = magazine.match(/<UnifiedSectionHero\b[\s\S]*?\btitle="([^"]+)"/)?.[1];
  assert.ok(metadataTitle, "canonical article landing must declare SEO metadata title");
  assert.ok(heroTitle, "canonical article landing must show a hero title");
  assert.equal(heroTitle, metadataTitle, "article hero and metadata must use the same title");
  assert.match(magazine, /getSectionHeroVisual\("section\.novinky"\)/);
});

test("article slug generator no longer hard-cuts the final word", async () => {
  const source = await fs.readFile(new URL("../lib/article-store.ts", import.meta.url), "utf8");
  assert.match(source, /lastWordBoundary/);
  assert.doesNotMatch(source, /replace\(\/\^-\+\|-\+\$\/g, ""\)\s*\.slice\(0, 90\)/);
});

test("public trust language rejects generic verification marketing while keeping concrete value copy", async () => {
  const sources = await Promise.all([
    "app/page.tsx",
    "lib/directory.ts",
    "components/directory-profile-detail.tsx",
    "app/pomoc-psom/page.tsx",
    "components/help-card.tsx",
    "lib/help.ts",
    "components/news-hub.tsx",
    "components/site-header.tsx",
    "components/site-footer.tsx",
    "lib/seo.ts",
  ].map((path) => fs.readFile(new URL(`../${path}`, import.meta.url), "utf8")));

  const combined = sources.join("\n");
  assert.doesNotMatch(combined, /\b(?:Overené|Overená|Overenú|overené|overená|overenú|Preverené|preverené)\b/u);
  assert.doesNotMatch(combined, /Transparentné výzvy/u);
  assert.match(combined, /novinky so zdrojmi a dátumom aktualizácie/);
  assert.match(combined, /Výzvy s uvedeným organizátorom, cieľom a odkazom/);
});

test("public adoption freshness uses confirmation wording backed by auditable timestamps", async () => {
  const catalog = await fs.readFile(new URL("../components/adoption-catalog.tsx", import.meta.url), "utf8");
  const detail = await fs.readFile(new URL("../components/adoption-detail.tsx", import.meta.url), "utf8");
  const adoptionModel = await fs.readFile(new URL("../lib/adoption-detail.ts", import.meta.url), "utf8");

  assert.match(catalog, /Naposledy potvrdená dostupnosť/);
  assert.match(catalog, /Dostupnosť potvrdená:/);
  assert.doesNotMatch(catalog, /Naposledy overené|Posledná kontrola:/);
  assert.match(detail, /dog\.lastVerifiedAt/);
  assert.match(detail, /Naposledy potvrdená dostupnosť:/);
  assert.doesNotMatch(detail, /Overenie profilu|Posledné overenie:/);
  assert.match(detail, /Pred rozhodnutím si aktuálnu dostupnosť potvrďte priamo s organizáciou/);
  assert.match(adoptionModel, /lastVerifiedAt/);
});


test("merged winter paw article links permanently to richer canonical guide", async () => {
  const { legacyArticleRedirectPath } = await importTs("lib/legacy-public-redirects.ts");
  const oldSlug = "zimne-prechadzky-so-psom-ako-chranit-labky-pred-solou-ladom-a-mrazom";
  const canonicalSlug = "zimne-labky-psa-posypova-sol-lad";
  assert.equal(legacyArticleRedirectPath(oldSlug), "/starostlivost/" + canonicalSlug);
  assert.equal(legacyArticleRedirectPath(canonicalSlug), null, "no redirect loop");
  const route=await fs.readFile(new URL("../app/[section]/[slug]/page.tsx",import.meta.url),"utf8");
  assert.match(route,/if \(legacyRedirect\) permanentRedirect\(legacyRedirect\)/);
});

test("consolidated sleep guide resolves to the richer canonical guide", async () => {
  const { legacyArticleRedirectPath } = await importTs("lib/legacy-public-redirects.ts");
  assert.equal(legacyArticleRedirectPath("kolko-hodin-denne-spi-pes-stena-dospely-pes-aj-senior-maju-rozdielne-potreby"), "/starostlivost/kolko-hodin-denne-potrebuje-pes-spat");
  assert.equal(legacyArticleRedirectPath("kolko-hodin-denne-potrebuje-pes-spat"), null);
});


test("consolidated canicross guide keeps historic shares and the featured sport link", async () => {
  const { legacyArticleRedirectPath } = await importTs("lib/legacy-public-redirects.ts");
  const oldSlug = "canicross-so-psom-ako-zacat-aku-vybavu-potrebujete-a-ako-trenovat-bezpecne";
  const canonicalSlug = "canicross-so-psom-ako-zacat";
  assert.equal(legacyArticleRedirectPath(oldSlug), "/aktivity/" + canonicalSlug);
  assert.equal(legacyArticleRedirectPath(canonicalSlug), null, "no redirect loop");
  const route=await fs.readFile(new URL("../app/[section]/[slug]/page.tsx",import.meta.url),"utf8");
  assert.match(route,/if \(legacyRedirect\) permanentRedirect\(legacyRedirect\)/);
  const portal=await fs.readFile(new URL("../lib/portal.ts",import.meta.url),"utf8");
  assert.match(portal, /featuredArticleSlugs: \["canicross-so-psom-ako-zacat",/);
  assert.ok(!portal.includes(oldSlug), "featured links must not point at the retired source");
});
