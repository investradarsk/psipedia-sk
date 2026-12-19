import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { linkedFacebookArticlePost, saveFacebookArticleSchedule, prepareFacebookArticleDraft } from "@/lib/facebook-article-scheduler";

import { scheduleArticleDraftBeforeFacebook } from "@/lib/article-store";
import { facebookArticleScheduleTimes } from "@/lib/facebook-article-web-schedule";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
async function articleId(params: Params["params"]) {
  const raw = (await params).id;
  const id = Number(raw);
  return /^\d+$/.test(raw) && Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(_request: Request, { params }: Params) {
  if (!await getAdminApiUser()) return unauthorizedAdminResponse();
  const id = await articleId(params);
  if (!id) return Response.json({ error: "Neplatné ID článku." }, { status: 400 });
  try {
    const post = await linkedFacebookArticlePost(id);
    return Response.json({ post }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Plánovanie Facebook článkov nie je dostupné. Skontroluj migráciu 0144." }, { status: 503 });
  }
}

export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await articleId(params);
  if (!id) return Response.json({ error: "Neplatné ID článku." }, { status: 400 });
  try {
    const post = await saveFacebookArticleSchedule(id, await request.json(), auth.user.email);
    return Response.json({ post }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Naplánovanie zlyhalo.";
    const conflict = /medzičasom|nie je možné prepísať/i.test(message);
    const unavailable = /no such (table|column)|0144/i.test(message);
    return Response.json({ error: unavailable ? "Chýba D1 migrácia 0144 pre Facebook články." : message }, {
      status: unavailable ? 503 : conflict ? 409 : 400,
    });
  }
}

/** Create an unscheduled Facebook Images draft for this saved article. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await articleId(params);
  if (!id) return Response.json({ error: "Neplatné ID článku." }, { status: 400 });
  try {
    const post = await prepareFacebookArticleDraft(id, auth.user.email);
    return Response.json({ post }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Príprava konceptu zlyhala." },
      { status: 400, headers: { "cache-control": "no-store" } });
  }
}

/** Explicit manual-Facebook workflow: only the website date is written. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const id = await articleId(params);
  const headers = { "cache-control": "no-store" };
  if (!id) return Response.json({ error: "Neplatné ID článku." }, { status: 400, headers });
  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Neplatné plánovanie článku." }, { status: 400, headers });
  }
  const body = input as Record<string, unknown>;
  if (body.confirmWebsiteOnly !== true || typeof body.expectedUpdatedAt !== "string" ||
      typeof body.date !== "string" || typeof body.time !== "string" ||
      ![undefined, "", "earlier", "later"].includes(body.repeatedHour as string | undefined) ||
      Object.keys(body).some(key => !["confirmWebsiteOnly", "expectedUpdatedAt", "date", "time", "repeatedHour"].includes(key))) {
    return Response.json({ error: "Potvrď naplánovanie článku a skontroluj termín." }, { status: 400, headers });
  }
  try {
    const { facebookAt, websiteAt } = facebookArticleScheduleTimes(body.date, body.time, body.repeatedHour as string | undefined);
    const article = await scheduleArticleDraftBeforeFacebook(id, websiteAt, body.expectedUpdatedAt, auth.user.email);
    if (!article) return Response.json({ error: "Článok sa nenašiel." }, { status: 404, headers });
    return Response.json({ article, facebookAt, submittedToFacebook: false }, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Článok sa nepodarilo naplánovať.";
    const conflict = /medzičasom|obnov detail|konflikt/i.test(message);
    const unavailable = /no such (table|column).*article_authorizations/i.test(message);
    return Response.json({ error: unavailable ? "Stav autorizácie sa nepodarilo overiť. Nič sa nenaplánovalo." : message },
      { status: unavailable ? 503 : conflict ? 409 : 400, headers });
  }
}
