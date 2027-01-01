import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import {
  SEARCH_MAX_PAGE,
  SEARCH_MAX_VISIBLE_RESULTS,
  SEARCH_PAGE_SIZE,
  applyPortalSearchFilterOverrides,
  normalizePortalSearch,
  parsePortalSearchLocationFilter,
  parsePortalSearchQuery,
  parsePortalSearchTypeFilter,
  portalSearchTypeFilterFromParsed,
  scorePortalSearchItem,
  stablePortalSearchSort,
  tokenizePortalSearch,
  veterinarySearchScopeNote,
} from "../lib/portal-search-query.ts";
import {
  buildPortalSearchQuerySpecsForTest,
  filterPortalSearch,
  portalSearchFallbacks,
  portalSearchMapHref,
} from "../lib/portal-search.ts";

import { articleTopicLabel, searchArticleTopicLabel } from "../lib/article-card-presentation.ts";

test("search article badges match canonical public article cards", () => {
  for (const [section, label] of [
    ["steniatka", "Šteniatka"],
    ["starostlivost", "Zdravie a starostlivosť"],
    ["aktivity", "Výcvik a aktivity"],
    ["recenzie", "Recenzie a testy"],
    ["clanky", "Život so psom"],
    ["novinky", "Veda"],
  ]) {
    const item = {
      href: `/${section}/fixture`,
      type: section === "novinky" ? "Novinka" : "Článok",
      category: "Život so psom",
      newsCategory: "veda-a-zdravie",
    };
    assert.equal(searchArticleTopicLabel(item), label);
    assert.equal(searchArticleTopicLabel(item), articleTopicLabel({
      portalSection: section,
      category: item.category,
      newsCategory: item.newsCategory,
    }));
  }
  assert.equal(searchArticleTopicLabel({ href: "/clanky/test", type: "Článok" }), "Článok");
  assert.equal(searchArticleTopicLabel({ href: "/novinky/test", type: "Novinka" }), "Zo sveta psov");
});

test("normalization removes Slovak diacritics, case and repeated whitespace", () => {
  assert.equal(normalizePortalSearch("  VETERINÁR   v   TRNAVE  "), "veterinar v trnave");
  assert.deepEqual(tokenizePortalSearch("  Psí   hotel Nitra  "), ["psi", "hotel", "nitra"]);
});

test("directory service synonyms are centralized and parse required variants", () => {
  for (const query of ["veterinár Trnava", "veterinar trnava", "veterina Trnava", "veterinárna klinika Trnava", "veterinárna ambulancia Trnava"]) {
    const parsed = parsePortalSearchQuery(query);
    assert.equal(parsed.directoryCategory, "veterinari", query);
    assert.equal(parsed.entityIntent, "directory", query);
    assert.equal(parsed.location?.city, "Trnava", query);
  }
  assert.equal(parsePortalSearchQuery("psí hotel Nitra").directoryCategory, "hotely-a-opatrovanie");
  assert.equal(parsePortalSearchQuery("tréner psov Bratislava").directoryCategory, "treneri");
});

test("location parser understands Slovak prepositions and common locatives", () => {
  const trnava = parsePortalSearchQuery("veterinár v Trnave");
  assert.equal(trnava.directoryCategory, "veterinari");
  assert.equal(trnava.location?.city, "Trnava");
  assert.equal(trnava.location?.district, "Trnava");
  assert.equal(trnava.location?.region, "Trnavský kraj");
  assert.deepEqual(trnava.residualTokens, []);

  assert.equal(parsePortalSearchQuery("tréner psov v Bratislave").location?.city, "Bratislava");
  assert.equal(parsePortalSearchQuery("výstava psov v Košiciach").location?.city, "Košice");
  assert.equal(parsePortalSearchQuery("psí hotel v Nitre").location?.city, "Nitra");
});

test("URL filter overrides are canonical, clearable and stable across reloads", () => {
  const inferred = parsePortalSearchQuery("veterinár v Trnave");
  assert.equal(portalSearchTypeFilterFromParsed(inferred), "veterinari");

  const changed = applyPortalSearchFilterOverrides(inferred, {
    typeProvided: true,
    type: "treneri",
    locationProvided: true,
    location: "mesto:Nitra",
  });
  assert.equal(changed.directoryCategory, "treneri");
  assert.equal(changed.entityIntent, "directory");
  assert.equal(changed.location?.level, "city");
  assert.equal(changed.location?.city, "Nitra");
  assert.deepEqual(changed.contentTokens, ["trener"]);

  const clearedLocation = applyPortalSearchFilterOverrides(inferred, {
    locationProvided: true,
    location: "",
  });
  assert.equal(clearedLocation.location, null);
  assert.equal(clearedLocation.directoryCategory, "veterinari");

  const clearedType = applyPortalSearchFilterOverrides(inferred, {
    typeProvided: true,
    type: "",
  });
  assert.equal(clearedType.directoryCategory, null);
  assert.equal(clearedType.entityIntent, null);
  assert.equal(clearedType.location?.city, "Trnava");
  assert.deepEqual(clearedType.contentTokens, ["veterinar"]);

  assert.equal(parsePortalSearchTypeFilter("event:Výstava")?.eventType, "Výstava");
  assert.equal(parsePortalSearchTypeFilter("unknown"), null);
  assert.equal(parsePortalSearchLocationFilter("okres Trnava")?.level, "district");
  assert.equal(parsePortalSearchLocationFilter("okres:Trnava")?.level, "district");
  assert.equal(parsePortalSearchLocationFilter("kraj Trnavský kraj")?.level, "region");
  assert.equal(parsePortalSearchLocationFilter("mesto:Trnava")?.level, "city");
});

test("search hands local intent to the existing map query contract only for supported entities", () => {
  const vet = portalSearchMapHref(parsePortalSearchQuery("veterinár v Trnave"));
  assert.equal(
    vet,
    "/mapa?category=services&subcategory=veterinari&region=Trnavsk%C3%BD+kraj&district=Trnava&city=Trnava",
  );

  const event = portalSearchMapHref(parsePortalSearchQuery("výstava psov v Košiciach"));
  assert.equal(
    event,
    "/mapa?category=events&eventType=V%C3%BDstava&region=Ko%C5%A1ick%C3%BD+kraj&city=Ko%C5%A1ice",
  );

  assert.equal(portalSearchMapHref(parsePortalSearchQuery("pes na adopciu Trnava")), null);
});

test("event, breed and article-shaped queries preserve useful residual text", () => {
  const event = parsePortalSearchQuery("výstava psov Košice");
  assert.equal(event.entityIntent, "event");
  assert.equal(event.eventType, "Výstava");
  assert.equal(event.location?.city, "Košice");

  const breed = parsePortalSearchQuery("labradorský retriever");
  assert.equal(breed.entityIntent, null);
  assert.deepEqual(breed.contentTokens, ["labradorsky", "retriever"]);

  const article = parsePortalSearchQuery("ako čistiť psovi zuby");
  assert.equal(article.entityIntent, null);
  assert.deepEqual(article.contentTokens, ["ako", "cistit", "psovi", "zuby"]);
});

test("ranking follows exact title, local service, wider location, prefix, service and content order", () => {
  const exactParsed = parsePortalSearchQuery("VetPoint Trnava");
  assert.equal(scorePortalSearchItem({ title: "VetPoint Trnava", kind: "directory", category: "veterinari", city: "Trnava" }, exactParsed), 0);

  const localParsed = parsePortalSearchQuery("veterinár Trnava");
  assert.equal(scorePortalSearchItem({ title: "Ambulancia Alfa", kind: "directory", category: "veterinari", city: "Trnava", region: "Trnavský kraj" }, localParsed), 10);
  assert.equal(scorePortalSearchItem({ title: "Ambulancia Beta", kind: "directory", category: "veterinari", city: "Piešťany", region: "Trnavský kraj" }, localParsed), 20);
  assert.equal(scorePortalSearchItem({ title: "Veterinár Trnava nonstop", kind: "article", haystack: "poradňa" }, localParsed), 30);

  const serviceParsed = parsePortalSearchQuery("pohotovosť Nitra");
  assert.equal(scorePortalSearchItem({ title: "Klinika Nitra", kind: "directory", city: "Nitra", services: "Pohotovosť chirurgia", haystack: "Nitra" }, serviceParsed), 40);

  const contentParsed = parsePortalSearchQuery("ako čistiť psovi zuby");
  assert.equal(scorePortalSearchItem({ title: "Dentálna hygiena psa", kind: "article", haystack: "Ako čistiť psovi zuby bezpečne" }, contentParsed), 70);
});

test("stable ranking never uses commercial or verification state", () => {
  const parsed = parsePortalSearchQuery("veterinár Trnava");
  const organic = [
    { href: "/b", title: "Beta", score: scorePortalSearchItem({ title: "Beta", kind: "directory", category: "veterinari", city: "Trnava" }, parsed) },
    { href: "/a", title: "Alfa", score: scorePortalSearchItem({ title: "Alfa", kind: "directory", category: "veterinari", city: "Trnava" }, parsed) },
  ];
  assert.deepEqual(stablePortalSearchSort(organic).map((item) => item.title), ["Alfa", "Beta"]);

  const source = readFileSync(new URL("../lib/portal-search.ts", import.meta.url), "utf8");
  assert.equal(source.includes("getPublishedDirectoryProfiles"), false);
  assert.equal(/\bfeatured\b/.test(source), false);
  assert.equal(/\bverified\b/.test(source), false);
});

test("an exact profile remains eligible beyond an old 500-item corpus boundary", () => {
  const filler = Array.from({ length: 1_800 }, (_, index) => ({
    href: `/adresar/veterinari/filler-${index}`,
    title: `Ambulancia ${String(index).padStart(4, "0")}`,
    type: "Veterinár",
    description: "Trnava",
    keywords: "veterinar trnava",
  }));
  const target = {
    href: "/adresar/veterinari/search-target",
    title: "SEARCH Target 1801",
    type: "Veterinár",
    description: "Trnava",
    keywords: "veterinar trnava",
  };
  const result = filterPortalSearch([...filler, target], "SEARCH Target 1801", 24);
  assert.equal(result[0]?.href, target.href);
});


test("required breed, article and nonsense scenarios produce deterministic outcomes", () => {
  const items = [
    { href: "/plemena/labradorsky-retriever", title: "Labradorský retriever", type: "Plemeno", description: "Retríver", keywords: "FCI retriever" },
    { href: "/starostlivost/ako-cistit-psovi-zuby", title: "Ako čistiť psovi zuby", type: "Článok", description: "Praktický návod", keywords: "dentálna hygiena zuby" },
  ];
  assert.equal(filterPortalSearch(items, "labradorský retriever", 24)[0]?.href, "/plemena/labradorsky-retriever");
  assert.equal(filterPortalSearch(items, "ako čistiť psovi zuby", 24)[0]?.href, "/starostlivost/ako-cistit-psovi-zuby");
  assert.deepEqual(filterPortalSearch(items, "zzzxxyy-no-search-result", 24), []);
});

test("pagination is explicitly bounded and keeps a stable page contract", () => {
  assert.equal(SEARCH_PAGE_SIZE, 24);
  assert.equal(SEARCH_MAX_PAGE, 20);
  assert.equal(SEARCH_MAX_VISIBLE_RESULTS, 480);
});


test("bounded D1 query specs stay below platform bind and SQL-size limits", () => {
  const specs = buildPortalSearchQuerySpecsForTest("jeden dva tri styri pat sest sedem osem", SEARCH_MAX_VISIBLE_RESULTS);
  assert.ok(specs.length >= 6);
  for (const spec of specs) {
    assert.ok(spec.bindingCount <= 100, `binding count ${spec.bindingCount}`);
    assert.ok(new TextEncoder().encode(spec.sql).byteLength <= 100_000, `SQL bytes ${new TextEncoder().encode(spec.sql).byteLength}`);
    assert.match(spec.sql, /LIMIT 480$/);
  }
});

test("recognized entity type scopes server queries while clearing it restores cross-type search", () => {
  const scoped = buildPortalSearchQuerySpecsForTest("veterinár v Trnave", SEARCH_MAX_VISIBLE_RESULTS);
  assert.equal(scoped.length, 1);
  assert.match(scoped[0].sql, /FROM directory_profiles p/);

  const cleared = buildPortalSearchQuerySpecsForTest(
    "veterinár v Trnave",
    SEARCH_MAX_VISIBLE_RESULTS,
    { typeProvided: true, type: "" },
  );
  assert.ok(cleared.length >= 2);
  assert.ok(cleared.some((spec) => /FROM directory_profiles p/.test(spec.sql)));
  assert.ok(cleared.some((spec) => /FROM managed_articles a/.test(spec.sql)));
});

test("inferred and explicit city filters do not include district or regional matches", () => {
  const query = "veterinár Zlaté Moravce";
  const where = (location) => buildPortalSearchQuerySpecsForTest(query, 24, location === undefined
    ? {}
    : { locationProvided: true, location })[0].sql.split("WHERE p.status")[1].split("ORDER BY")[0];

  const city = where("Zlaté Moravce");
  assert.equal(where(), city);
  assert.match(city, /p\.city[\s\S]* = \?/);
  assert.doesNotMatch(city, /p\.district|p\.region| LIKE /);
  assert.match(where("mesto:Bratislava"), /p\.city[\s\S]* = \? OR [\s\S]* LIKE \?/);
  assert.doesNotMatch(where("mesto:Bratislava"), /p\.district|p\.region/);
  const district = where("okres:Zlaté Moravce");
  assert.match(district, /p\.district[\s\S]* AND [\s\S]*p\.region/);
  assert.doesNotMatch(district, /p\.city/);
  const region = where("kraj:Nitriansky kraj");
  assert.match(region, /p\.region/);
  assert.doesNotMatch(region, /p\.district|p\.city/);
  assert.doesNotMatch(where(""), /p\.city|p\.district|p\.region/);
});

test("URL-filtered query specs keep SEARCH-1 SQL, binding and visibility caps", () => {
  const specs = buildPortalSearchQuerySpecsForTest(
    "pohotovosť",
    SEARCH_MAX_VISIBLE_RESULTS,
    {
      typeProvided: true,
      type: "veterinari",
      locationProvided: true,
      location: "mesto:Trnava",
    },
  );
  assert.ok(specs.length >= 1);
  for (const spec of specs) {
    assert.ok(spec.bindingCount <= 100, `binding count ${spec.bindingCount}`);
    assert.ok(new TextEncoder().encode(spec.sql).byteLength <= 100_000);
    assert.match(spec.sql, /LIMIT 480$/);
  }
});

test("zero-result local service fallback broadens only to relevant directory scope", () => {
  const parsed = parsePortalSearchQuery("veterinár v Trnave");
  const fallbacks = portalSearchFallbacks(parsed);
  assert.equal(fallbacks[0]?.href, "/adresar/veterinari?region=Trnavsk%C3%BD+kraj&district=Trnava");
  assert.equal(fallbacks[1]?.href, "/adresar/veterinari");
  assert.equal(fallbacks.some((item) => item.href === "/clanky"), false);
});

test("search page keeps noindex, follow and does not add a canonical", () => {
  const source = readFileSync(new URL("../app/hladat/page.tsx", import.meta.url), "utf8");
  assert.match(source, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/);
  assert.equal(source.includes("canonical:"), false);
});


test("free text explicitly distinguishes city, district and region",()=>{
 for(const [query,scope,canonical] of [
   ["veterinár v meste Trnave","city","Trnava"],
   ["veterinár okres Trnava","district","Trnava"],
   ["veterinár v okrese Trnava","district","Trnava"],
   ["veterinár kraj Trnavský","region","Trnavský kraj"],
   ["veterinár v Trnavskom kraji","region","Trnavský kraj"],
 ]) {
   const parsed=parsePortalSearchQuery(query);
   assert.equal(parsed.location?.level,scope,query);
   assert.equal(parsed.location?.[scope],canonical,query);
   assert.deepEqual(parsed.residualTokens,[],query);
 }
});

test("veterinary search labels documented livestock care without guessing dog care",()=>{
 assert.match(veterinarySearchScopeNote("Služby pre hospodárske zvieratá a veľkochovy."), /Overte si, či ošetruje aj psy/);
 assert.equal(veterinarySearchScopeNote("Farmakológia a farmaceutické poradenstvo pre psy"),"");
 assert.equal(veterinarySearchScopeNote("Ambulancia pre psy a mačky"),"");
 assert.match(veterinarySearchScopeNote("",'["hovädzí dobytok"]'), /hospodárske zvieratá/);
 assert.equal(veterinarySearchScopeNote("Prevencia a diagnostika psov a ďalších zvierat.", '["Hospodárske zvieratá"]'), "Profil uvádza aj služby pre hospodárske zvieratá.");
 assert.equal(veterinarySearchScopeNote("Ošetruje spoločenské aj hospodárske zvieratá."), "Profil uvádza aj služby pre hospodárske zvieratá.");
 assert.match(veterinarySearchScopeNote("Poskytuje veterinárne služby pre farmy a veľkochovy hospodárskych zvierat."), /Overte si, či ošetruje aj psy/);
});


test("actual server SQL keeps city, district and region results distinct",()=>{
 const db=new DatabaseSync(":memory:");
 try {
 db.exec(`CREATE TABLE directory_profiles(id INTEGER PRIMARY KEY, slug TEXT, name TEXT, category TEXT, status TEXT, archived_at TEXT, excerpt TEXT, description TEXT, city TEXT, district TEXT, region TEXT, address TEXT);
 CREATE TABLE directory_profile_service_texts(profile_id INTEGER, item_order INTEGER, service_text TEXT);
 CREATE TABLE directory_profile_qualifications(profile_id INTEGER, item_order INTEGER, qualification_text TEXT);
 INSERT INTO directory_profiles VALUES
 (1,'trnava','ScopeQA Mestská ambulancia','veterinari','published',NULL,'Psy','ScopeQA','Trnava','Trnava','Trnavský kraj',''),
 (2,'biely-kostol','ScopeQA Okresná ambulancia','veterinari','published',NULL,'Psy','ScopeQA','Biely Kostol','Trnava','Trnavský kraj',''),
 (3,'velky-meder','ScopeQA Hospodárske zvieratá','veterinari','published',NULL,'Veterinárne služby pre hospodárske zvieratá.','ScopeQA','Veľký Meder','Dunajská Streda','Trnavský kraj',''),
 (4,'nitra','ScopeQA Iný kraj','veterinari','published',NULL,'Psy','ScopeQA','Nitra','Nitra','Nitriansky kraj',''),
 (5,'draft','ScopeQA Koncept','veterinari','draft',NULL,'Psy','ScopeQA','Trnava','Trnava','Trnavský kraj','');`);
 const read=(query,filters={})=>{
   const spec=buildPortalSearchQuerySpecsForTest(query,24,filters)[0];
   return db.prepare(spec.sql).all(...spec.bindings).map(row=>row.href).sort();
 };
 assert.deepEqual(read("veterinár v Trnave"),["/adresar/veterinari/trnava"]);
 assert.deepEqual(read("veterinár okres Trnava"),["/adresar/veterinari/biely-kostol","/adresar/veterinari/trnava"]);
 assert.deepEqual(read("veterinár v Trnavskom kraji"),["/adresar/veterinari/biely-kostol","/adresar/veterinari/trnava","/adresar/veterinari/velky-meder"]);
 assert.deepEqual(read("veterinár v Trnave",{locationProvided:true,location:"okres:Trnava"}),["/adresar/veterinari/biely-kostol","/adresar/veterinari/trnava"]);
 const eventSpec=buildPortalSearchQuerySpecsForTest("výstava okres Trnava",24)[0];
 assert.match(eventSpec.sql,/json_each\(\?\)/);
 assert.ok(eventSpec.bindings.some(value=>typeof value==="string"&&value.startsWith("[")&&JSON.parse(value).includes("biely kostol")));
 } finally {db.close();}
});

test("actual global article SQL finds a canonical slug despite an inflected headline", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE managed_articles (
      slug TEXT, title TEXT, excerpt TEXT, intro TEXT, focus_keyword TEXT,
      category TEXT, portal_section TEXT, portal_subpage TEXT, status TEXT,
      published_at TEXT, image_url TEXT, news_category TEXT
    );
    INSERT INTO managed_articles VALUES
      ('leila-fixture-kapitola','Dvojmesačnú Leilu odmietli','Zodpovednosť za zviera','',NULL,'novinky','novinky','ochrana-a-pravo','published','2026-01-01T00:00:00Z','','ochrana-a-pravo'),
      ('leila-fixture-old','Príbeh zvieraťa',NULL,NULL,NULL,NULL,'starostlivost','','scheduled','2025-01-01T00:00:00Z','',''),
      ('leila-fixture-future','Pripravovaná správa','','','','novinky','novinky','','scheduled','9999-01-01T00:00:00Z','',''),
      ('leila-fixture-draft','Koncept','','','','novinky','novinky','','draft','2025-01-01T00:00:00Z','',''),
      ('independent-clanok','Príbeh iného zvieraťa','','','','novinky','novinky','','published','2025-01-01T00:00:00Z','',''),
      ('ordinary-title-hit','LEILA v príbehu','','','','novinky','novinky','','published','2025-01-01T00:00:00Z','','');`);
    const search = (query) => {
      const spec = buildPortalSearchQuerySpecsForTest(query, 24)
        .find((candidate) => candidate.sql.includes("FROM managed_articles a"));
      assert.ok(spec, query);
      return db.prepare(spec.sql).all(...spec.bindings);
    };
    for (const query of ["Leila", "LEILA", "Leíla"]) {
      const rows = search(query);
      assert.deepEqual(rows.map((row) => row.href).sort(), [
        "/novinky/leila-fixture-kapitola",
        "/novinky/ordinary-title-hit",
        "/starostlivost/leila-fixture-old",
      ]);
      assert.equal(rows[0].href, "/novinky/ordinary-title-hit", "headline ranks before a slug-only match");
      assert.equal(rows[0].source_total, 3);
    }
    assert.deepEqual(search("Leila kapitola").map((row) => row.href), ["/novinky/leila-fixture-kapitola"]);
    assert.deepEqual(search("Leila nenajditelne"), []);
  } finally { db.close(); }
});
