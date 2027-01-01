import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { eventDateTimeIso } from "../lib/events.ts";
import {
  buildPublishedDirectorySitemapPageQuery,
  listPublishedDirectorySitemapRecords,
} from "../lib/directory-sitemap.ts";
import {
  buildPublishedArticleSitemapPageQuery,
  buildPublishedEventSitemapPageQuery,
  buildPublishedHelpSitemapPageQuery,
  listPublishedArticleSitemapRecords,
  listPublishedEventSitemapRecords,
  listPublishedHelpSitemapRecords,
} from "../lib/entity-sitemap.ts";
import { articleAuthorJsonLd, serializeJsonLd, SITE_URL } from "../lib/seo.ts";
import { assertSitemapEntityParity, inspectSitemapEntityParity } from "../lib/sitemap-parity.ts";
import {
  assertValidSitemap,
  isNewsSitemapEligibleDate,
  isSelfCanonical,
  latestModified,
  NEWS_SITEMAP_WINDOW_MS,
  sitemapEntry,
  sitemapCanonicalFromD1,
  SITEMAP_REDIRECT_SOURCES,
} from "../lib/sitemap-seo.ts";
import {
  loadSitemapStages,
  runSitemapStageSync,
  SITEMAP_MAX_D1_CONCURRENCY,
  SitemapStageError,
} from "../lib/sitemap-runtime.ts";
import { withAvailableBreedImages } from "../lib/breed-image.ts";
import robots from "../app/robots.ts";

test("lastModified uses the latest real timestamp and omits unknown dates", () => {
  assert.equal(
    latestModified(["2026-08-17", "2026-09-07T12:30:00Z"])?.toISOString(),
    "2026-09-07T12:30:00.000Z",
  );
  assert.equal(latestModified([undefined, "", "not-a-date"]), undefined);
  assert.equal(
    "lastModified" in sitemapEntry("/sukromie", { changeFrequency: "monthly", priority: 0.5 }),
    false,
  );
});

test("article JSON-LD distinguishes a named person from the Psipedia editorial organization", () => {
  assert.deepEqual(articleAuthorJsonLd("Martin"), { "@type": "Person", name: "Martin" });
  assert.deepEqual(articleAuthorJsonLd("Redakcia Psipedia"), {
    "@id": "https://psipedia.sk/#organization",
  });
  assert.deepEqual(JSON.parse(serializeJsonLd({ author: articleAuthorJsonLd("Martin") })), {
    author: { "@type": "Person", name: "Martin" },
  });

  const detail = fs.readFileSync(
    new URL("../components/article-detail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    detail,
    /const\s*authorName\s*=\s*authorProfile\?\s*\.displayName\s*\|\|\s*article\s*\.author/,
  );
  assert.match(detail, /author:\s*articleAuthorJsonLd\(\s*authorName\s*\)/);
  assert.doesNotMatch(
    detail,
    /author:\s*\{\s*"@type":\s*"Organization",\s*name:\s*article\s*\.author/s,
  );
  assert.equal((detail.match(/application\/ld\+json/g) ?? []).length, 1);
});

test("Event JSON-LD keeps a known Bratislava time and DST offset", () => {
  assert.equal(eventDateTimeIso("2026-09-16", "18:00"), "2026-09-16T18:00:00+02:00");
  const eventPage = fs.readFileSync(
    new URL("../app/[section]/[slug]/page.tsx", import.meta.url),
    "utf8",
  );
  const eventSchema = fs.readFileSync(new URL("../lib/event-schema.ts", import.meta.url), "utf8");
  assert.match(eventPage, /buildEventJsonLd\(\s*event,\s*canonical\s*\)/);
  assert.match(
    eventSchema,
    /startDate:\s*eventDateTimeIso\(\s*event\s*\.startDate,\s*event\s*\.startTime\s*\)/,
  );
  assert.match(
    eventSchema,
    /endDate:\s*event\s*\.endDate\s*\?\s*eventDateTimeIso\(\s*event\s*\.endDate,\s*event\s*\.endTime\s*\)/,
  );
});

test("AI-CRAWLER-POLICY-1 preserves discovery access while blocking training-only crawlers", () => {
  const policy = robots();
  const rules = new Map(policy.rules.map((rule) => [rule.userAgent, rule]));
  // Gate PSIPEDIA_PUBLIC_SHOP je v testoch zatvorená, takže robots
  // zakazuje aj celý obchod a jeho API (lib/shop-robots.ts).
  const internalPaths = ["/admin/", "/api/", "/hladat", "/oblubene", "/obchod/", "/api/obchod/"];

  for (const crawler of [
    "*",
    "Googlebot",
    "Google-Extended",
    "OAI-SearchBot",
    "ChatGPT-User",
    "Claude-SearchBot",
    "Claude-User",
  ]) {
    assert.equal(rules.get(crawler)?.allow, "/", crawler);
    assert.deepEqual(rules.get(crawler)?.disallow, internalPaths, crawler);
  }

  for (const crawler of ["GPTBot", "ClaudeBot"]) {
    assert.equal(rules.get(crawler)?.allow, undefined, crawler);
    assert.equal(rules.get(crawler)?.disallow, "/", crawler);
  }

  assert.deepEqual(policy.sitemap, [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/news-sitemap.xml`]);
  assert.equal(policy.host, SITE_URL);
});

test("missing public landings are included with canonical metadata and conditional map access", () => {
  const source = fs.readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  const nameDays = fs.readFileSync(new URL("../app/psie-meniny/page.tsx", import.meta.url), "utf8");
  const publicMap = fs.readFileSync(new URL("../app/mapa/page.tsx", import.meta.url), "utf8");

  assert.ok(source.includes('sitemapEntry("/kontakt"'));
  assert.ok(source.includes('sitemapEntry("/psie-meniny"'));
  assert.ok(source.includes("isPublicMapIndexable()"));
  assert.ok(source.includes('sitemapEntry("/mapa"'));
  assert.ok(source.includes('sitemapEntry("/"'));
  assert.ok(nameDays.includes("buildListingPageMetadata("));
  assert.ok(nameDays.includes('path: "/psie-meniny"'));
  assert.ok(nameDays.includes("searchParams: await searchParams"));
  assert.ok(publicMap.includes("publicMapLaunchEnabled("));
});

test("News sitemap excludes noncanonical article URLs", () => {
  const route = fs.readFileSync(
    new URL("../app/news-sitemap.xml/route.ts", import.meta.url),
    "utf8",
  );
  assert.ok(route.includes("isSelfCanonical(article.seo, articleHref(article))"));
});

test("News sitemap admits only publication dates from the last two days", () => {
  const now = Date.parse("2026-09-16T12:00:00.000Z");
  assert.equal(isNewsSitemapEligibleDate(new Date(now - NEWS_SITEMAP_WINDOW_MS), now), true);
  assert.equal(isNewsSitemapEligibleDate(new Date(now - NEWS_SITEMAP_WINDOW_MS - 1), now), false);
  assert.equal(isNewsSitemapEligibleDate(new Date(now + 1), now), false);
  assert.equal(isNewsSitemapEligibleDate("not-a-date", now), false);

  const route = fs.readFileSync(
    new URL("../app/news-sitemap.xml/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /isNewsSitemapEligibleDate\(\s*published,\s*now\s*\)/);
  for (const requiredTag of [
    "<news:news>",
    "<news:publication>",
    "<news:name>",
    "<news:language>sk</news:language>",
    "<news:publication_date>",
    "<news:title>",
  ]) {
    assert.ok(route.includes(requiredTag), `News sitemap musí obsahovať ${requiredTag}`);
  }
  assert.doesNotMatch(route, /newsMetadata\s*=|:\s*"";\s*\n\s*return\s*`\n\s*<url>/s);
});

test("only indexable self-canonical content is eligible for sitemap", () => {
  assert.equal(isSelfCanonical(undefined, "/plemena/labradorsky-retriever"), true);
  assert.equal(
    isSelfCanonical(
      { canonicalUrl: "https://psipedia.sk/plemena/labradorsky-retriever" },
      "/plemena/labradorsky-retriever",
    ),
    true,
  );
  assert.equal(isSelfCanonical({ noindex: true }, "/plemena/labradorsky-retriever"), false);
  assert.equal(
    isSelfCanonical(
      { canonicalUrl: "https://psipedia.sk/plemena/labrador" },
      "/plemena/labradorsky-retriever",
    ),
    false,
  );
});

test("invalid and external canonical URLs are not self-canonical", () => {
  const path = "/starostlivost/test-canonical";
  assert.equal(isSelfCanonical({ canonicalUrl: "not a valid absolute canonical" }, path), false);
  assert.equal(
    isSelfCanonical({ canonicalUrl: "https://example.com/starostlivost/test-canonical" }, path),
    false,
  );
  assert.equal(
    isSelfCanonical({ canonicalUrl: "http://psipedia.sk/starostlivost/test-canonical" }, path),
    false,
  );
});

test("global sitemap validation catches a cross-entity URL collision", () => {
  const landingEntry = { url: "https://psipedia.sk/podujatia/example" };
  const entityEntry = { url: "https://psipedia.sk/podujatia/example" };
  assert.throws(
    () => assertValidSitemap([landingEntry, entityEntry]),
    /sitemap-duplicate-url:https:\/\/psipedia\.sk\/podujatia\/example/,
  );
});

test("sitemap QA rejects duplicates, parameters, internal paths and redirect sources", () => {
  const entry = (path) => ({ url: `https://psipedia.sk${path}` });
  assert.throws(
    () => assertValidSitemap([entry("/plemena"), entry("/plemena")]),
    /sitemap-duplicate-url/,
  );
  assert.throws(() => assertValidSitemap([entry("/plemena?fciGroup=1")]), /sitemap-parametric-url/);
  assert.throws(() => assertValidSitemap([entry("/admin")]), /sitemap-internal-url/);
  assert.throws(
    () => assertValidSitemap([entry("/adresar/psie-skoly")]),
    /sitemap-redirect-source/,
  );
});

test("JLDog Brezno keeps only the published club URL in the sitemap", () => {
  const legacy = "kynologicky-klub-jldog-brezno";
  const current = "kynologicky-klub-jldog-brezno-216";
  const page = fs.readFileSync("app/adresar/[category]/[slug]/page.tsx", "utf8");
  assert.ok(page.includes(`"kynologicke-kluby/${legacy}": "${current}"`));
  const base = "https://psipedia.sk/adresar/kynologicke-kluby/";
  assert.throws(() => assertValidSitemap([{ url: base + legacy }]), /sitemap-redirect-source/);
  assert.doesNotThrow(() => assertValidSitemap([{ url: base + current }]));
});

test("redirect-source ownership wins over implicit self-canonical sitemap eligibility", () => {
  const altheaPath = "/adresar/veterinari/veterinarna-poliklinka-althea";
  assert.equal(isSelfCanonical(undefined, altheaPath), true);
  assert.equal(SITEMAP_REDIRECT_SOURCES.has(altheaPath), true);
  assert.throws(
    () => assertValidSitemap([{ url: `https://psipedia.sk${altheaPath}` }]),
    /sitemap-redirect-source/,
  );
});

test("sitemap builders exclude redirect-source details before parity and global validation", () => {
  const source = fs.readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  const articleStart = source.indexOf("const articleEntries");
  const eventStart = source.indexOf("const eventEntries");
  const directoryStart = source.indexOf("const directoryCandidates");
  const helpStart = source.indexOf("const helpCandidates");
  const articleBlock = source.slice(articleStart, eventStart);
  const eventBlock = source.slice(eventStart, directoryStart);
  const directoryBlock = source.slice(directoryStart, helpStart);

  assert.match(articleBlock, /!SITEMAP_REDIRECT_SOURCES\s*\.has\(\s*path\s*\)/);
  assert.match(articleBlock, /redirectSource\s*\?\s*"redirect-source"/);
  assert.match(eventBlock, /!SITEMAP_REDIRECT_SOURCES\s*\.has\(\s*path\s*\)/);
  assert.match(eventBlock, /redirectSource\s*\?\s*"redirect-source"/);
  assert.match(directoryBlock, /SITEMAP_REDIRECT_SOURCES\s*\.has\(\s*path!\s*\)/);
  assert.match(directoryBlock, /!legacyRedirect\s*&&\s*!redirectSource/);
  assert.match(directoryBlock, /legacyRedirect\s*\|\|\s*redirectSource/);
});

test("legacy activity training URL redirects directly to the canonical managed topic", () => {
  const legacyPath = "/aktivity/-vycvik-a-aktivity-trening";
  const targetPath = "/aktivity/trening";
  const route = fs.readFileSync(
    new URL("../app/aktivity/-vycvik-a-aktivity-trening/route.ts", import.meta.url),
    "utf8",
  );
  const portal = fs.readFileSync(new URL("../lib/portal.ts", import.meta.url), "utf8");
  const portalPage = fs.readFileSync(
    new URL("../app/[section]/[slug]/page.tsx", import.meta.url),
    "utf8",
  );

  assert.match(
    route,
    /NextResponse\s*\.redirect\(\s*new\s*URL\(\s*"\/aktivity\/trening",\s*request\s*\.url\s*\),\s*301\s*\)/,
  );
  assert.equal(SITEMAP_REDIRECT_SOURCES.has(legacyPath), true);
  assert.equal(SITEMAP_REDIRECT_SOURCES.has(targetPath), false);
  assert.match(portal, /slug:\s*"trening",\s*label:\s*"Tréning"/);
  assert.doesNotMatch(portal, /-vycvik-a-aktivity-trening/);
  assert.match(
    portalPage,
    /path:\s*`\/\$\{\s*portalTopic\s*\.section\s*\.slug\s*\}\/\$\{\s*portalTopic\s*\.subpage\s*\.slug\s*\}`/,
  );
  assert.match(portalPage, /if\s*\(\s*portalTopic\s*\)\s*\{[\s\S]*?return\s*<PortalTopic/);
});

test("directory sitemap reader is lightweight, cursor-batched and not capped at 500 or 1000", async () => {
  const query = buildPublishedDirectorySitemapPageQuery(0, 500);
  assert.equal(query.batchSize, 500);
  assert.match(query.sql, /id\s*>\s*\?/);
  assert.match(query.sql, /ORDER\s*BY\s*id\s*ASC/);
  assert.match(query.sql, /status\s*=\s*'published'/);
  assert.match(query.sql, /archived_at\s*IS\s*NULL/);
  assert.doesNotMatch(
    query.sql,
    /description|services_json|qualifications_json|source_data_json|verified|featured/i,
  );

  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE directory_profiles (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT,
      seo_json TEXT NOT NULL DEFAULT '{}',
      archived_at TEXT
    );
    CREATE TABLE directory_profile_seo(profile_id INTEGER PRIMARY KEY, canonical_url TEXT, noindex INTEGER);
    BEGIN;
  `);
  const insert = database.prepare(
    "INSERT INTO directory_profiles (id,slug,category,status,updated_at,seo_json,archived_at) VALUES (?,?,?,?,?,?,?)",
  );
  for (let id = 1; id <= 1205; id += 1) {
    insert.run(
      id,
      `profil-${id}`,
      "veterinari",
      "published",
      `2026-09-${String((id % 27) + 1).padStart(2, "0")}T10:00:00.000Z`,
      id === 1205
        ? JSON.stringify({
            canonicalUrl: "https://psipedia.sk/adresar/veterinari/profil-1205",
            noindex: false,
          })
        : "{}",
      null,
    );
  }
  insert.run(1206, "draft", "veterinari", "draft", "2026-09-28T10:00:00.000Z", "{}", null);
  insert.run(
    1207,
    "archived",
    "veterinari",
    "published",
    "2026-09-28T10:00:00.000Z",
    "{}",
    "2026-09-28T11:00:00.000Z",
  );
  database.exec(`
    INSERT INTO directory_profile_seo VALUES (1205,'https://psipedia.sk/adresar/veterinari/profil-1205',0);
    UPDATE directory_profiles SET seo_json = '{"noindex":true}';
    COMMIT;
  `);

  let queryCount = 0;
  const d1 = {
    prepare(sql) {
      queryCount += 1;
      return {
        bind(...bindings) {
          return {
            async all() {
              return { results: database.prepare(sql).all(...bindings) };
            },
          };
        },
      };
    },
  };

  const records = await listPublishedDirectorySitemapRecords(d1, { batchSize: 500 });
  assert.equal(records.length, 1205);
  assert.equal(queryCount, 3);
  assert.deepEqual(
    records.slice(0, 2).map((item) => item.id),
    [1, 2],
  );
  assert.equal(records.at(-1).id, 1205);
  assert.equal(
    records.some((item) => item.slug === "draft"),
    false,
  );
  assert.equal(
    records.some((item) => item.slug === "archived"),
    false,
  );
  assert.equal(
    records.at(-1).seo.canonicalUrl,
    "https://psipedia.sk/adresar/veterinari/profil-1205",
  );
});

test("article, event and Help sitemap readers remain complete beyond 1000 rows", async () => {
  const articleQuery = buildPublishedArticleSitemapPageQuery(0, 500, "2026-09-28T12:00:00.000Z");
  const eventQuery = buildPublishedEventSitemapPageQuery(0, 500);
  const helpQuery = buildPublishedHelpSitemapPageQuery(0, 500);
  for (const query of [articleQuery, eventQuery, helpQuery]) {
    assert.match(query.sql, /id\s*>\s*\?/);
    assert.match(query.sql, /ORDER\s*BY\s*id\s*ASC/);
    assert.doesNotMatch(
      query.sql,
      /description|excerpt|services_json|practical_info|source_data_json/i,
    );
  }

  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE managed_articles (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL,
      portal_section TEXT NOT NULL,
      portal_subpage TEXT,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT,
      published_at TEXT,
      image_url TEXT,
      canonical_url TEXT NOT NULL DEFAULT '',
      noindex INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE managed_events (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT,
      image_url TEXT,
      seo_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE help_cases (
      id INTEGER PRIMARY KEY,
      slug TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT,
      image_url TEXT,
      seo_json TEXT NOT NULL DEFAULT '{}'
    );
    BEGIN;
  `);
  const articleInsert = database.prepare(
    "INSERT INTO managed_articles (id,slug,portal_section,portal_subpage,category,status,updated_at,published_at,image_url,canonical_url,noindex) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  );
  const eventInsert = database.prepare(
    "INSERT INTO managed_events (id,slug,status,updated_at,image_url,seo_json) VALUES (?,?,?,?,?,?)",
  );
  const helpInsert = database.prepare(
    "INSERT INTO help_cases (id,slug,category,status,updated_at,image_url,seo_json) VALUES (?,?,?,?,?,?,?)",
  );
  for (let id = 1; id <= 1205; id += 1) {
    const updated = `2026-09-${String((id % 27) + 1).padStart(2, "0")}T10:00:00.000Z`;
    articleInsert.run(
      id,
      `article-${id}`,
      "starostlivost",
      "zdravie",
      "Zdravie",
      "published",
      updated,
      updated,
      null,
      "",
      0,
    );
    eventInsert.run(id, `event-${id}`, "published", updated, null, "{}");
    helpInsert.run(id, `help-${id}`, "docasna-opatera", "published", updated, null, "{}");
  }
  articleInsert.run(
    1206,
    "draft-article",
    "clanky",
    null,
    "Výcvik",
    "draft",
    null,
    null,
    null,
    "",
    0,
  );
  eventInsert.run(1206, "draft-event", "draft", null, null, "{}");
  helpInsert.run(1206, "draft-help", "zbierky", "draft", null, null, "{}");
  database.exec("COMMIT;");

  let queryCount = 0;
  const d1 = {
    prepare(sql) {
      queryCount += 1;
      return {
        bind(...bindings) {
          return {
            async all() {
              return { results: database.prepare(sql).all(...bindings) };
            },
          };
        },
      };
    },
  };

  const [articles, events, help] = await Promise.all([
    listPublishedArticleSitemapRecords(d1, { batchSize: 500, nowIso: "2026-09-28T12:00:00.000Z" }),
    listPublishedEventSitemapRecords(d1, { batchSize: 500 }),
    listPublishedHelpSitemapRecords(d1, { batchSize: 500 }),
  ]);
  assert.equal(articles.length, 1205);
  assert.equal(events.length, 1205);
  assert.equal(help.length, 1205);
  assert.equal(queryCount, 9);
  assert.equal(articles.at(-1).portalSubpage, "zdravie");
  assert.equal(articles.at(-1).category, "Zdravie");
  assert.equal(help.at(-1).category, "docasna-opatera");
  assert.equal(
    articles.some((item) => item.slug === "draft-article"),
    false,
  );
  assert.equal(
    events.some((item) => item.slug === "draft-event"),
    false,
  );
  assert.equal(
    help.some((item) => item.slug === "draft-help"),
    false,
  );
  database.close();
});

test("sitemap entity parity exposes duplicates, missing slugs and invalid statuses", () => {
  const clean = [
    { slug: "a", url: "https://psipedia.sk/a", indexable: true, validStatus: true },
    {
      slug: "legacy",
      url: "https://psipedia.sk/legacy",
      indexable: false,
      validStatus: true,
      exclusionReason: "redirect-source",
    },
  ];
  const report = inspectSitemapEntityParity("test", clean, ["https://psipedia.sk/a"]);
  assert.equal(report.indexableCanonicalCount, 1);
  assert.equal(report.sitemapUrlCount, 1);
  assert.equal(report.unexplainedExclusionCount, 0);
  assert.doesNotThrow(() => assertSitemapEntityParity("test", clean, ["https://psipedia.sk/a"]));

  assert.throws(
    () =>
      assertSitemapEntityParity(
        "duplicates",
        [
          { slug: "a", url: "https://psipedia.sk/a", indexable: true, validStatus: true },
          { slug: "b", url: "https://psipedia.sk/b", indexable: true, validStatus: true },
        ],
        ["https://psipedia.sk/a", "https://psipedia.sk/a"],
      ),
    /sitemap-parity:duplicates/,
  );
  assert.throws(
    () =>
      assertSitemapEntityParity(
        "missing-slug",
        [{ slug: "", url: null, indexable: true, validStatus: true }],
        [],
      ),
    /missingSlugCount/,
  );
  assert.throws(
    () =>
      assertSitemapEntityParity(
        "invalid-status",
        [{ slug: "draft", url: "https://psipedia.sk/draft", indexable: true, validStatus: false }],
        [],
      ),
    /invalidStatusCount/,
  );
  assert.throws(
    () =>
      assertSitemapEntityParity(
        "unexplained",
        [
          {
            slug: "hidden",
            url: "https://psipedia.sk/hidden",
            indexable: false,
            validStatus: true,
          },
        ],
        [],
      ),
    /unexplainedExclusionCount/,
  );
});

test("internal and utility routes keep explicit noindex contracts", () => {
  const admin = fs.readFileSync(new URL("../app/admin/layout.tsx", import.meta.url), "utf8");
  const partner = fs.readFileSync(new URL("../app/partner/layout.tsx", import.meta.url), "utf8");
  const reviewer = fs.readFileSync(new URL("../app/recenzia/layout.tsx", import.meta.url), "utf8");
  const search = fs.readFileSync(new URL("../app/hladat/page.tsx", import.meta.url), "utf8");
  const favorites = fs.readFileSync(new URL("../app/oblubene/page.tsx", import.meta.url), "utf8");

  for (const source of [admin, partner, reviewer]) {
    assert.match(source, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false/);
  }
  for (const source of [search, favorites]) {
    assert.match(source, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true/);
  }
});

test("generated sitemap uses canonical public sources and no hardcoded fake dates", () => {
  const source = fs.readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  assert.match(source, /listPublishedCanonicalBreedSitemapIndex/);
  assert.match(source, /getPublishedDirectorySitemapRecords/);
  assert.match(source, /getPublishedArticleSitemapRecords/);
  assert.match(source, /getPublishedEventSitemapRecords/);
  assert.match(source, /getPublishedHelpSitemapRecords/);
  assert.doesNotMatch(
    source,
    /getPublishedDirectoryProfiles|getPublishedArticleIndex|getPublishedEvents|getPublishedHelpCases/,
  );
  assert.match(source, /assertSitemapEntityParity/);
  assert.match(source, /isSelfCanonical/);
  assert.match(source, /assertValidSitemap/);
  assert.doesNotMatch(source, /new\s*Date\(\s*["']2026-08-(?:17|29)["']\s*\)/);
  assert.doesNotMatch(source, /resolvedCanonical/);
});

test("filtered listings keep a clean base canonical", () => {
  const breeds = fs.readFileSync(new URL("../app/plemena/page.tsx", import.meta.url), "utf8");
  const directory = fs.readFileSync(new URL("../app/adresar/page.tsx", import.meta.url), "utf8");
  const directoryCategory = fs.readFileSync(
    new URL("../app/adresar/[category]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(breeds, /path:\s*["']\/plemena["']/);
  assert.match(directory, /path:\s*["']\/adresar["']/);
  assert.match(directoryCategory, /path:\s*`\/adresar\/\$\{\s*category\s*\.slug\s*\}`/);
});

test("canonical repair migration fixes only the confirmed broken canonical targets and is idempotent", () => {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE managed_articles (slug TEXT PRIMARY KEY, canonical_url TEXT NOT NULL, updated_at TEXT, updated_by TEXT); CREATE TABLE managed_events (slug TEXT PRIMARY KEY, seo_json TEXT NOT NULL, updated_at TEXT, updated_by TEXT);",
  );
  const articles = [
    [
      "prosba-aby-dal-psa-na-vodzku-mala-skoncit-bitkou-incident-v",
      "https://psipedia.sk/novinky/spor-pes-vodzka-mala-fatra-pravidla",
    ],
    ["zakladny-vycvik-psat", "https://psipedia.sk/aktivity/zakladny-vycvik-psa"],
    [
      "banska-bystrica-riesi-nove-pravidla-pre-psov-majitelia-sa-py",
      "https://psipedia.sk/novinky/banska-bystrica-nove-pravidla-psy-vencoviska",
    ],
    ["psi-talent-2026-galanta", "https://psipedia.sk/novinky/psi-talent-2026-galanta"],
  ];
  const events = [
    ["psi-talent-2026", "https://psipedia.sk/podujatia/psi-talent-2026-galanta-hody"],
    [
      "specialna-vystava-slovenskeho-novofundlandskeho-klubu-2026-cac",
      "https://psipedia.sk/podujatia/specialna-vystava-slovenskeho-novofundlandskeho-klubu-2026",
    ],
  ];
  for (const [slug, canonicalUrl] of articles)
    database
      .prepare("INSERT INTO managed_articles VALUES (?, ?, NULL, NULL)")
      .run(slug, canonicalUrl);
  for (const [slug, canonicalUrl] of events)
    database
      .prepare("INSERT INTO managed_events VALUES (?, ?, NULL, NULL)")
      .run(slug, JSON.stringify({ canonicalUrl }));
  database
    .prepare("INSERT INTO managed_articles VALUES (?, ?, NULL, NULL)")
    .run("untouched", "https://psipedia.sk/clanky/untouched");
  const migrations = [
    "0025_repair_broken_content_canonicals.sql",
    "0026_repair_article_canonical_columns.sql",
    "0027_repair_event_cross_canonical.sql",
    "0028_repair_article_event_canonical.sql",
  ].map((name) => fs.readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  for (const migration of migrations) database.exec(migration);
  for (const migration of migrations) database.exec(migration);
  const repairedArticles = database
    .prepare("SELECT slug, canonical_url canonical FROM managed_articles ORDER BY slug")
    .all();
  const repairedEvents = database
    .prepare(
      "SELECT slug, json_extract(seo_json, '$.canonicalUrl') canonical FROM managed_events ORDER BY slug",
    )
    .all();
  assert.equal(
    repairedArticles.find((row) => row.slug === "untouched").canonical,
    "https://psipedia.sk/clanky/untouched",
  );
  for (const row of repairedArticles.filter((item) => item.slug !== "untouched")) {
    assert.ok(row.canonical.endsWith(`/${row.slug}`));
  }
  for (const row of repairedEvents) assert.ok(row.canonical.endsWith(`/${row.slug}`));
  database.close();
});

test("sitemap orchestrator bounds D1 fan-out independently of the confirmed asset-probe root cause", async () => {
  const connectionLimit = 6;

  const makeProbe = () => {
    let active = 0;
    let maxActive = 0;
    return {
      get maxActive() {
        return maxActive;
      },
      async query() {
        active += 1;
        maxActive = Math.max(maxActive, active);
        if (active > connectionLimit) {
          active -= 1;
          throw new Error("simulated-cloudflare-connection-limit");
        }
        await new Promise((resolve) => setImmediate(resolve));
        active -= 1;
        return true;
      },
    };
  };

  const oldProbe = makeProbe();
  await assert.rejects(
    Promise.all(Array.from({ length: 9 }, () => oldProbe.query())),
    /simulated-cloudflare-connection-limit/,
  );
  assert.ok(oldProbe.maxActive > connectionLimit);

  const fixedProbe = makeProbe();
  const stages = Array.from({ length: 9 }, (_, index) => ({
    key: `dataset${index}`,
    stage: `load-dataset-${index}`,
    load: () => fixedProbe.query(),
  }));
  const datasets = await loadSitemapStages(stages);
  assert.equal(Object.keys(datasets).length, 9);
  assert.equal(SITEMAP_MAX_D1_CONCURRENCY, 1);
  assert.equal(fixedProbe.maxActive, 1);
});

test("sitemap stage errors expose a safe stage code and preserve the original cause", async () => {
  const cause = new Error("private-runtime-detail");
  await assert.rejects(
    loadSitemapStages([
      {
        key: "organizations",
        stage: "load-organizations",
        load: async () => {
          throw cause;
        },
      },
    ]),
    (error) => {
      assert.ok(error instanceof SitemapStageError);
      assert.equal(error.message, "sitemap-stage-failed:load-organizations");
      assert.equal(error.stage, "load-organizations");
      assert.equal(error.cause, cause);
      assert.doesNotMatch(error.message, /private-runtime-detail/);
      return true;
    },
  );
});

test("sitemap application source has no top-level loader fan-out or required-dataset fail-soft", () => {
  const source = fs.readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  const loadStart = source.indexOf("async function loadSitemapDatasets");
  const buildStart = source.indexOf("function buildSitemapGroups");
  const loadSource = source.slice(loadStart, buildStart);
  assert.match(loadSource, /loadSitemapStages/);
  assert.doesNotMatch(loadSource, /Promise\s*\.all/);
  assert.doesNotMatch(loadSource, /\s*\.catch\(\s*\(\s*\)\s*=>\s*\[\s*\]\s*\)/);
  assert.match(loadSource, /stage:\s*"load-organizations"/);
  assert.match(source, /listManagedPortalSectionsForSitemap/);
  assert.match(source, /listPublishedCanonicalBreedSitemapIndex/);
  assert.doesNotMatch(source, /listPublishedCanonicalBreedIndex/);
  assert.match(source, /runSitemapStageSync\(\s*"global-validation"/);
});

test("old breed image availability path can exceed Cloudflare's six waiting connections", async () => {
  let active = 0;
  let maxActive = 0;
  const bindings = {
    ASSETS: {
      async fetch() {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setImmediate(resolve));
        active -= 1;
        return new Response("", { status: 200, headers: { "content-type": "image/webp" } });
      },
    },
  };
  const items = Array.from({ length: 8 }, (_, index) => ({
    image: `/images/breeds/root-cause-${index}.webp`,
  }));
  await withAvailableBreedImages(items, bindings);
  assert.equal(maxActive, 8);
  assert.ok(maxActive > 6);
});

test("breed sitemap DTO stays lightweight and never probes R2 or static assets", () => {
  const source = fs.readFileSync(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function listPublishedCanonicalBreedSitemapIndex");
  const end = source.indexOf("export async function listPublishedBreedsForComparison", start);
  const sitemapReader = source.slice(start, end);
  assert.match(sitemapReader, /SELECT\s*slug,\s*fci_group,\s*image_url,\s*seo_json,\s*updated_at/);
  assert.doesNotMatch(
    sitemapReader,
    /withAvailableBreedImages|BUCKET|ASSETS|HEAD|fci_standard_json/,
  );
});

test("sitemap D1 canonical projection reproduces the SQLite scalar crash and safely excludes malformed canonicals", async () => {
  const database = new DatabaseSync(":memory:");
  const scalar = database
    .prepare("SELECT json_extract('{\"canonicalUrl\":17}', '$.canonicalUrl') AS canonical_url")
    .get().canonical_url;
  assert.equal(typeof scalar, "number");
  assert.throws(() => scalar?.trim(), TypeError);
  assert.equal(sitemapCanonicalFromD1(null), "");
  assert.equal(sitemapCanonicalFromD1(undefined), "");
  assert.equal(sitemapCanonicalFromD1("  "), "");
  for (const invalid of [0, 1, false, true, {}, []]) {
    assert.equal(
      isSelfCanonical({ canonicalUrl: sitemapCanonicalFromD1(invalid) }, "/podujatia/malformed"),
      false,
    );
  }
  assert.equal(sitemapCanonicalFromD1(" /podujatia/valid "), "/podujatia/valid");
  assert.equal(
    isSelfCanonical({ canonicalUrl: sitemapCanonicalFromD1(scalar) }, "/podujatia/malformed"),
    false,
  );

  database.exec(`
    CREATE TABLE directory_profiles (
      id INTEGER PRIMARY KEY, slug TEXT, category TEXT, status TEXT,
      updated_at TEXT, seo_json TEXT, archived_at TEXT
    );
    CREATE TABLE directory_profile_seo(profile_id INTEGER PRIMARY KEY, canonical_url, noindex INTEGER);
    INSERT INTO directory_profile_seo VALUES (1,17,0),(2,'/adresar/veterinari/valid',0),(4,NULL,1);
    CREATE TABLE managed_events (
      id INTEGER PRIMARY KEY, slug TEXT, status TEXT,
      updated_at TEXT, image_url TEXT, seo_json TEXT
    );
    CREATE TABLE help_cases (
      id INTEGER PRIMARY KEY, slug TEXT, category TEXT, status TEXT,
      updated_at TEXT, image_url TEXT, seo_json TEXT
    );
    INSERT INTO directory_profiles VALUES
      (1,'bad-canonical','veterinari','published',NULL,'{"canonicalUrl":17}',NULL),
      (2,'valid','veterinari','published',NULL,'{"canonicalUrl":"/adresar/veterinari/valid"}',NULL);
    INSERT INTO managed_events VALUES
      (1,'bad-canonical','published',NULL,NULL,'{"canonicalUrl":true}'),
      (2,'valid','published',NULL,NULL,'{"canonicalUrl":"/podujatia/valid"}');
    INSERT INTO help_cases VALUES
      (1,'bad-canonical','zbierky','published',NULL,NULL,'{"canonicalUrl":42}'),
      (2,'valid','zbierky','published',NULL,NULL,'{"canonicalUrl":"/pomoc-psom/zbierky/valid"}');
  `);
  const d1 = {
    prepare(sql) {
      return {
        bind(...bindings) {
          return {
            async all() {
              return { results: database.prepare(sql).all(...bindings) };
            },
          };
        },
      };
    },
  };
  const [directory, events, help] = await Promise.all([
    listPublishedDirectorySitemapRecords(d1),
    listPublishedEventSitemapRecords(d1),
    listPublishedHelpSitemapRecords(d1),
  ]);
  for (const [label, records, pathPrefix] of [
    ["directory", directory, "/adresar/veterinari/"],
    ["events", events, "/podujatia/"],
    ["help", help, "/pomoc-psom/zbierky/"],
  ]) {
    assert.equal(records.length, 2, `${label} must not truncate its dataset`);
    assert.equal(isSelfCanonical(records[0].seo, `${pathPrefix}bad-canonical`), false);
    assert.equal(isSelfCanonical(records[1].seo, `${pathPrefix}valid`), true);
  }
  // D1 guards invalid JSON before json_extract; missing SEO remains implicitly self-canonical.
  database.exec(`
    INSERT INTO directory_profiles VALUES
      (3,'invalid-json','veterinari','published',NULL,'{broken',NULL),
      (4,'noindex','veterinari','published',NULL,'{"canonicalUrl":null,"noindex":true}',NULL);
    INSERT INTO managed_events VALUES
      (3,'invalid-json','published',NULL,NULL,'{broken'),
      (4,'noindex','published',NULL,NULL,'{"canonicalUrl":null,"noindex":true}');
    INSERT INTO help_cases VALUES
      (3,'invalid-json','zbierky','published',NULL,NULL,'{broken'),
      (4,'noindex','zbierky','published',NULL,NULL,'{"canonicalUrl":null,"noindex":true}');
  `);
  const fallbackDatasets = await Promise.all([
    listPublishedDirectorySitemapRecords(d1),
    listPublishedEventSitemapRecords(d1),
    listPublishedHelpSitemapRecords(d1),
  ]);
  for (const [records, prefix] of [
    [fallbackDatasets[0], "/adresar/veterinari/"],
    [fallbackDatasets[1], "/podujatia/"],
    [fallbackDatasets[2], "/pomoc-psom/zbierky/"],
  ]) {
    assert.equal(records.length, 4, "invalid/empty SEO must not drop source rows");
    assert.equal(records[2].seo.canonicalUrl, "");
    assert.equal(records[2].seo.noindex, false);
    assert.equal(isSelfCanonical(records[2].seo, `${prefix}invalid-json`), true);
    assert.equal(records[3].seo.canonicalUrl, "");
    assert.equal(records[3].seo.noindex, true);
    assert.equal(isSelfCanonical(records[3].seo, `${prefix}noindex`), false);
  }
  database.close();
});

test("sitemap fails closed at each of the eleven load phases, without replacing mandatory datasets with empty arrays", async () => {
  const stages = [
    "load-articles",
    "load-events",
    "load-directory",
    "load-breeding-station-landings",
    "load-directory-location-landings",
    "load-help-cases",
    "load-managed-sections",
    "load-breeds",
    "load-lost-found",
    "load-adoptions",
    "load-organizations",
  ];
  const successful = await loadSitemapStages(
    stages.map((stage, index) => ({
      key: stage,
      stage,
      load: async () => [index],
    })),
  );
  assert.equal(Object.keys(successful).length, stages.length);
  assert.equal(Object.values(successful).flat().length, stages.length);

  for (let failedIndex = 0; failedIndex < stages.length; failedIndex += 1) {
    const executed = [];
    const cause = new Error("D1 simulated failure");
    await assert.rejects(
      loadSitemapStages(
        stages.map((stage, index) => ({
          key: stage,
          stage,
          load: async () => {
            executed.push(stage);
            if (index === failedIndex) throw cause;
            return [index];
          },
        })),
      ),
      (error) =>
        error instanceof SitemapStageError &&
        error.stage === stages[failedIndex] &&
        error.cause === cause,
    );
    assert.deepEqual(executed, stages.slice(0, failedIndex + 1));
  }
});

test("sitemap parity and global validation remain fail-closed after canonical projection", () => {
  const missingUrl = "https://psipedia.sk/podujatia/valid";
  assert.throws(
    () =>
      runSitemapStageSync("parity-events", () =>
        assertSitemapEntityParity(
          "events",
          [{ slug: "valid", url: missingUrl, indexable: true, validStatus: true }],
          [],
        ),
      ),
    (error) =>
      error instanceof SitemapStageError &&
      error.stage === "parity-events" &&
      String(error.cause).includes("missingUrls"),
  );
  assert.throws(
    () =>
      runSitemapStageSync("global-validation", () =>
        assertValidSitemap([{ url: missingUrl }, { url: missingUrl }]),
      ),
    (error) =>
      error instanceof SitemapStageError &&
      error.stage === "global-validation" &&
      String(error.cause).includes("sitemap-duplicate-url"),
  );
});

test("news sitemap selects news before the result limit rather than filtering a global top 1000", () => {
  const store = fs.readFileSync(new URL("../lib/article-store.ts", import.meta.url), "utf8");
  const route = fs.readFileSync(
    new URL("../app/news-sitemap.xml/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    route,
    /getPublishedArticleIndex\(\s*MAX_NEWS_ITEMS,\s*\{\s*portalSection:\s*"novinky"\s*\}\s*\)/,
  );
  assert.match(
    store,
    /const\s*portalFilter\s*=\s*options\s*\.portalSection\s*\?\s*"\s*AND\s*portal_section\s*=\s*\?"\s*:\s*""/,
  );
  assert.match(
    store,
    /WHERE\s*\(\s*status\s*=\s*'published'\s*OR\s*\(\s*status\s*=\s*'scheduled'\s*AND\s*published_at\s*<=\s*\?\s*\)\s*\)\$\{\s*portalFilter\s*\}/,
  );
  assert.match(store, /\s*\.bind\(\s*\.\s*\.\s*\.bindings\s*\)/);

  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE managed_articles (id INTEGER PRIMARY KEY, slug TEXT, status TEXT, portal_section TEXT, published_at TEXT, updated_at TEXT)",
  );
  const insert = db.prepare(
    "INSERT INTO managed_articles (slug,status,portal_section,published_at,updated_at) VALUES (?,?,?,?,?)",
  );
  db.exec("BEGIN");
  for (let i = 0; i < 1205; i += 1) {
    insert.run(
      "guide-" + i,
      "published",
      "starostlivost",
      "2026-10-21T11:00:00Z",
      "2026-10-21T11:00:00Z",
    );
  }
  insert.run("news-1", "published", "novinky", "2026-10-21T10:00:00Z", "2026-10-21T10:00:00Z");
  insert.run("news-2", "scheduled", "novinky", "2026-10-21T09:00:00Z", "2026-10-21T09:00:00Z");
  insert.run("future-news", "scheduled", "novinky", "2026-10-22T09:00:00Z", "2026-10-22T09:00:00Z");
  db.exec("COMMIT");

  const rows = db
    .prepare(
      "SELECT slug FROM managed_articles WHERE (status = 'published' OR (status = 'scheduled' AND published_at <= ?)) AND portal_section = ? ORDER BY published_at DESC, updated_at DESC, id DESC LIMIT ?",
    )
    .all("2026-10-21T12:00:00Z", "novinky", 1000);
  assert.deepEqual(
    rows.map((row) => row.slug),
    ["news-1", "news-2"],
  );
  db.close();
});

test("Help sitemap excludes malformed categories instead of inventing urgent-case URLs", async () => {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE help_cases (id INTEGER PRIMARY KEY, slug TEXT, category TEXT, status TEXT, updated_at TEXT, image_url TEXT, seo_json TEXT DEFAULT '{}')",
  );
  const insert = database.prepare(
    "INSERT INTO help_cases (id,slug,category,status,updated_at,image_url,seo_json) VALUES (?,?,?,?,?,?,?)",
  );
  insert.run(1, "good-case", "docasna-opatera", "published", "2026-10-20", null, "{}");
  insert.run(2, "invalid-case", "unknown-category", "published", "2026-10-20", null, "{}");
  insert.run(3, "urgent-case", "urgentne-pripady", "published", "2026-10-20", null, "{}");
  insert.run(4, "draft-case", "urgentne-pripady", "draft", "2026-10-20", null, "{}");

  const d1 = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async all() {
              return { results: database.prepare(sql).all(...values) };
            },
          };
        },
      };
    },
  };
  const items = await listPublishedHelpSitemapRecords(d1, { batchSize: 2 });
  assert.deepEqual(
    items.map((item) => [item.slug, item.category]),
    [
      ["good-case", "docasna-opatera"],
      ["urgent-case", "urgentne-pripady"],
    ],
  );
  database.close();
});

test("public breed atlas uses trusted image paths without blocking HTML on R2 probes", () => {
  const store = fs.readFileSync(new URL("../lib/breed-store.ts", import.meta.url), "utf8");
  const atlas = store
    .split("export async function listPublishedCanonicalBreedIndex()")[1]
    ?.split("export type BreedSitemapIndexItem")[0];
  assert.ok(atlas, "Expected a dedicated public atlas index loader");
  assert.match(atlas, /image:\s*ownedBreedImage\(\s*breed\s*\.image\s*\)/);
  assert.doesNotMatch(
    atlas,
    /withAvailableBreedImages|availableBreedImage|BUCKET\s*\.(?:head|list)/,
  );
  const photo = fs.readFileSync(new URL("../components/breed-photo.tsx", import.meta.url), "utf8");
  // The image error fallback is required, but formatting whitespace in JSX is irrelevant.
  assert.match(
    photo,
    /onError=\{\s*\(\s*\)\s*=>\s*setFailed\(\s*String\(\s*props\s*\.src\s*\)\s*\)\s*\}/,
  );
  assert.match(photo, /failed\s*===\s*props\s*\.src/);
});

test("News archive uses bounded server-side pagination and preserves literal search filters", async () => {
  const { parseNewsArchive, newsArchiveReadOptions, newsArchiveHref, newsArchiveSlice, newsSearchLike, newsQuerySlug } = await import("../lib/news-archive.ts");
  const state = parseNewsArchive({ strana: "2", q: "  Labrador  " });
  assert.deepEqual(state, { page: 2, query: "Labrador", offset: 16 });
  assert.deepEqual(newsArchiveReadOptions(state, "veda-a-zdravie"), {
    portalSection: "novinky", newsCategory: "veda-a-zdravie", newsQuery: "Labrador", limit: 17, offset: 16,
  });
  assert.equal(newsArchiveHref("/novinky/veda-a-zdravie", 3, state.query), "/novinky/veda-a-zdravie?q=Labrador&strana=3");
  assert.equal(newsArchiveHref("/novinky", 1), "/novinky");
  assert.equal(parseNewsArchive({ strana: "-2" }).page, 1);
  assert.equal(parseNewsArchive({ strana: "999999" }).page, 10000);
  assert.equal(newsArchiveSlice(Array.from({ length: 17 }, (_, i) => i), state).articles.length, 16);
  assert.equal(newsArchiveSlice(Array.from({ length: 17 }, (_, i) => i), state).hasNext, true);
  assert.equal(newsArchiveSlice(Array.from({ length: 16 }, (_, i) => i), state).hasNext, false);
  assert.equal(newsQuerySlug("Čuch psa"), "cuch-psa");
  const db = new DatabaseSync(":memory:");
  assert.equal(db.prepare("SELECT ? LIKE ? ESCAPE '!' AS matches").get("100% _test!", newsSearchLike("% _test!")).matches, 1);
  assert.equal(db.prepare("SELECT ? LIKE ? ESCAPE '!' AS matches").get("100A Xtest!", newsSearchLike("% _test!")).matches, 0);
  db.close();
});

test("Subpage meta improvements leave custom editor copy intact", async () => {
  const { publicSubpageMetaDescription } = await import("../lib/subpage-seo-copy.ts");
  const path = "/starostlivost/srst-a-hygiena";
  const description = "Česanie, kúpanie, pazúry, zuby a uši.";
  assert.ok(publicSubpageMetaDescription(path, { description }).length > 100);
  assert.equal(publicSubpageMetaDescription(path, { description, metaDescription: "Vlastný text redakcie" }), "Vlastný text redakcie");
  assert.equal(publicSubpageMetaDescription("/recenzie/iny", { description }), description);
});

test("News archive searches Slovak text independently of slug, accent and letter case", async () => {
  const { buildNewsArchiveSearch, matchesNewsArchiveSearch } = await import("../lib/news-archive.ts");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE managed_articles (id INTEGER PRIMARY KEY, title TEXT, excerpt TEXT, slug TEXT, status TEXT, news_category TEXT)");
  const entries = [
    { title: "Jinny – Čuchajúca fenka", excerpt: "Dávny príbeh", slug: "old-jinny", status: "published", category: "zo-sveta" },
    { title: "Iný príbeh", excerpt: "Nečakaný VÝSKUM a gule", slug: "other-story", status: "published", category: "veda-a-zdravie" },
    { title: "Príbeh", excerpt: "výskum a 100% _test!", slug: "third", status: "published", category: "veda-a-zdravie" },
    { title: "Výskum v koncepte", excerpt: "Čuchajúca fenka", slug: "draft", status: "draft", category: "veda-a-zdravie" },
    { title: "Novinka", excerpt: "100A Xtest!", slug: "fallback-slug", status: "published", category: "zo-sveta" },
    { title: "Čuchajúca", excerpt: "fenka", slug: "unrelated", status: "published", category: "zo-sveta" },
  ];
  const insert = db.prepare("INSERT INTO managed_articles(title,excerpt,slug,status,news_category) VALUES (?,?,?,?,?)");
  for (const article of entries) insert.run(article.title, article.excerpt, article.slug, article.status, article.category);

  function results(query, category) {
    const filter = buildNewsArchiveSearch(query);
    const sql = "SELECT slug FROM managed_articles WHERE status='published' AND news_category=? AND " + filter.where + " ORDER BY id LIMIT 17 OFFSET 0";
    return db.prepare(sql).all(category, ...filter.bindings).map(row => row.slug);
  }
  for (const query of ["výskum", "VÝSKUM", "vyskum", "VYSKUM"]) {
    assert.deepEqual(results(query, "veda-a-zdravie"), ["other-story", "third"], query);
    assert.deepEqual(results(query, "zo-sveta"), []);
  }
  for (const query of ["Čuchajúca fenka", "CUCHAJUCA FENKA", "cuchajuca fenka"]) {
    assert.deepEqual(results(query, "zo-sveta"), ["old-jinny"], query);
    assert.deepEqual(entries.filter(x => x.status === "published" && x.category === "zo-sveta" && matchesNewsArchiveSearch(x, query)).map(x => x.slug), ["old-jinny"]);
  }
  assert.deepEqual(results("% _test!", "veda-a-zdravie"), ["third"]);
  assert.deepEqual(results("% _test!", "zo-sveta"), []);
  assert.deepEqual(results("' OR 1=1 --", "zo-sveta"), []);
  assert.deepEqual(results("fallback slug", "zo-sveta"), ["fallback-slug"]);
  db.close();
});
