import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isExplicitAnonymousHtmlRoute, isExplicitAnonymousSsrHtml, isSafePublicHtmlVary } from "../lib/public-anonymous-html-cache.ts";

const worker = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
const wrangler = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));

const ssr = (cacheControl = "private, no-cache, no-store, max-age=0, must-revalidate", extra = {}) =>
  new Response("<html><body>public</body></html>", {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": cacheControl, ...extra },
  });

test("only explicitly public and non-personalized routes are eligible", () => {
  for (const path of ["/", "/clanky", "/podujatia", "/pomoc-psom", "/pomoc-psom/", "/plemena", "/plemena/labradorsky-retriever", "/adresar", "/adresar/veterinari"]) {
    assert.equal(isExplicitAnonymousHtmlRoute(path), true, path);
    assert.equal(isExplicitAnonymousSsrHtml(ssr(), path), true, path);
  }
  for (const path of ["/admin", "/admin/clanky", "/partner", "/partner/prihlasenie", "/api/adresar", "/recenzia", "/recenzia/123", "/adresar/veterinari/profil", "/podujatia/pridat-podujatie", "/pomoc-psom/adopcia", "/pomoc-psom/adopcia/nejaky-pes", "/pomoc-psom/stratene-a-najdene", "/pomoc-psom/zbierky", "/random"]) {
    assert.equal(isExplicitAnonymousHtmlRoute(path), false, path);
    assert.equal(isExplicitAnonymousSsrHtml(ssr(), path), false, path);
  }
});

test("cache promotion rejects Set-Cookie, private variants, suspicious headers and responses", () => {
  for (const bad of [
    ssr(undefined, { "Set-Cookie": "session=secret" }),
    ssr(undefined, { Vary: "Cookie" }),
    ssr(undefined, { Vary: "*" }),
    ssr(undefined, { Vary: "Authorization" }),
    ssr(undefined, { Vary: "Accept-Language" }),
    ssr(undefined, { Vary: "User-Agent" }),
    ssr(undefined, { Vary: "RSC, X-Custom-User" }),
    ssr(undefined, { "CDN-Cache-Control": "no-store" }),
    ssr(undefined, { "Cloudflare-CDN-Cache-Control": "no-store" }),
    ssr(undefined, { "Surrogate-Control": "no-store" }),
    ssr(undefined, { "Pragma": "no-cache" }),
    ssr(undefined, { "X-Robots-Tag": "noindex" }),
    ssr("private, no-store, s-maxage=300"),
    ssr("private, must-revalidate"),
    new Response("not html", { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }),
    new Response("<html>not found</html>", { status: 404, headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } }),
  ]) assert.equal(isExplicitAnonymousSsrHtml(bad, "/plemena"), false);
});

test("HTML cache is still strictly anonymous and local, not new pre-Worker Workers Cache", () => {
  assert.match(worker, /request\.headers\.has\("cookie"\)/);
  assert.match(worker, /request\.headers\.has\("authorization"\)/);
  assert.match(worker, /request\.headers\.has\("cf-access-jwt-assertion"\)/);
  assert.match(worker, /request\.headers\.has\(USER_EMAIL_HEADER\)/);
  assert.match(worker, /request\.headers\.has\(ADMIN_AUTHORIZED_HEADER\)/);
  assert.match(worker, /"rsc", "next-router-state-tree", "next-router-prefetch", "next-url", "purpose"/);
  assert.match(worker, /url\.hostname\.toLowerCase\(\) !== "psipedia.sk" \|\| !isExplicitAnonymousHtmlRoute\(url\.pathname\)/);
  assert.match(worker, /!isCacheableHtmlResponse\(response\) && !isExplicitAnonymousSsrHtml\(response, url\.pathname\)/);
  assert.equal(wrangler.cache?.enabled ?? false, false, "Do not enable Worker-wide pre-execution cache for cookie-personalized pages");
});

test("help landing cache respects all response privacy restrictions and keeps short TTL", () => {
  const path = "/pomoc-psom";
  assert.equal(isExplicitAnonymousHtmlRoute(path), true);
  assert.equal(isExplicitAnonymousHtmlRoute("/pomoc-psom/pridat"), false);
  assert.equal(isExplicitAnonymousSsrHtml(ssr(), path), true);
  assert.equal(isExplicitAnonymousSsrHtml(ssr(undefined, { "Set-Cookie": "private=1" }), path), false);
  assert.equal(isExplicitAnonymousSsrHtml(ssr(undefined, { Vary: "Cookie" }), path), false);
  assert.equal(isExplicitAnonymousSsrHtml(ssr(undefined, { "X-Robots-Tag": "noindex" }), path), false);
  assert.match(worker, /const PUBLIC_HTML_CACHE_TTL_SECONDS = 300;/);
  assert.match(worker, /url\.search \|\| isAdminAuthPath\(url\.pathname\) \|\| isReviewAuthorRoute\(url\.pathname\)/);
});


test("safe Vary whitelist is shared by both explicit anonymous SSR and regular public cache", () => {
  assert.equal(isSafePublicHtmlVary(null), true);
  assert.equal(isSafePublicHtmlVary("Accept-Encoding"), true);
  assert.equal(isSafePublicHtmlVary("RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Url"), true);
  for (const vary of ["*", "Cookie", "Origin", "Accept-Language", "User-Agent", " ", "RSC, X-Custom-User"]) {
    assert.equal(isSafePublicHtmlVary(vary), false, vary);
    assert.equal(isExplicitAnonymousSsrHtml(ssr(undefined, { Vary: vary }), "/"), false, vary);
  }
});

test("production Vinext document Vary header does not disable the cache", () => {
  // Exact header observed on psipedia.sk SSR documents; before this was
  // whitelisted, no anonymous page ever entered the shared HTML cache.
  const productionVary = "RSC, Accept, Next-Router-State-Tree, Next-Router-Prefetch, " +
    "Next-Router-Segment-Prefetch, Next-Url, X-Vinext-Interception-Context, " +
    "X-Vinext-Mounted-Slots, X-Vinext-Rsc-Render-Mode";
  assert.equal(isSafePublicHtmlVary(productionVary), true);
  assert.equal(isExplicitAnonymousSsrHtml(ssr(undefined, { Vary: productionVary }), "/"), true);
  // The matching variant request headers must be rejected at ingress so a
  // non-document variant can never poison the URL-only cache entry.
  assert.match(worker, /"x-vinext-interception-context", "x-vinext-mounted-slots",\s*"x-vinext-rsc-render-mode"/);
});

test("public article sections and details are eligible, form subroutes are not", () => {
  for (const path of [
    "/novinky", "/novinky/espanyol-11-psov-adopcia", "/steniatka",
    "/starostlivost/co-pes-nesmie-jest", "/aktivity/canicross-so-psom",
    "/recenzie/ruffwear-front-range-postroj-recenzia", "/clanky/ako-naucit-psa-privolanie",
  ]) {
    assert.equal(isExplicitAnonymousHtmlRoute(path), true, path);
    assert.equal(isExplicitAnonymousSsrHtml(ssr(), path), true, path);
  }
  for (const path of ["/novinky/poslat-tip", "/clanky/plemena", "/novinky/a/b", "/starostlivost/a/b"]) {
    assert.equal(isExplicitAnonymousHtmlRoute(path), false, path);
  }
});
