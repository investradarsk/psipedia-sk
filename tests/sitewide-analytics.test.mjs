import { trafficDay } from "../lib/traffic-day.ts";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isSafeSiteAnalyticsPath } from "../lib/site-analytics-public.ts";
import { recordSitePageView } from "../lib/site-analytics.ts";
import { loadSiteTrafficReport } from "../lib/site-analytics-report.ts";
import { loadSitePageTrafficReport, parseSiteTrafficPage } from "../lib/site-analytics-page-report.ts";
import { classifySiteEntryChannel } from "../lib/site-analytics-channel.ts";
import { classifySiteActionClick } from "../lib/site-analytics-action.ts";
import { loadSiteActionReport, recordSiteAction } from "../lib/site-analytics-action-report.ts";
import { loadSiteEntryChannelReport, recordSiteEntryChannel } from "../lib/site-analytics-attribution.ts";

const migration = await readFile(
  new URL("../drizzle/0168_sitewide_first_party_analytics.sql", import.meta.url),
  "utf8",
);
const now = new Date("2026-11-14T20:37:41.000Z");

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migration);
  const queries = [];
  const database = {
    prepare(sql) {
      queries.push(sql);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() { return sqlite.prepare(sql).run(...args); },
        runSync() { return sqlite.prepare(sql).run(...args); },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => ({
          meta: { changes: statement.runSync().changes },
        }));
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { sqlite, database, queries };
}

test("0168 creates exactly two aggregate-only tables with no visitor metadata", () => {
  const { sqlite } = fixture();
  try {
    const tables = sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    ).all().map((row) => row.name);
    assert.deepEqual(tables, [
      "site_analytics_hourly",
      "site_analytics_pages_hourly",
    ]);
    const schema = sqlite.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table'",
    ).all().map((row) => row.sql).join("\n");
    assert.doesNotMatch(schema, /visitor|session|source|device|referrer|user.agent|\bip\b|hash|cookie/i);
  } finally {
    sqlite.close();
  }
});

test("only eligible public page paths are counted, never a query or private route", () => {
  assert.equal(isSafeSiteAnalyticsPath("/"), true);
  assert.equal(isSafeSiteAnalyticsPath("/plemena/labradorsky-retriever"), true);
  assert.equal(isSafeSiteAnalyticsPath("/podujatia/psi-den-2026"), true);
  for (const unsafe of [
    "/admin", "/admin/clanky/1", "/partner/login", "/api/analytics/pageview",
    "/recenzia/prihlasenie", "/_next/static/chunk.js", "/?email=abc",
    "/foo#bar", "//other.example/", "/foo/../bar",
    "/adresar/foo/%40personal-email", "https://other.example/",
  ]) assert.equal(isSafeSiteAnalyticsPath(unsafe), false, unsafe);
});

test("single view increases two hourly counters, with zero individual events", async () => {
  const { sqlite, database, queries } = fixture();
  try {
    const first = await recordSitePageView({
      path: "/", now, database,
    });
    assert.deepEqual(first, { recorded: true });
    assert.equal(queries.length, 2);
    assert.ok(queries.every((sql) => /site_analytics_(?:pages_)?hourly/.test(sql)));
    assert.equal(sqlite.prepare("SELECT pageviews FROM site_analytics_hourly").get().pageviews, 1);
    assert.deepEqual(
      { ...sqlite.prepare("SELECT path, pageviews FROM site_analytics_pages_hourly").get() },
      { path: "/", pageviews: 1 },
    );
    await recordSitePageView({ path: "/", now, database });
    await recordSitePageView({
      path: "/plemena/labradorsky-retriever", now, database,
    });
    assert.equal(sqlite.prepare("SELECT pageviews FROM site_analytics_hourly").get().pageviews, 3);
    assert.deepEqual(
      sqlite.prepare("SELECT path, pageviews FROM site_analytics_pages_hourly ORDER BY path").all().map((row) => ({ ...row })),
      [
        { path: "/", pageviews: 2 },
        { path: "/plemena/labradorsky-retriever", pageviews: 1 },
      ],
    );
  } finally {
    sqlite.close();
  }
});

test("hourly and page rollups remain consistent across midnight UTC", async () => {
  const { sqlite, database } = fixture();
  try {
    await recordSitePageView({
      path: "/clanky/jeden", database,
      now: new Date("2026-11-13T23:30:00Z"),
    });
    await recordSitePageView({
      path: "/clanky/dva", database,
      now: new Date("2026-11-14T00:30:00Z"),
    });
    const total = sqlite.prepare(
      "SELECT SUM(pageviews) AS n FROM site_analytics_hourly",
    ).get().n;
    const pages = sqlite.prepare(
      "SELECT SUM(pageviews) AS n FROM site_analytics_pages_hourly",
    ).get().n;
    assert.equal(total, 2);
    assert.equal(pages, 2);
    assert.equal(sqlite.prepare(
      "SELECT COUNT(*) AS n FROM site_analytics_hourly",
    ).get().n, 2);
  } finally {
    sqlite.close();
  }
});

test("admin report returns only total, time-series and top public pages", async () => {
  const { sqlite, database } = fixture();
  try {
    for (const path of ["/", "/", "/plemena/labrador"]) {
      assert.deepEqual(
        await recordSitePageView({ path, now, database }),
        { recorded: true },
      );
    }
    const report = await loadSiteTrafficReport({
      window: "24h", now, database,
    });
    assert.equal(report.available, true);
    assert.equal(report.pageviews, 3);
    assert.equal(report.points.reduce((sum, point) => sum + point.pageviews, 0), 3);
    assert.deepEqual(report.topPages, [
      { path: "/", pageviews: 2 },
      { path: "/plemena/labrador", pageviews: 1 },
    ]);
    for (const banned of [
      "uniqueVisitors", "sessions", "activeSessions5m",
      "sources", "devices", "referrers", "ipAddresses",
    ]) assert.equal(banned in report, false, banned);
    const all = await loadSiteTrafficReport({
      window: "all", now, database,
    });
    assert.equal(all.pageviews, 3);
    assert.equal(all.points.length, 12);
  } finally {
    sqlite.close();
  }
});

test("unavailable data is distinct from a genuine zero count", async () => {
  const unavailable = await loadSiteTrafficReport({
    window: "30d", now, database: null,
  });
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.pageviews, null);
  const { sqlite, database } = fixture();
  try {
    const empty = await loadSiteTrafficReport({
      window: "30d", now, database,
    });
    assert.equal(empty.available, true);
    assert.equal(empty.pageviews, 0);
    assert.deepEqual(empty.topPages, []);
  } finally {
    sqlite.close();
  }
});

test("global view tracker sends only a pathname and optional fixed channel, never browser identifiers", async () => {
  const tracker = await readFile(
    new URL("../components/site-analytics-tracker.tsx", import.meta.url),
    "utf8",
  );
  const schema = await readFile(
    new URL("../drizzle/0168_sitewide_first_party_analytics.sql", import.meta.url),
    "utf8",
  );
  assert.match(tracker, /JSON\.stringify\(\{ path: pathname \}\)/);
  assert.match(tracker, /credentials: "same-origin"/);
  assert.match(tracker, /visibilityState !== "visible"/);
  assert.doesNotMatch(tracker, /localStorage|sessionStorage|document\.cookie|consent|gtag|randomUUID/);
  assert.match(tracker, /JSON\.stringify\(\{ path: pathname, entryChannel \}\)/);
  assert.match(tracker, /referrerPolicy: "no-referrer"/);
  const ddl = schema.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
  assert.doesNotMatch(ddl, /HMAC|visitor|session|source|device|ip:|security_rate_limits|personal/i);
});

test("admin UI exposes a count, time-series and top pages only", async () => {
  const ui = await readFile(
    new URL("../components/admin-site-traffic-panel.tsx", import.meta.url),
    "utf8",
  );
  assert.match(ui, /Zobrazenia stránok/);
  assert.match(ui, /Vývoj zobrazení/);
  assert.match(ui, /Najnavštevovanejšie stránky/);
  assert.doesNotMatch(ui, /Unikátni návštevníci|Aktívne relácie|Odkiaľ návštevníci|Zariadenia/);
});

test("per-page drill-down compares adjacent hourly windows without changing all-site totals", async () => {
  const { sqlite, database } = fixture();
  const path = "/podujatia/psi-den";
  try {
    for (const [viewPath, time] of [
      [path, "2026-11-12T20:59:59Z"], // before prior window
      [path, "2026-11-12T21:00:00Z"], // first hour of prior window
      [path, "2026-11-13T20:59:59Z"], // last hour of prior window
      [path, "2026-11-13T21:00:00Z"], // first hour of current window
      [path, "2026-11-14T20:00:00Z"],
      [path, "2026-11-14T20:15:00Z"],
      [path, "2026-11-14T21:00:00Z"], // future hour must not be included
      ["/", "2026-11-14T20:15:00Z"], // unrelated page
    ]) {
      await recordSitePageView({ path: viewPath, now: new Date(time), database });
    }
    const selected = await loadSitePageTrafficReport({ path, window: "24h", now, database });
    assert.equal(selected.total, 3);
    assert.equal(selected.previousTotal, 2);
    assert.equal(selected.points.length, 24);
    assert.deepEqual(selected.points.map((point) => point.pageviews), [1, ...Array(22).fill(0), 2]);
    assert.equal((await loadSiteTrafficReport({ window: "24h", now, database })).pageviews, 4);
  } finally {
    sqlite.close();
  }
});

test("per-page report supports day groups, all-time history and real zeros", async () => {
  const { sqlite, database } = fixture();
  const path = "/plemena/labrador";
  try {
    for (const time of ["2024-01-01T10:00:00Z", "2026-11-07T20:40:00Z", "2026-11-07T21:00:00Z", "2026-11-14T20:00:00Z"]) {
      await recordSitePageView({ path, database, now: new Date(time) });
    }
    const week = await loadSitePageTrafficReport({ path, window: "7d", now, database });
    assert.equal(week.total, 2);
    assert.equal(week.previousTotal, 1);
    assert.deepEqual(week.points.map((point) => point.pageviews), [1, 0, 0, 0, 0, 0, 1]);
    const month = await loadSitePageTrafficReport({ path, window: "30d", now, database });
    assert.equal(month.points.length, 30);
    assert.equal(month.total, 3);
    assert.equal(month.previousTotal, 0);
    const all = await loadSitePageTrafficReport({ path, window: "all", now, database });
    assert.equal(all.total, 4);
    assert.equal(all.previousTotal, null);
    assert.equal(all.points.length, 12);
    assert.equal(all.points.at(-1).pageviews, 3);
    const empty = await loadSitePageTrafficReport({ path: "/", window: "7d", now, database });
    assert.equal(empty.total, 0);
    assert.equal(empty.previousTotal, 0);
    assert.ok(empty.points.every((point) => point.pageviews === 0));
  } finally {
    sqlite.close();
  }
});

test("the drill-down rejects private/external paths and distinguishes a failed query from zero", async () => {
  for (const path of ["/admin/nastavenia", "/api/data", "//example.test/", "/some/../page",
    "/novinky?campaign=example", "/novinky#faq", ["//example.test", "/"], undefined]) {
    assert.equal(parseSiteTrafficPage(path), null);
  }
  assert.equal(parseSiteTrafficPage("/"), "/");
  assert.equal(parseSiteTrafficPage("/novinky/test"), "/novinky/test");
  const unavailable = await loadSitePageTrafficReport({
    path: "/", window: "24h", now, database: { prepare() { throw new Error("offline"); } },
  });
  assert.equal(unavailable.total, null);
  assert.equal(unavailable.previousTotal, null);
});

test("Admin statistics checks permissions first and keeps selected page across time filters", async () => {
  const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
  const route = await read("../app/admin/nastavenia/statistiky/page.tsx");
  const ui = await read("../components/admin-site-traffic-panel.tsx");
  const filters = await read("../components/admin-traffic-dashboard.tsx");
  assert.ok(route.indexOf("await requireAdminPageUser(") < route.indexOf("loadSitePageTrafficReport({"));
  assert.match(route, /parseSiteTrafficPage\(query\.stranka\)/);
  assert.match(ui, /id="detail-stranky"/);
  assert.match(ui, /Predchádzajúce obdobie/);
  assert.match(ui, /encodeURIComponent\(row\.path\)/);
  assert.match(ui, /Verejná stránka/);
  assert.match(filters, /encodeURIComponent\(pageReport\.path\)/);
});

test("entry source classification is fixed and only applies to external entries", () => {
  const classify = (referrer, search = "") =>
    classifySiteEntryChannel({ referrer, search, ownOrigin: "https://psipedia.sk" });
  assert.equal(classify("https://www.google.sk/search?q=private"), "google");
  assert.equal(classify("https://www.google.com/search?q=private"), "google");
  assert.equal(classify("https://l.facebook.com/l.php?u=example"), "facebook");
  assert.equal(classify("https://facebook.com.attacker.test/"), "other");
  assert.equal(classify("https://www.google.sk.attacker.test/"), "other");
  assert.equal(classify("https://www.psipedia.sk/novinky/old"), null);
  assert.equal(classify(""), "direct-unknown");
  const tag = "?utm_source=facebook&utm_medium=social&utm_campaign=psipedia";
  assert.equal(classify("", tag + "&utm_content=not-collected&fbclid=not-collected"), "facebook-tagged");
  assert.equal(classify("", tag + "&utm_campaign=duplicate"), "direct-unknown");
  assert.equal(classify("", "?utm_source=unknown-raw-value"), "direct-unknown");
  assert.equal(classify("https://psipedia.sk/aktivity", tag), null);
});

test("only newly captured coarse entry channels are aggregated and scoped to the page", async () => {
  const ddl = await readFile(new URL("../drizzle/0192_site_analytics_entry_channels.sql", import.meta.url), "utf8");
  const { sqlite, database } = fixture();
  try {
    assert.equal((await loadSiteEntryChannelReport({ window: "24h", now, database })).available, false);
    const path = "/podujatia/psi-den";
    await recordSitePageView({ path, now, database });
    assert.equal(await recordSiteEntryChannel({ path, channel: "google", now, database }), false);
    assert.equal((await loadSiteTrafficReport({ window: "24h", now, database })).pageviews, 1);
    sqlite.exec(ddl);
    const columns = sqlite.prepare("PRAGMA table_info(site_analytics_entry_channels_hourly)").all();
    assert.deepEqual(columns.map((row) => row.name), ["bucket_hour", "path", "channel", "entry_views"]);
    const priorOnly = await loadSiteEntryChannelReport({ path, window: "24h", now, database });
    assert.equal(priorOnly.counts.find((row) => row.channel === "direct-unknown").entryViews, 0);
    for (const [viewPath, channel] of [[path, "google"], [path, "facebook-tagged"], ["/", "direct-unknown"]]) {
      await recordSitePageView({ path: viewPath, now, database });
      assert.equal(await recordSiteEntryChannel({ path: viewPath, channel, now, database }), true);
    }
    assert.equal(await recordSiteEntryChannel({ path, channel: "https://other.example/private", now, database }), false);
    assert.equal(await recordSiteEntryChannel({ path: "/admin", channel: "google", now, database }), false);
    await recordSiteEntryChannel({ path, channel: "other", now: new Date("2026-09-10T00:00:00Z"), database });
    const report = await loadSiteEntryChannelReport({ path, window: "24h", now, database });
    assert.deepEqual(report.counts.filter((row) => row.entryViews > 0), [
      { channel: "google", entryViews: 1 }, { channel: "facebook-tagged", entryViews: 1 },
    ]);
    const global = await loadSiteEntryChannelReport({ window: "24h", now, database });
    assert.equal(global.counts.reduce((sum, row) => sum + row.entryViews, 0), 3);
    assert.equal((await loadSiteTrafficReport({ window: "24h", now, database })).pageviews, 4);
  } finally {
    sqlite.close();
  }
});

test("only explicit registration, related and external sponsored links are classified", () => {
  const path = "/podujatia/psi-den";
  const click = (href, overrides = {}) => classifySiteActionClick({
    path, ownOrigin: "https://psipedia.sk", href, marker: null, isInsideRelated: false,
    sponsored: false, ...overrides,
  });
  const register = { marker: "event-registration" };
  assert.equal(click("https://example.test/registration?secret=ignored", register), "event-registration");
  assert.equal(click("https://example.test/registration", { ...register, path: "/podujatia" }), null);
  assert.equal(click("https://example.test/registration", { ...register, path: "/admin/podujatia" }), null);
  assert.equal(click("https://example.test/organizer"), null);
  assert.equal(click("mailto:organizer@example.test", register), null);
  assert.equal(click("/aktivity/canicross", { marker: "related-content" }), "related-content");
  assert.equal(click("/aktivity/canicross", { isInsideRelated: true }), "related-content");
  assert.equal(click("/aktivity/canicross"), null);
  assert.equal(click("https://example.test/aktivity/canicross", { isInsideRelated: true }), null);
  assert.equal(click(path + "#info", { isInsideRelated: true }), null);
  assert.equal(click("https://example.test/shop?token=ignored", { sponsored: true }), "affiliate");
  assert.equal(click("https://www.psipedia.sk/aktivity/test", { sponsored: true }), null);
});

test("actions have their own bounded aggregates and never increment pageviews", async () => {
  const { sqlite, database } = fixture();
  const ddl = await readFile(new URL("../drizzle/0193_site_analytics_actions.sql", import.meta.url), "utf8");
  const path = "/podujatia/psi-den";
  try {
    assert.equal((await loadSiteActionReport({ window: "24h", now, database })).available, false);
    await recordSitePageView({ path, now, database });
    assert.equal(await recordSiteAction({ path, action: "event-registration", now, database }), false);
    sqlite.exec(ddl);
    const columns = sqlite.prepare("PRAGMA table_info(site_analytics_actions_hourly)").all();
    assert.deepEqual(columns.map((row) => row.name), ["bucket_hour", "path", "action", "clicks"]);
    const record = (action, actionPath = path, actionNow = now) =>
      recordSiteAction({ path: actionPath, action, now: actionNow, database });
    assert.equal(await record("event-registration"), true);
    assert.equal(await record("event-registration"), true);
    assert.equal(await record("related-content", "/aktivity/canicross"), true);
    assert.equal(await record("affiliate", "/aktivity/canicross"), true);
    assert.equal(await record("affiliate", path, new Date("2026-01-01T10:00:00Z")), true);
    assert.equal(await record("completed-registration"), false);
    assert.equal(await record("affiliate", "/admin"), false);
    assert.equal(await record("event-registration", "/"), false);
    const eventCounts = (await loadSiteActionReport({ path, window: "24h", now, database })).counts;
    assert.deepEqual(eventCounts, [
      { action: "event-registration", clicks: 2 },
      { action: "related-content", clicks: 0 },
      { action: "affiliate", clicks: 0 },
    ]);
    const global = await loadSiteActionReport({ window: "24h", now, database });
    assert.equal(global.counts.reduce((sum, row) => sum + row.clicks, 0), 4);
    assert.equal((await loadSiteTrafficReport({ window: "24h", now, database })).pageviews, 1);
  } finally {
    sqlite.close();
  }
});

test("the public tracker owns only fixed action markers and the Admin labels clicks not conversions", async () => {
  const read = (file) => readFile(new URL(file, import.meta.url), "utf8");
  assert.match(await read("../components/event-detail.tsx"), /href=\{event\.registrationUrl\}\s+data-analytics-action="event-registration"/);
  assert.match(await read("../components/article-blocks.tsx"), /data-analytics-action="related-content"/);
  assert.match(await read("../components/article-detail.tsx"), /data-analytics-related-content/);
  const tracker = await read("../components/site-action-analytics-tracker.tsx");
  assert.match(tracker, /JSON\.stringify\(\{ path, action \}\)/);
  assert.match(tracker, /event\.isTrusted/);
  assert.doesNotMatch(tracker, /preventDefault|localStorage|sessionStorage/);
  const ui = await read("../components/admin-site-action-panel.tsx");
  assert.match(ui, /nie dokončené registrácie, nákupy ani jednotlivých ľudí/);
});

test("site and page totals respect local midnight and compare the previous calendar day", async () => {
  const { sqlite, database } = fixture();
  const path = "/podujatia/psi-den";
  try {
    for (const time of [
      "2026-10-23T21:59:59Z", "2026-10-23T22:00:00Z", "2026-10-24T21:59:59Z",
      "2026-10-24T22:00:00Z", "2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z",
      "2026-10-25T22:59:59Z", "2026-10-25T23:00:00Z",
    ]) {
      await recordSitePageView({ database, path, now: new Date(time) });
    }
    const input = { database, now, window: "24h", day: trafficDay("2026-10-25", now) };
    const site = await loadSiteTrafficReport(input);
    const page = await loadSitePageTrafficReport({ ...input, path });
    assert.equal(site.pageviews, 4);
    assert.equal(site.topPages[0].pageviews, 4);
    assert.equal(page.total, 4);
    assert.equal(page.previousTotal, 2);
    assert.deepEqual(page.points, site.points);
    assert.equal(page.points.length, 25);
    assert.equal(page.points[2].pageviews, 1);
    assert.equal(page.points[3].pageviews, 1);
  } finally {
    sqlite.close();
  }
});
