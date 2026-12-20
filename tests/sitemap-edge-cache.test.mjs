import { readPublicSitemap } from "../scripts/read-public-sitemap.mjs";
import { sitemapIndexXml, sitemapUrlsetXml } from "../lib/sitemap-parts.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  eligiblePublicSitemapRequest, servePublicSitemap, sitemapCacheKey,
  validSitemapXml, SITEMAP_FRESH_TTL_SECONDS, SITEMAP_LAST_GOOD_TTL_SECONDS,
} from "../lib/sitemap-edge-cache.ts";

const uri = "https://psipedia.sk/sitemap.xml";
const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://psipedia.sk/</loc></url></urlset>';
const validResponse = () => new Response(xml, { status: 200, headers: { "Content-Type": "application/xml" } });
const failedResponse = () => new Response("Origin failure", { status: 500 });

function fakeCache() {
  const store = new Map();
  const calls = [];
  return {
    calls, store,
    async match(request) { calls.push(["match", request.url]); return store.get(request.url)?.clone(); },
    async put(request, response) { calls.push(["put", request.url]); store.set(request.url, response.clone()); },
  };
}
function background() {
  const jobs = [];
  return { jobs, waitUntil(task) { jobs.push(task); }, async drain() { await Promise.all(jobs); } };
}

test("only anonymous, queryless GET sitemap is eligible", () => {
  assert.equal(eligiblePublicSitemapRequest(new Request(uri)), true);
  assert.equal(eligiblePublicSitemapRequest(new Request("https://psipedia.sk/sitemap-articles.xml")), true);
  for (const request of [
    new Request(uri, { method: "HEAD" }),
    new Request(uri + "?preview=1"),
    new Request(uri, { headers: { cookie: "session=x" } }),
    new Request(uri, { headers: { authorization: "Bearer secret" } }),
    new Request(uri, { headers: { range: "bytes=0-100" } }),
    new Request("https://psipedia.sk/news-sitemap.xml"),
    new Request("https://psipedia.sk/api/admin/foo"),
    new Request("https://psipedia.sk/sitemap-not-a-group.xml"),
  ]) assert.equal(eligiblePublicSitemapRequest(request), false);
});

test("XML validator refuses empty, broken, noncanonical and dangerous snapshots", () => {
  assert.equal(validSitemapXml(xml), true);
  assert.equal(validSitemapXml("<urlset></urlset>"), false);
  assert.equal(validSitemapXml("<html>error</html>"), false);
  assert.equal(validSitemapXml('<urlset><loc>https://evil.com/</loc></urlset>'), false);
  assert.equal(validSitemapXml('<!DOCTYPE x><urlset><loc>https://psipedia.sk/</loc></urlset>'), false);
  assert.equal(validSitemapXml('<urlset><loc>https://psipedia.sk/</loc>'), false);
});

test("two independent Cache API slots: fresh HIT and last-good on 500", async () => {
  const cache = fakeCache(), ctx = background();
  let originCalls = 0;
  const origin = async () => { originCalls++; return validResponse(); };
  const first = await servePublicSitemap(new Request(uri), origin, cache, ctx);
  assert.equal(first.status, 200);
  assert.equal(originCalls, 1);
  await ctx.drain();
  const fresh = cache.store.get(sitemapCacheKey(uri, "fresh").url);
  const backup = cache.store.get(sitemapCacheKey(uri, "last-good").url);
  assert.equal(fresh.headers.get("cache-control"), "public, max-age=" + SITEMAP_FRESH_TTL_SECONDS);
  assert.equal(backup.headers.get("cache-control"), "public, max-age=" + SITEMAP_LAST_GOOD_TTL_SECONDS);
  const hit = await servePublicSitemap(new Request(uri), origin, cache, background());
  assert.equal(hit.status, 200);
  assert.equal(originCalls, 1, "fresh hit must not query D1 again");
  cache.store.delete(sitemapCacheKey(uri, "fresh").url);
  const served = await servePublicSitemap(new Request(uri), failedResponse, cache, background());
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("x-psipedia-sitemap-cache"), "LAST_GOOD");
  assert.equal(served.headers.get("cache-control"), "no-store");
  assert.equal(await served.text(), xml);
});

test("cold POP does not fabricate success; origin 500 remains 500", async () => {
  const result = await servePublicSitemap(new Request(uri), failedResponse, fakeCache(), background());
  assert.equal(result.status, 500);
});

test("invalid public XML, private, Set-Cookie and 404 cannot contaminate snapshot", async () => {
  const cache = fakeCache();
  const candidates = [
    new Response("<html>wrong</html>", { status: 200, headers: { "content-type": "application/xml" } }),
    new Response(xml, { status: 200, headers: { "content-type": "application/xml", "cache-control": "private, no-store" } }),
    new Response(xml, { status: 200, headers: { "content-type": "application/xml", "set-cookie": "session=x" } }),
    new Response("404", { status: 404 }),
  ];
  for (const response of candidates) {
    const ctx = background();
    const returned = await servePublicSitemap(new Request(uri), () => Promise.resolve(response), cache, ctx);
    assert.equal(returned.status, response === candidates[0] ? 502 : response.status);
    await ctx.drain();
  }
  assert.equal(cache.calls.some(([action]) => action === "put"), false);
});

test("origin exception falls back only when last-good exists", async () => {
  const cache = fakeCache(), ctx = background();
  await servePublicSitemap(new Request(uri), async () => validResponse(), cache, ctx);
  await ctx.drain();
  cache.store.delete(sitemapCacheKey(uri, "fresh").url);
  const saved = await servePublicSitemap(new Request(uri), async () => { throw new Error("D1 down"); }, cache, background());
  assert.equal(saved.status, 200);
  cache.store.clear();
  await assert.rejects(servePublicSitemap(new Request(uri), async () => { throw new Error("D1 down"); }, cache, background()), /D1 down/);
});

test("query and authenticated calls bypass cache and never receive old public snapshot", async () => {
  const cache = fakeCache();
  const request = new Request(uri, { headers: { cookie: "login" } });
  const response = await servePublicSitemap(request, failedResponse, cache, background());
  assert.equal(response.status, 500);
  assert.equal(cache.calls.length, 0);
});

test("Worker invokes sitemap guard before HTML cache and does not affect other routes", () => {
  const worker = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const start = worker.indexOf("const sitemapPart = publicSitemapPart(url.pathname)");
  assert.ok(start > 0);
  assert.ok(start < worker.indexOf("const cache = publicHtmlCache("));
  assert.match(worker.slice(start, worker.indexOf("const cache = publicHtmlCache(", start)), /servePublicSitemap\(request, origin, storage, ctx\)/);
  assert.match(worker.slice(start, worker.indexOf("const cache = publicHtmlCache(", start)), /isWorkersDevPreview[\s\S]*?"X-Robots-Tag": "noindex, nofollow"/);
  const sitemap = readFileSync(new URL("../app/sitemap.ts", import.meta.url), "utf8");
  assert.match(sitemap, /sitemap_generation_failed/);
  assert.match(sitemap, /SitemapStageError/);
});

test("origin cache/privacy prohibitions on 500 never substitute last-good XML", async () => {
  for (const headers of [
    { "cache-control": "private" }, { "cache-control": "no-store" },
    { "cache-control": "no-cache" }, { "set-cookie": "session=private" }, { vary: "*" },
  ]) {
    const cache = fakeCache(), ctx = background();
    await servePublicSitemap(new Request(uri), async () => validResponse(), cache, ctx);
    await ctx.drain();
    cache.store.delete(sitemapCacheKey(uri, "fresh").url);
    const original = new Response("unavailable", { status: 500, headers });
    const result = await servePublicSitemap(new Request(uri), async () => original, cache, background());
    assert.equal(result, original);
    assert.equal(result.status, 500);
  }
});

test("invalid origin XML is 502 when cold and bounded stale fallback when warm", async () => {
  const cache = fakeCache(), ctx = background();
  const invalid = () => new Response("<html>broken</html>", { headers: { "content-type": "application/xml" } });
  const cold = await servePublicSitemap(new Request(uri), async () => invalid(), cache, ctx);
  assert.equal(cold.status, 502);
  assert.equal(cold.headers.get("cache-control"), "no-store");
  assert.equal(cache.store.size, 0);
  await servePublicSitemap(new Request(uri), async () => validResponse(), cache, ctx);
  await ctx.drain();
  cache.store.delete(sitemapCacheKey(uri, "fresh").url);
  const warm = await servePublicSitemap(new Request(uri), async () => invalid(), cache, ctx);
  assert.equal(await warm.text(), xml);
  assert.equal(warm.headers.get("cache-control"), "no-store", "downstream must not extend stale lifetime");
  cache.store.delete(sitemapCacheKey(uri, "last-good").url);
  assert.equal((await servePublicSitemap(new Request(uri), async () => invalid(), cache, ctx)).status, 502);
});

test("cache read/write and background-registration failures preserve valid origin", async () => {
  const storage = {
    match() { throw new Error("cache unavailable"); },
    put() { throw new Error("cache write unavailable"); },
  };
  const ctx = { waitUntil() { throw new Error("context closed"); } };
  const result = await servePublicSitemap(new Request(uri), async () => validResponse(), storage, ctx);
  assert.equal(result.status, 200);
  assert.equal(await result.text(), xml);
  await new Promise((resolve) => setImmediate(resolve));
});

test("sitemap index keeps real metadata in leaves and rejects foreign or recursive children", async () => {
  const index = sitemapIndexXml("https://psipedia.sk", ["articles", "breeds"]);
  const article = "https://psipedia.sk/novinky/example";
  const breed = "https://psipedia.sk/plemena/group/breed";
  const leaf = sitemapUrlsetXml([{
    url: article, lastModified: new Date("2026-12-19T13:00:00Z"),
    changeFrequency: "monthly", priority: 0.8, images: ["https://psipedia.sk/picture.webp?size=a&fmt=b"],
  }]);
  assert.ok(validSitemapXml(index));
  assert.ok(validSitemapXml(leaf));
  assert.match(leaf, /<lastmod>2026-12-19T13:00:00.000Z<\/lastmod>/);
  assert.match(leaf, /<image:loc>[^<]+size=a&amp;fmt=b<\/image:loc>/);
  assert.match(leaf, /<changefreq>monthly<\/changefreq>/);
  assert.match(leaf, /<priority>0.8<\/priority>/);
  assert.throws(() => sitemapUrlsetXml([]), /invalid-sitemap-urlset-count/);
  const docs = new Map([
    ["/sitemap.xml", index],
    ["/sitemap-articles.xml", leaf],
    ["/sitemap-breeds.xml", sitemapUrlsetXml([{ url: breed }])],
  ]);
  assert.deepEqual((await readPublicSitemap({ requireIndex: true, getXml: async (path) => docs.get(path) })).urls, [article, breed]);
  await assert.rejects(() => readPublicSitemap({ requireIndex: true, getXml: async () => index.replace("psipedia.sk", "wrong.example") }), /Invalid child sitemap URL/);
  await assert.rejects(() => readPublicSitemap({ requireIndex: true, getXml: async () => index }), /not a sitemap leaf/);
});

test("sitemap children have independent last-good caches and failures never cache an empty map", async () => {
  const cache = fakeCache(), ctx = background();
  const leaf = new Request("https://psipedia.sk/sitemap-articles.xml");
  const other = new Request("https://psipedia.sk/sitemap-breeds.xml");
  await servePublicSitemap(leaf, async () => validResponse(), cache, ctx);
  await ctx.drain();
  cache.store.delete(sitemapCacheKey(leaf.url, "fresh").url);
  const fail = async () => new Response("unavailable", { status: 503 });
  assert.equal((await servePublicSitemap(leaf, fail, cache, background())).headers.get("x-psipedia-sitemap-cache"), "LAST_GOOD");
  assert.equal((await servePublicSitemap(other, fail, cache, background())).status, 503);
  assert.equal((await servePublicSitemap(other, async () => new Response("missing", { status: 404 }), cache, background())).status, 404);
  assert.equal(cache.store.has(sitemapCacheKey(other.url, "last-good").url), false);
});
