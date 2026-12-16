import { env } from "cloudflare:workers";
import { isLikelyCrawlerRequest } from "@/lib/profile-view-security";
import { isInternalTrafficRequest } from "@/lib/internal-traffic";
import { recordSitePageView } from "@/lib/site-analytics";
import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";
import { isSiteEntryChannel, type SiteEntryChannel } from "@/lib/site-analytics-channel";
import { recordSiteEntryChannel } from "@/lib/site-analytics-attribution";

export const dynamic = "force-dynamic";

type Bindings = { DB?: D1Database; SITE_ANALYTICS_ENABLED?: string; SITE_ANALYTICS_ATTRIBUTION_ENABLED?: string };
const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BYTES = 256;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: NO_STORE });
}

/**
 * Aggregate-only public counter: accepts a public path and optionally a fixed entry channel.
 * The internal-traffic cookie is inspected only as an exclusion switch.
 * No IP address, visitor token, cookie value, raw referrer, or device is
 * written to analytics storage; no individual visitor records exist.
 */
export async function POST(request: Request) {
  const bindings = env as unknown as Bindings;
  if (bindings.SITE_ANALYTICS_ENABLED !== "true") {
    return new Response(null, { status: 204, headers: NO_STORE });
  }
  if (isInternalTrafficRequest(request) || isLikelyCrawlerRequest(request)) {
    return new Response(null, { status: 204, headers: NO_STORE });
  }

  const origin = new URL(request.url).origin;
  if (
    request.headers.get("origin") !== origin
    || (request.headers.get("sec-fetch-site")
      && request.headers.get("sec-fetch-site") !== "same-origin")
  ) {
    return fail("Cudzia požiadavka bola zablokovaná.", 403);
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return fail("Neplatný formát požiadavky.", 415);
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES) {
    return fail("Príliš veľká požiadavka.", 413);
  }

  let path: unknown;
  let entryChannel: SiteEntryChannel | undefined;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BYTES) {
      return fail("Príliš veľká požiadavka.", 413);
    }
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)
      || !Object.hasOwn(body, "path")
      || Object.keys(body).some((key) => key !== "path" && key !== "entryChannel")) {
      return fail("Očakáva sa cesta stránky a voliteľný kanál.", 400);
    }
    const payload = body as { path: unknown; entryChannel?: unknown };
    path = payload.path;
    if (Object.hasOwn(body, "entryChannel")) {
      if (!isSiteEntryChannel(payload.entryChannel)) return fail("Neplatný kanál.", 400);
      entryChannel = payload.entryChannel;
    }
  } catch {
    return fail("Neplatné údaje.", 400);
  }
  if (!isSafeSiteAnalyticsPath(path)) {
    return fail("Neplatná cesta stránky.", 400);
  }
  if (!bindings.DB || typeof bindings.DB.batch !== "function") {
    return fail("Štatistiky nie sú momentálne dostupné.", 503);
  }

  const now = new Date();
  const result = await recordSitePageView({ path, database: bindings.DB, now });
  if (!result.recorded) return fail("Štatistiky nie sú momentálne dostupné.", 503);
  if (entryChannel && bindings.SITE_ANALYTICS_ATTRIBUTION_ENABLED === "true") {
    await recordSiteEntryChannel({ path, channel: entryChannel, database: bindings.DB, now });
  }
  return new Response(null, { status: 204, headers: NO_STORE });
}
