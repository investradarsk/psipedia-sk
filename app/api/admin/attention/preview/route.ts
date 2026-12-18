import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { adminAttentionSourceLabels } from "@/lib/admin-attention-queue";
import { loadAdminAttentionPage, loadLatestUnreadArticleAuthorization } from "@/lib/admin-attention-queue-store";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();
  const view = new URL(request.url).searchParams.get("view") ?? "unread";
  if (view !== "unread" && view !== "history") {
    return Response.json({ error: "Neplatné zobrazenie upozornení." }, { status: 400, headers });
  }

  try {
    const [{ items, availability }, latestAuthorization] = await Promise.all([
      loadAdminAttentionPage({ filters: { view }, pageSize: 6 }),
      view === "unread" ? loadLatestUnreadArticleAuthorization().catch(() => null) : null,
    ]);
    const previewItems = latestAuthorization
      ? [latestAuthorization, ...items.filter(item => item.key !== latestAuthorization.key)].slice(0, 6)
      : items;
    return Response.json({
      availability,
      items: previewItems.map(item => ({
        key: item.key,
        title: item.title,
        source: adminAttentionSourceLabels[item.sourceType],
        date: item.relevantAt,
        href: item.targetHref.startsWith("/admin/")
          ? item.targetHref : "/admin/operations",
      })),
    }, { headers });
  } catch {
    return Response.json({ error: "Upozornenia sa nepodarilo načítať." }, { status: 503, headers });
  }
}
