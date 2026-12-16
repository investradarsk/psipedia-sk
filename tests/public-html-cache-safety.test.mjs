import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { matchOptionalPublicCache, putOptionalPublicCache } from "../lib/optional-read-recovery.ts";
import { versionedPublicHtmlCacheUrl } from "../lib/public-html-cache.ts";
import { isExplicitAnonymousHtmlRoute, isSafePublicHtmlVary } from "../lib/public-anonymous-html-cache.ts";

const source = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");

// Load only Worker cache helpers, stripping the small TypeScript annotations.
// This runs the real source logic without booting the application or fetching data.
function cacheOps(storage) {
  const begin = source.indexOf("function publicHtmlCache(");
  const end = source.indexOf("\nfunction responseWithHeader(", begin);
  assert.ok(begin >= 0 && end > begin);
  const cacheSrc = source.slice(begin, end)
    .replace(
      "(request: Request, url: URL, workerVersionId?: string): { storage: Cache; key: Request } | null",
      "(request, url, workerVersionId)",
    )
    .replace('(status: "HIT" | "MISS"): Record<string, string>', "(status)")
    .replaceAll("value: string", "value")
    .replaceAll("response: Response", "response")
    .replaceAll("): boolean", ")")
    .replace("(globalThis as unknown as { caches?: { default?: Cache } })", "globalThis");
  const headStart = source.indexOf("function responseWithHeaders(", end);
  const headEnd = source.indexOf("\nfunction isReviewAuthorRoute(", headStart);
  const headSrc = source.slice(headStart, headEnd)
    .replace("(response: Response, values: Record<string, string>): Response", "(response, values)");
  const routeStart = source.indexOf("function isReviewAuthorRoute(", headEnd);
  const routeEnd = source.indexOf("\nasync function verifyAccessIdentity(", routeStart);
  const routeSrc = source.slice(routeStart, routeEnd)
    .replaceAll("pathname: string", "pathname")
    .replaceAll("): boolean", ")");

  assert.ok(headStart > end && headEnd > headStart && routeStart >= headEnd && routeEnd > routeStart);
  assert.doesNotMatch(cacheSrc, /\bas unknown as\b|:\s*Response\b|:\s*Request\b/);

  const check = source.indexOf("if (!cache || (!isCacheableHtmlResponse(response) && !isExplicitAnonymousSsrHtml(response, url.pathname))) return response;");
  const rewrite = source.indexOf('const cacheable = responseWithHeaders(response, publicHtmlCacheHeaders("MISS"));');
  const put = source.indexOf("ctx.waitUntil(putOptionalPublicCache(cache.storage, cache.key, cacheable.clone(), \"html\"))");
  assert.ok(check >= 0 && rewrite > check && put > rewrite, "Must check upstream response before overwriting and caching");

  const setup = "const globalThis = { caches: { default: storage } };\n" +
    "const ADMIN_AUTH_PATHS = [\"/admin\", \"/api/admin\"];\n" +
    "const PUBLIC_HTML_CACHE_TTL_SECONDS = 45;\n" +
    "const USER_EMAIL_HEADER = \"oai-authenticated-user-email\";\n" +
    "const ADMIN_AUTHORIZED_HEADER = \"x-psipedia-admin-authorized\";\n" +
    "const AUTH_PROVIDER_HEADER = \"x-psipedia-auth-provider\";\n";
  return new Function("storage", "versionedPublicHtmlCacheUrl", "isExplicitAnonymousHtmlRoute", "isSafePublicHtmlVary",
    setup + routeSrc + "\n" + cacheSrc + "\n" + headSrc + "\n" +
    "return {publicHtmlCache, publicHtmlCacheHeaders, isCacheableHtmlResponse, responseWithHeaders};"
  )(storage, versionedPublicHtmlCacheUrl, isExplicitAnonymousHtmlRoute, isSafePublicHtmlVary);
}

function html(control = "public, s-maxage=120", extra = {}, status = 200) {
  return new Response("<html>safe fixture</html>", {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...(control === null ? {} : { "Cache-Control": control }), ...extra },
  });
}

test("public HTML allows normal anonymous HTML but blocks private/no-store and revalidation", () => {
  const { isCacheableHtmlResponse: allowed } = cacheOps({});
  assert.equal(allowed(html()), true);
  assert.equal(allowed(html(null)), true);
  assert.equal(allowed(html("public, max-age=45")), true);
  for (const control of [
    "private", "PRIVATE, max-age=900", 'private="Set-Cookie, Authorization"',
    "no-store", "public, NO-STORE", "no-cache", 'no-cache="Set-Cookie"',
    "must-revalidate", "proxy-revalidate", "max-age=0", "s-maxage=0",
    's-maxage="0"', "public, max-age=30", "public, s-maxage=44",
    "max-age=bogus", "s-maxage", "max-age=-1", "max-age=" + "9".repeat(320),
  ]) assert.equal(allowed(html(control)), false, control);
});

test("CDN, Surrogate, Pragma and Vary restrictions cannot be overwritten", () => {
  const { isCacheableHtmlResponse: allowed } = cacheOps({});
  for (const name of ["CDN-Cache-Control", "Cloudflare-CDN-Cache-Control", "Surrogate-Control"]) {
    for (const value of ["private", "no-store", "no-cache", "s-maxage=0"]) {
      assert.equal(allowed(html("public, s-maxage=120", { [name]: value })), false, name + ": " + value);
    }
  }
  assert.equal(allowed(html(null, { Pragma: "no-cache" })), false);
  for (const vary of ["*", "Cookie", "Accept-Encoding, Authorization", "CF-Access-JWT-Assertion"]) {
    assert.equal(allowed(html(null, { Vary: vary })), false, vary);
  }
  assert.equal(allowed(html(null, { Vary: "Accept-Encoding" })), true);
  assert.equal(allowed(html(null, { Vary: "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Url" })), true);
  // Shared HTML cache keys do not encode these representations. Fail closed.
  // "Accept" is the one exception: ingress only admits document navigations
  // (Accept includes text/html or */*), so no other representation can enter.
  for (const vary of ["Accept-Language", "User-Agent", "Origin", "X-Experiment", " ", "RSC, X-Custom-User"]) {
    assert.equal(allowed(html(null, { Vary: vary })), false, vary);
  }
  assert.equal(allowed(html(null, { Vary: "Accept" })), true);
});

test("Set-Cookie, JSON and error responses cannot enter public HTML cache", () => {
  const { isCacheableHtmlResponse: allowed } = cacheOps({});
  assert.equal(allowed(html(null, { "Set-Cookie": "fake=test; HttpOnly" })), false);
  assert.equal(allowed(html(null, { "X-Robots-Tag": "noindex, nofollow" })), false);
  assert.equal(allowed(html(null, {}, 201)), false);
  assert.equal(allowed(html(null, {}, 404)), false);
  assert.equal(allowed(new Response("{}", { headers: { "content-type": "application/json" } })), false);
});

test("Worker helpers maintain HIT/MISS while private and authenticated requests bypass", async () => {
  const entries = new Map();
  const storage = {
    async match(req) { return entries.get(req.url)?.clone(); },
    async put(req, response) { entries.set(req.url, response.clone()); },
  };
  const ops = cacheOps(storage);
  // Corresponds directly to Worker.fetch cache match/guard/put sequence;
  // asserted above so drift fails the test.
  async function handle(req, upstream) {
    const candidate = ops.publicHtmlCache(req, new URL(req.url), "fixture-version");
    if (!candidate) return upstream;
    const cached = await matchOptionalPublicCache(candidate.storage, candidate.key, "html");
    if (cached) return ops.responseWithHeaders(cached, ops.publicHtmlCacheHeaders("HIT"));
    if (!ops.isCacheableHtmlResponse(upstream)) return upstream;
    const miss = ops.responseWithHeaders(upstream, ops.publicHtmlCacheHeaders("MISS"));
    await putOptionalPublicCache(candidate.storage, candidate.key, miss.clone(), "html");
    return miss;
  }

  const denied = await handle(new Request("https://psipedia.sk/sukromne"), html("private, no-store"));
  assert.equal(denied.headers.get("Cache-Control"), "private, no-store");
  assert.equal(denied.headers.get("X-Psipedia-Cache"), null);
  assert.equal(entries.size, 0);

  const req = new Request("https://psipedia.sk/plemena/labradorsky-retriever", { headers: { Accept: "text/html" } });
  const miss = await handle(req, html());
  assert.equal(miss.headers.get("X-Psipedia-Cache"), "MISS");
  assert.match(miss.headers.get("Cache-Control"), /s-maxage=45/);
  assert.equal(entries.size, 1);
  const hit = await handle(req, html());
  assert.equal(hit.headers.get("X-Psipedia-Cache"), "HIT");
  assert.equal(await hit.text(), "<html>safe fixture</html>");

  for (const path of [
    "/admin", "/admin/articles", "/api/admin", "/api/health", "/media/file",
    "/_next/static/file", "/recenzia", "/recenzia/test", "/plemena?term=a",
  ]) {
    const result = await handle(new Request("https://psipedia.sk" + path), html("private, no-store"));
    assert.equal(result.headers.get("X-Psipedia-Cache"), null, path);
  }
  // A normal anonymous navigation can see a publication change immediately.
  for (const path of ["/", "/clanky", "/novinky", "/novinky/overeny-clanok"]) {
    const articlePage = new Request("https://psipedia.sk" + path, { headers: { Accept: "text/html" } });
    const first = await handle(articlePage, new Response("<html>Pred zmenou</html>", {
      headers: { "Content-Type": "text/html", "Cache-Control": "private, no-store" },
    }));
    assert.equal(await first.text(), "<html>Pred zmenou</html>");
    const changed = await handle(articlePage, new Response("<html>Po zmene</html>", {
      headers: { "Content-Type": "text/html", "Cache-Control": "private, no-store" },
    }));
    assert.equal(changed.headers.get("X-Psipedia-Cache"), null, path);
    assert.equal(await changed.text(), "<html>Po zmene</html>", path);
  }
  for (const name of ["Cookie", "Authorization", "CF-Access-JWT-Assertion"]) {
    const result = await handle(new Request(req.url, { headers: { [name]: "fake-test-only" } }), html("private, no-store"));
    assert.equal(result.headers.get("X-Psipedia-Cache"), null, name);
  }
  const withCookie = await handle(new Request("https://psipedia.sk/with-cookie"), html("public", { "Set-Cookie": "fake=test" }));
  assert.equal(withCookie.headers.get("X-Psipedia-Cache"), null);
  assert.equal(entries.size, 1);
});


test("anonymous document cache bypasses forced reloads, conditional fetches, actions, RSC and prefetch", () => {
  const ops = cacheOps({ async match() {}, async put() {} });
  const url = "https://psipedia.sk/plemena/labradorsky-retriever";
  const isEligible = (headers, target = url) =>
    Boolean(ops.publicHtmlCache(new Request(target, { headers }), new URL(target), "test-version"));

  for (const headers of [
    { rsc: "1" },
    { "next-router-state-tree": "[]" },
    { "next-router-prefetch": "1" },
    { "next-url": "/" },
    { purpose: "prefetch" },
    { "sec-purpose": "prefetch" },
    { "next-action": "test" },
    { "next-router-segment-prefetch": "1" },
    { "x-nextjs-data": "1" },
    { "x-middleware-subrequest": "test" },
    { "x-middleware-prefetch": "1" },
    { "if-none-match": '"v1"' },
    { "if-modified-since": "Wed, 21 Oct 2015 07:28:00 GMT" },
    { range: "bytes=0-100" },
    { "if-range": '"v1"' },
    { "cache-control": "no-cache" },
    { "cache-control": "no-store" },
    { "cache-control": "max-age=0" },
    { "cache-control": "public, max-age = 0" },
    { pragma: "no-cache" },
    { "sec-fetch-dest": "empty", accept: "text/html" },
    { "sec-fetch-dest": "iframe", accept: "text/html" },
    { "sec-fetch-mode": "cors", accept: "text/html" },
  ]) assert.equal(isEligible(headers), false, JSON.stringify(headers));

  assert.equal(isEligible({ accept: "text/html", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), true);
  assert.equal(isEligible({ accept: "text/html", "sec-fetch-dest": "document", "cache-control": "max-age=60" }), true);
  assert.equal(isEligible({ accept: "text/html", "sec-fetch-dest": "document" }, "https://psipedia.sk/plemena?a=b"), false);
  assert.equal(isEligible({ accept: "text/x-component" }), false);
  assert.equal(isEligible({ accept: "text/html", cookie: "partner_session=not-real" }), false);
  assert.equal(isEligible({ accept: "text/html", authorization: "Bearer testing" }), false);
});

test("Cloudflare Cache API advertises only its supported short freshness window", () => {
  const ops = cacheOps({});
  const hit = ops.publicHtmlCacheHeaders("HIT");
  const miss = ops.publicHtmlCacheHeaders("MISS");
  assert.equal(hit["X-Psipedia-Cache"], "HIT");
  assert.equal(miss["X-Psipedia-Cache"], "MISS");
  assert.match(hit["Cache-Control"], /max-age=0, s-maxage=45/);
  assert.equal(hit["CDN-Cache-Control"], "public, max-age=45");
  assert.equal(hit["Cloudflare-CDN-Cache-Control"], "public, max-age=45");
  assert.doesNotMatch(hit["Cache-Control"], /stale-while-revalidate|stale-if-error/);
});
