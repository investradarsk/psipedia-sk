import { getManagedArticleById } from "@/lib/article-store";
import { articleHref } from "@/lib/portal";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { linkedFacebookArticlePost, saveFacebookArticleSchedule, prepareFacebookArticleDraft, scheduleDraftArticleAndFacebook } from "@/lib/facebook-article-scheduler";

import { saveFacebookImagePost, updateScheduledFacebookArticleContent, FacebookImageConflict } from "@/lib/facebook-image-store";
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
    const input: unknown = await request.json();
    const draftInput = input && typeof input === "object" && !Array.isArray(input)
      ? input as Record<string, unknown> : null;
    if (draftInput?.editScheduledContent === true) {
      const existing = await linkedFacebookArticlePost(id);
      const { postId, expectedVersion, title, caption, imageKey } = draftInput;
      if (!existing || postId !== existing.id || existing.status !== "scheduled" ||
          typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) ||
          typeof title !== "string" || typeof caption !== "string" || typeof imageKey !== "string" ||
          !/^facebook-images\/\d{4}\/[a-f0-9-]+\.(?:jpg|png|webp)$/.test(imageKey)) {
        return Response.json({ error: "Skontroluj naplánovaný Facebook príspevok a jeho fotografiu." }, { status: 400 });
      }
      const article = await getManagedArticleById(id);
      if (!article) return Response.json({ error: "Prepojený článok sa nenašiel." }, { status: 404 });
      const link = `https://psipedia.sk${articleHref(article)}`;
      const savedCaption = existing.articleIncludeLink !== false && !caption.includes(link)
        ? `${caption}\n\nCelý článok: ${link}`.trim() : caption;
      const post = await updateScheduledFacebookArticleContent(existing.id, id, {title, caption:savedCaption, imageKey, expectedVersion},auth.user.email);
      return Response.json({ post }, { headers: { "cache-control": "no-store" } });
    }
    if (draftInput?.editUnscheduledDraft === true) {
      const existing = await linkedFacebookArticlePost(id);
      if (!existing || existing.status !== "draft" || existing.scheduledAt || existing.approvalStatus !== "UNREVIEWED" ||
          existing.version !== draftInput.expectedVersion) {
        return Response.json({ error: "Facebook koncept sa medzičasom zmenil. Otvor ho znova." }, { status: 409 });
      }
      const { imageKey, title, caption, expectedVersion } = draftInput;
      if (typeof title !== "string" || typeof caption !== "string" || typeof imageKey !== "string" ||
          (imageKey && !/^facebook-images\/\d{4}\/[a-f0-9-]+\.(?:jpg|png|webp)$/.test(imageKey))) {
        return Response.json({ error: "Neplatné údaje Facebook konceptu." }, { status: 400 });
      }
      const post = await saveFacebookImagePost(existing.id, {
        title, caption, imageKey, imageUrl: imageKey ? `/media/${imageKey}` : "",
        date: "", time: "", status: "draft", expectedVersion,
      }, auth.user.email, undefined, id, {
        imageMode: imageKey === existing.imageKey ? (existing.articleImageMode ?? "photo") : "graphic",
        includeLink: existing.articleIncludeLink !== false,
      });
      return Response.json({ post }, { headers: { "cache-control": "no-store" } });
    }
    const post = await saveFacebookArticleSchedule(id, input, auth.user.email);
    return Response.json({ post }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Naplánovanie zlyhalo.";
    const conflict = error instanceof FacebookImageConflict || /medzičasom|nie je možné prepísať/i.test(message);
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

/** Explicit approval for the website slot and an existing Facebook publisher slot. */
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
  if (body.confirmWebsiteAndFacebook !== true || typeof body.expectedUpdatedAt !== "string" ||
      typeof body.date !== "string" || typeof body.time !== "string" ||
      ![undefined, "", "earlier", "later"].includes(body.repeatedHour as string | undefined) ||
      Object.keys(body).some(key => !["confirmWebsiteAndFacebook", "expectedUpdatedAt", "date", "time", "repeatedHour"].includes(key))) {
    return Response.json({ error: "Potvrď naplánovanie článku a skontroluj termín." }, { status: 400, headers });
  }
  try {
    const { facebookAt, websiteAt } = facebookArticleScheduleTimes(body.date, body.time, body.repeatedHour as string | undefined);
    const result = await scheduleDraftArticleAndFacebook(id, body.expectedUpdatedAt, websiteAt, facebookAt, auth.user.email);
    return Response.json(result, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Článok sa nepodarilo naplánovať.";
    const conflict = /medzičasom|obnov detail|konflikt/i.test(message);
    const unavailable = /no such (table|column).*(article_authorizations|article_publication_required)/i.test(message);
    return Response.json({ error: unavailable ? "Plánovanie zatiaľ nie je pripravené. Nič sa nenaplánovalo." : message },
      { status: unavailable ? 503 : conflict ? 409 : 400, headers });
  }
}
