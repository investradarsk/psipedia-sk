import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { getManagedArticleById, listManagedArticleSummaries } from "@/lib/article-store";
import { effectiveArticleStatus } from "@/lib/article-effective-status";
import { articleHref, isArticlePortalSection } from "@/lib/portal";
import { copyArticlePhoto } from "@/lib/facebook-article-scheduler";
import { facebookArticlePublishedRange } from "@/lib/facebook-article-picker-date";
import { copyFacebookProfileImage } from "@/lib/facebook-profile-image";
import { isFacebookShareMarkerMigrationMissing, readFacebookShareMarkers } from "@/lib/facebook-content-share-marker";

export const dynamic = "force-dynamic";
const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request) {
  if (!await getAdminApiUser()) return unauthorizedAdminResponse();
  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Number.parseInt(params.get("page") || "1", 10) || 1);
  const query = (params.get("query") || "").trim().slice(0, 120);
  const section = params.get("section") ?? "";
  const portalSection = isArticlePortalSection(section) ? section : undefined;
  const shared = params.get("shared");
  const facebookShareFilter = shared === "marked" || shared === "unmarked" ? shared : undefined;
  const drafts = params.get("status") === "draft";
  const status = drafts ? "draft" as const : "published" as const;
  let range: ReturnType<typeof facebookArticlePublishedRange>;
  try {
    range = facebookArticlePublishedRange(drafts ? "" : params.get("from") ?? "", drafts ? "" : params.get("to") ?? "");
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Neplatný rozsah dátumov." },
      { status: 400, headers: NO_STORE });
  }
  try {
    // Apply filters before pagination, preserving the existing effective article status.
    const options = { status, query, page, pageSize: 12, portalSection, ...range };
    let filterAvailable = true;
    const result = await listManagedArticleSummaries({ ...options, facebookShareFilter }).catch(error => {
      if (!facebookShareFilter || !isFacebookShareMarkerMigrationMissing(error)) throw error;
      // Do not infer unchecked markers from an unavailable ledger.
      filterAvailable = false;
      return listManagedArticleSummaries(options);
    });
    const markers = filterAvailable
      ? await readFacebookShareMarkers("article", result.articles.map(article => article.id))
      : { available: false, marked: new Set<number>() };
    return Response.json({
      articles: result.articles.map(article => ({
        sharedToFacebook: markers.marked.has(article.id),
        id: article.id,
        title: article.title,
        category: article.category,
        detail: article.category,
        // The authenticated picker can preview saved draft media without exposing a public article link.
        imageUrl: article.image || "",
        url: drafts ? "" : "https://psipedia.sk" + articleHref(article),
        ...(drafts ? { draftVersion: article.updatedAt, editHref: `/admin/clanky/${article.id}?facebookDraft=1#article-publish` } : {}),
      })),
      page: result.pagination.page,
      totalPages: result.pagination.totalPages,
      total: result.pagination.total,
      markingAvailable: markers.available,
    }, { headers: NO_STORE });
  } catch {
    return Response.json({ error: "Publikované články sa nepodarilo načítať." },
      { status: 503, headers: NO_STORE });
  }
}

/** An explicit selection prepares media, but NEVER creates or approves a post. */
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const body: unknown = await request.json().catch(() => null);
  const id = body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>).articleId : null;
  if (!Number.isSafeInteger(id) || Number(id) <= 0) {
    return Response.json({ error: "Vyber platný článok." }, { status: 400, headers: NO_STORE });
  }
  try {
    const article = await getManagedArticleById(Number(id));
    if (!article || effectiveArticleStatus(article.status, article.publishedAt) !== "published" ||
        (article.publishedAt && Date.parse(article.publishedAt) > Date.now())) {
      return Response.json({ error: "Tento článok ešte nie je publikovaný." },
        { status: 409, headers: NO_STORE });
    }
    let image = { imageKey: "", imageUrl: "" };
    let imageWarning = "";
    try {
      image = article.imageKey
        ? await copyArticlePhoto(article, null)
        : await copyFacebookProfileImage(article.image || "");
    } catch {
      // Older published articles may have a usable URL but no R2 image key.
      try { if (article.image) image = await copyFacebookProfileImage(article.image); }
      catch { /* Keep the article link even without a usable photograph. */ }
      if (!image.imageKey)
        imageWarning = "Titulný obrázok článku sa nepodarilo prevziať. Môžeš ho nahrať ručne.";
    }
    return Response.json({
      article: {
        id: article.id,
        title: article.title,
        excerpt: article.excerpt.slice(0, 1600),
        category: article.category,
        url: "https://psipedia.sk" + articleHref(article),
      },
      image,
      imageWarning,
    }, { headers: NO_STORE });
  } catch {
    return Response.json({ error: "Údaje článku sa nepodarilo načítať." },
      { status: 503, headers: NO_STORE });
  }
}
