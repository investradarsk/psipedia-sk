import { env } from "cloudflare:workers";
import { isLikelyCrawlerRequest } from "@/lib/profile-view-security";
import { isInternalTrafficRequest } from "@/lib/internal-traffic";
import { acceptsSiteAnalyticsAction, isSiteAnalyticsAction } from "@/lib/site-analytics-action";
import { recordSiteAction } from "@/lib/site-analytics-action-report";
import { hasSiteAnalyticsOrigin } from "@/lib/site-analytics-request";

export const dynamic = "force-dynamic";

type Bindings = { DB?: D1Database; SITE_ANALYTICS_ENABLED?: string; SITE_ANALYTICS_ACTIONS_ENABLED?: string };
const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BYTES = 320;

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const bindings = env as unknown as Bindings;
  if (bindings.SITE_ANALYTICS_ENABLED !== "true" || bindings.SITE_ANALYTICS_ACTIONS_ENABLED !== "true"
    || isInternalTrafficRequest(request) || isLikelyCrawlerRequest(request)) {
    return new Response(null, { status: 204, headers: NO_STORE });
  }
  if (!hasSiteAnalyticsOrigin(request)) return fail("Cudzia požiadavka bola zablokovaná.", 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return fail("Neplatný formát požiadavky.", 415);
  }
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES) {
    return fail("Príliš veľká požiadavka.", 413);
  }
  let path: unknown;
  let action: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BYTES) {
      return fail("Príliš veľká požiadavka.", 413);
    }
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 2
      || !Object.hasOwn(body, "path") || !Object.hasOwn(body, "action")) {
      return fail("Očakáva sa cesta stránky a typ kliknutia.", 400);
    }
    ({ path, action } = body as { path: unknown; action: unknown });
  } catch {
    return fail("Neplatné údaje.", 400);
  }
  if (!isSiteAnalyticsAction(action) || !acceptsSiteAnalyticsAction(path, action)) {
    return fail("Neplatná cesta alebo typ kliknutia.", 400);
  }
  if (!bindings.DB || typeof bindings.DB.prepare !== "function"
    || !await recordSiteAction({ path, action, database: bindings.DB })) {
    return fail("Štatistiky nie sú momentálne dostupné.", 503);
  }
  return new Response(null, { status: 204, headers: NO_STORE });
}
