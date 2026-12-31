import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { normalizeCanonical } from "../lib/content-seo.ts";
import {
  buildCollectionPageJsonLd,
  buildListingPageMetadata,
  resolveListingIndexPolicy,
} from "../lib/listing-seo.ts";
import { SITE_URL } from "../lib/seo.ts";
import { helpListing, helpListingHref } from "../lib/help-listing.ts";

function canonical(metadata) {
  return metadata.alternates?.canonical;
}

test("SEO-RECOVERY-1 clean listing is index/follow with a self canonical", () => {
  const metadata = buildListingPageMetadata({
    title: "Veterinári",
    description: "Veterinári na Slovensku.",
    path: "/adresar/veterinari",
  });
  assert.equal(metadata.robots?.index, true);
  assert.equal(metadata.robots?.follow, true);
  assert.equal(canonical(metadata), `${SITE_URL}/adresar/veterinari`);
});

test("SEO-RECOVERY-1 filter, search and sort URLs are noindex/follow with a clean canonical", () => {
  const cases = [
    ["/adresar/veterinari", { region: "Nitriansky kraj" }],
    ["/clanky", { hladat: "labrador" }],
    ["/podujatia", { termin: "vsetky" }],
    ["/plemena", { fciGroup: "8" }],
    ["/recenzie", { typ: "produkty" }],
    ["/pomoc-psom/adopcia", { kraj: "Nitriansky kraj" }],
    ["/pomoc-psom/stratene-psy", { region: "Nitriansky kraj" }],
    ["/pomoc-psom/najdene-psy", { q: "labrador" }],
    ["/mapa", { category: "services", region: "Nitriansky kraj" }],
    ["/adresar/veterinari", { sort: "name-asc" }],
  ];
  for (const [path, searchParams] of cases) {
    const metadata = buildListingPageMetadata({
      title: "Listing",
      description: "Listing description.",
      path,
      searchParams,
    });
    assert.equal(metadata.robots?.index, false, path);
    assert.equal(metadata.robots?.follow, true, path);
    assert.equal(canonical(metadata), `${SITE_URL}${path}`, path);
  }
});

test("SEO-RECOVERY-1 directory page-only pagination keeps stable indexable discovery", () => {
  const clean = resolveListingIndexPolicy("/adresar/veterinari", { page: "1" }, { indexPagination: true });
  assert.equal(clean.kind, "clean");
  assert.equal(clean.canonicalPath, "/adresar/veterinari");

  const pageTwo = resolveListingIndexPolicy("/adresar/veterinari", { page: "2" }, { indexPagination: true });
  assert.deepEqual(pageTwo, {
    kind: "pagination",
    index: true,
    follow: true,
    canonicalPath: "/adresar/veterinari?page=2",
    page: 2,
  });
  const metadata = buildListingPageMetadata({
    title: "Veterinári",
    description: "Veterinári na Slovensku.",
    path: "/adresar/veterinari",
    searchParams: { page: "2" },
    indexPagination: true,
  });
  assert.equal(metadata.robots?.index, true);
  assert.equal(metadata.robots?.follow, true);
  assert.equal(canonical(metadata), `${SITE_URL}/adresar/veterinari?page=2`);

  const mixed = resolveListingIndexPolicy(
    "/adresar/veterinari",
    { page: "2", region: "Nitriansky kraj" },
    { indexPagination: true },
  );
  assert.equal(mixed.kind, "query");
  assert.equal(mixed.index, false);
  assert.equal(mixed.canonicalPath, "/adresar/veterinari");
});

test("SEO-RECOVERY-1 alternate pagination parameter supports adoption catalog discovery", () => {
  const pageTwo = resolveListingIndexPolicy(
    "/pomoc-psom/adopcia",
    { strana: "2" },
    { indexPagination: true, paginationParam: "strana" },
  );
  assert.equal(pageTwo.kind, "pagination");
  assert.equal(pageTwo.canonicalPath, "/pomoc-psom/adopcia?strana=2");
  const filteredPage = resolveListingIndexPolicy(
    "/pomoc-psom/adopcia",
    { strana: "2", kraj: "Nitriansky kraj" },
    { indexPagination: true, paginationParam: "strana" },
  );
  assert.equal(filteredPage.kind, "query");
  assert.equal(filteredPage.canonicalPath, "/pomoc-psom/adopcia");
});

test("SEO-RECOVERY-1 manual content canonical strips query and fragment", () => {
  assert.equal(
    normalizeCanonical("https://psipedia.sk/clanky/test?utm_source=spam#fragment"),
    "https://psipedia.sk/clanky/test",
  );
  assert.equal(
    normalizeCanonical("/podujatia/test?termin=vsetky#detail"),
    "https://psipedia.sk/podujatia/test",
  );
});

test("SEO-RECOVERY-1 listing routes delegate query indexability to the shared policy", () => {
  const sources = [
    "../app/adresar/page.tsx",
    "../app/adresar/[category]/page.tsx",
    "../app/plemena/page.tsx",
    "../app/clanky/page.tsx",
    "../app/[section]/page.tsx",
    "../app/[section]/[slug]/page.tsx",
    "../app/pomoc-psom/adopcia/page.tsx",
    "../app/pomoc-psom/stratene-psy/page.tsx",
    "../app/pomoc-psom/najdene-psy/page.tsx",
    "../app/mapa/page.tsx",
  ].map((path) => fs.readFileSync(new URL(path, import.meta.url), "utf8"));
  for (const source of sources) {
    assert.match(source, /buildListingPageMetadata|resolveListingIndexPolicy/);
  }
});

test("SEO-RECOVERY-1 event time links preserve filters and remain noindex/follow", () => {
  const source = fs.readFileSync(new URL("../components/event-calendar.tsx", import.meta.url), "utf8");
  assert.match(source, /function timeHref\(value: EventTimeFilter\)/);
  assert.match(source, /href:\s*timeHref\(value\)/);
  assert.match(source, /<PublicSubcategoryNavigator/);
  const sharedNavigator = fs.readFileSync(new URL("../components/public-visual-system/public-subcategory-navigator.tsx", import.meta.url), "utf8");
  assert.match(sharedNavigator, /href=\{item\.href\}/);
  assert.match(source, /params\.delete\("termin"\)/);
  assert.match(source, /eventTimeFilterParam\(value\)/);
  // The calendar now changes periods client-side. The active ARIA state must
  // follow the visible period, not the initial server-rendered value.
  assert.match(source, /current:\s*view\.time\s*===\s*value/);
  assert.match(sharedNavigator, /aria-current=\{item\.current \? "page" : undefined\}/);
  assert.match(source, /clickNavigate\(event,\s*timeHref\(value\),\s*\{\s*\.\.\.view,\s*time:\s*value\s*\}\)/);

  const filtered = buildListingPageMetadata({
    title: "Podujatia",
    description: "Filtrované podujatia.",
    path: "/podujatia",
    searchParams: { termin: "ukoncene" },
  });
  assert.equal(filtered.robots?.index, false);
  assert.equal(filtered.robots?.follow, true);
  assert.equal(canonical(filtered), SITE_URL + "/podujatia");
});

test("SEO-RECOVERY-1 crawler access remains open for filtered URLs and named search bots", () => {
  const source = fs.readFileSync(new URL("../app/robots.ts", import.meta.url), "utf8");
  for (const crawler of ["Googlebot", "OAI-SearchBot", "ChatGPT-User", "GPTBot"]) {
    assert.match(source, new RegExp(crawler));
  }
  assert.doesNotMatch(source, /region|district|city|termin|fciGroup|sort|order/);
});

test("SEO-RECOVERY-1 retired /tema routes permanently redirect without creating duplicate metadata", () => {
  const source = fs.readFileSync(new URL("../app/tema/[slug]/page.tsx", import.meta.url), "utf8");
  const targets = fs.readFileSync(new URL("../lib/article-category-routes.ts", import.meta.url), "utf8");
  const sitemap = fs.readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  assert.match(source, /legacyTopicRedirectHref\(slug\)/);
  assert.match(source, /permanentRedirect\(destination\)/);
  assert.match(source, /if \(!destination\) notFound\(\)/);
  assert.doesNotMatch(source, /buildPageMetadata|openGraph:/);
  assert.doesNotMatch(sitemap, /sitemapEntry\(\x60\/tema\//);
  for (const target of [
    "/clanky?tema=zdravie", "/clanky?tema=vyziva",
    "/clanky?tema=vycvik", "/clanky?tema=zivot-so-psom",
  ]) assert.ok(targets.includes(target));
});

test("SEO-RECOVERY-1 preserves sitemap runtime safety and >1000 corpus coverage regression", () => {
  const runtime = fs.readFileSync(new URL("../lib/sitemap-runtime.ts", import.meta.url), "utf8");
  const sitemapTest = fs.readFileSync(new URL("./sitemap-seo.test.mjs", import.meta.url), "utf8");
  assert.match(runtime, /SITEMAP_MAX_D1_CONCURRENCY = 1/);
  assert.match(runtime, /for \(const item of stages\)/);
  const runtimeCode = runtime.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(runtimeCode, /Promise\.all\s*\(/);
  assert.match(sitemapTest, /not capped at 500 or 1000/);
  assert.match(sitemapTest, /profil-1205/);
  assert.match(sitemapTest, /beyond 1000 rows/);
});

test("SEO pagination: help categories keep distinct canonical page cards and suppress filtered collection schema", () => {
  const path = "/pomoc-psom/docasna-opatera";
  const cards = Array.from({ length: 25 }, (_, index) => ({
    id: index + 1,
    slug: `test-${index + 1}`,
    title: `Pes ${index + 1}`,
    category: "docasna-opatera",
    resolved: false,
    urgent: false,
  }));
  const first = helpListing(cards, { category: "docasna-opatera" });
  const second = helpListing(cards, { category: "docasna-opatera", page: 2 });
  assert.equal(first.items.length, 12);
  assert.equal(second.items.length, 12);
  assert.ok(first.items.every((item) => !second.items.some((other) => other.id === item.id)));

  const policy = resolveListingIndexPolicy(path, { page: "2" }, { indexPagination: true });
  assert.equal(policy.kind, "pagination");
  assert.equal(policy.canonicalPath, `${path}?page=2`);
  const schema = buildCollectionPageJsonLd({
    name: "Dočasná opatera",
    description: "Test stránkovania",
    path: policy.canonicalPath,
    breadcrumbs: [{ name: "Dočasná opatera", path: policy.canonicalPath }],
    items: second.items.map((item) => ({ name: item.title, path: `${path}/${item.slug}` })),
  });
  const collection = schema["@graph"].find((item) => item["@type"] === "CollectionPage");
  const list = schema["@graph"].find((item) => item["@type"] === "ItemList");
  assert.equal(collection.url, SITE_URL + path + "?page=2");
  assert.equal(collection["@id"], SITE_URL + path + "?page=2#collection");
  assert.equal(list.numberOfItems, 12);
  assert.equal(list.itemListElement[0].item, SITE_URL + path + "/test-13");
  assert.equal(list.itemListElement.at(-1).item, SITE_URL + path + "/test-24");

  const filtered = resolveListingIndexPolicy(path, { page: "2", q: "žiadny" }, { indexPagination: true });
  assert.equal(filtered.index, false);
  assert.equal(filtered.canonicalPath, path);
  const outOfRange = helpListing(cards, { category: "docasna-opatera", page: 98 });
  assert.equal(outOfRange.page, 3);
  assert.equal(helpListingHref(path, { page: outOfRange.page }), path + "?page=3#help-results-heading");

  const source = fs.readFileSync(new URL("../app/pomoc-psom/[category]/page.tsx", import.meta.url), "utf8");
  assert.match(source, /indexPagination:\s*true/);
  assert.match(source, /policy\.index\s*&&\s*listing\.items\.length\s*>\s*0\s*\?/);
  assert.match(source, /path:\s*policy\.canonicalPath/);
  assert.match(source, /if\s*\(initialPage !== listing\.page\)\s*\{\s*redirect\(helpListingHref/);
  assert.match(source, /NOINDEX_FOLLOW_ROBOTS/);
});

test("SEO pagination: clean event page links omit the automatically selected calendar month", () => {
  const results = fs.readFileSync(new URL("../components/event-listing-results.tsx", import.meta.url), "utf8");
  const calendar = fs.readFileSync(new URL("../components/event-calendar.tsx", import.meta.url), "utf8");
  const landing = fs.readFileSync(new URL("../components/events-page.tsx", import.meta.url), "utf8");
  assert.match(results, /keepCalendarMonth = false/);
  assert.match(results, /if \(keepCalendarMonth\) params\.set\("kalendar", calendarMonth\)/);
  assert.match(calendar, /keepCalendarMonth=\{calendarExplicit \|\| visibleMonth !== \(month \|\| todayMonth\)\}/);
  assert.match(landing, /initialCalendarExplicit=\{initialCalendarExplicit\}/);
  const path = "/podujatia/vystavy";
  const pagePolicy = resolveListingIndexPolicy(path, { strana: "2" }, { indexPagination: true, paginationParam: "strana" });
  assert.equal(pagePolicy.index, true);
  assert.equal(pagePolicy.canonicalPath, path + "?strana=2");
  for (const searchParams of [{ kalendar: "2027-01" }, { q: "agility" }, { termin: "vsetky" }]) {
    const policy = resolveListingIndexPolicy(path, { ...searchParams, strana: "2" }, { indexPagination: true, paginationParam: "strana" });
    assert.equal(policy.index, false);
    assert.equal(policy.canonicalPath, path);
  }
});
