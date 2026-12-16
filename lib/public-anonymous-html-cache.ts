// Only these strictly public, cookie-free SSR surfaces may use a shared HTML
// response. Never generalize this list to /admin, /partner, review-author
// routes, personal dashboards, arbitrary nested routes or APIs.
const PUBLIC_DIRECTORY_CATEGORIES = new Set([
  "veterinari", "treneri", "kynologicke-kluby", "chovatelske-kluby",
  "chovatelske-stanice", "salony-a-sluzby", "hotely-a-opatrovanie",
  "vencenie", "fyzioterapia", "dalsie-sluzby",
]);

// Public article sections: the section listing and single-slug article
// details render the same anonymous variant for every cookie-free visitor
// (no cookies()/headers() reads in these routes). Form-like subroutes that
// happen to match the slug shape stay excluded below.
const PUBLIC_ARTICLE_SECTIONS = new Set([
  "clanky", "novinky", "steniatka", "starostlivost", "aktivity", "recenzie",
]);
const PUBLIC_ARTICLE_EXCLUDED_PATHS = new Set([
  "/novinky/poslat-tip",
  "/clanky/plemena",
]);

export function isExplicitAnonymousHtmlRoute(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  // /pomoc-psom renders one public landing snapshot (adoptions, reports,
  // organizations and generic help). It reads no personal data and is costly
  // to regenerate; only the exact root qualifies, never submissions or details.
  if (path === "/" || path === "/clanky" || path === "/podujatia" || path === "/pomoc-psom") return true;
  if (/^\/plemena(?:\/[a-z0-9-]+)?$/.test(path)) return true;
  if (path === "/adresar") return true;
  const match = /^\/adresar\/([a-z0-9-]+)$/.exec(path);
  if (match !== null && PUBLIC_DIRECTORY_CATEGORIES.has(match[1])) return true;
  if (PUBLIC_ARTICLE_EXCLUDED_PATHS.has(path)) return false;
  const article = /^\/(clanky|novinky|steniatka|starostlivost|aktivity|recenzie)(?:\/[a-z0-9-]+)?$/.exec(path);
  return article !== null && PUBLIC_ARTICLE_SECTIONS.has(article[1]);
}

// All HTML cache keys are URL-only. RSC/Next navigation request headers are
// excluded at ingress; these response Vary names therefore always resolve to
// the same anonymous *document* representation. Unknown Vary names must fail
// closed (e.g. Accept-Language, User-Agent, Origin, user identity).
const PUBLIC_HTML_DOCUMENT_VARY = new Set([
  "accept-encoding",
  // Ingress only admits document navigations whose Accept includes text/html
  // (or */*); RSC payload requests (Accept: text/x-component) never enter.
  "accept",
  "rsc", "next-router-state-tree", "next-router-prefetch", "next-url",
  "next-router-segment-prefetch",
  // Vinext stamps these on every SSR document response. The matching request
  // headers are rejected at ingress, so a cached entry can only ever be the
  // plain document variant.
  "x-vinext-interception-context", "x-vinext-mounted-slots",
  "x-vinext-rsc-render-mode",
]);

export function isSafePublicHtmlVary(value: string | null): boolean {
  if (value === null) return true;
  return value.split(",").every((item) => PUBLIC_HTML_DOCUMENT_VARY.has(item.trim().toLowerCase()));
}

function forbiddenVariants(response: Response): boolean {
  return response.headers.has("set-cookie") || !isSafePublicHtmlVary(response.headers.get("vary"));
}

/**
 * Next's dynamic SSR emits no-store globally because the root layout CAN read
 * partner cookies. For a request with no cookies or credentials the listed pages
 * render their anonymous public variant. This narrow exception MUST only run
 * after the Worker has excluded those credentials on the incoming request.
 * Private responses from any other route retain the original no-store policy.
 */
export function isExplicitAnonymousSsrHtml(response: Response, pathname: string): boolean {
  if (!isExplicitAnonymousHtmlRoute(pathname)) return false;
  if (response.status !== 200 || !(response.headers.get("content-type") ?? "").toLowerCase().includes("text/html")) return false;
  if (forbiddenVariants(response)) return false;
  if (response.headers.has("x-robots-tag") && /noindex/i.test(response.headers.get("x-robots-tag") ?? "")) return false;
  const control = response.headers.get("cache-control");
  if (!control) return false;
  // Permit only Next SSR's well-known conservative directives; any unfamiliar
  // policy is a hard bypass, not an invitation to overwrite explicit privacy.
  const parts = control.toLowerCase().split(",").map((item) => item.trim()).filter(Boolean);
  if (!parts.includes("no-store") || parts.some((part) =>
    !["private", "no-store", "no-cache", "must-revalidate", "max-age=0"].includes(part)
  )) return false;
  for (const name of ["cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control"]) {
    if (response.headers.has(name)) return false;
  }
  return !response.headers.has("pragma");
}
