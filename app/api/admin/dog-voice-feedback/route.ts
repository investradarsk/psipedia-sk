import { env } from "cloudflare:workers";
import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  const db = (env as unknown as { DB?: D1Database }).DB;
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (!db) return Response.json({ error: "Databáza nie je dostupná." }, { status: 503, headers });
  const url = new URL(request.url);
  const cursor = url.searchParams.get("before");
  if (cursor && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\|[a-f0-9-]{36}$/.test(cursor))
    return Response.json({ error: "Neplatná stránka." }, { status: 400, headers });
  try {
    const [at, id] = cursor?.split("|") ?? ["9999", ""];
    const rows = await db
      .prepare(
        "SELECT id, created_at, payload_json FROM dog_voice_feedback WHERE created_at < ? OR (created_at = ? AND id < ?) ORDER BY created_at DESC, id DESC LIMIT 501",
      )
      .bind(at, at, id)
      .all<{ id: string; created_at: string; payload_json: string }>();
    const subset = rows.results.slice(0, 500);
    const last = subset.at(-1);
    return Response.json(
      {
        records: subset.map((r) => ({
          createdAt: r.created_at,
          record: JSON.parse(r.payload_json),
        })),
        next: rows.results.length > 500 && last ? last.created_at + "|" + last.id : null,
        review: "Unverified self-reports; not training ground truth.",
      },
      { headers },
    );
  } catch {
    return Response.json({ error: "Záznamy sa nepodarilo načítať." }, { status: 503, headers });
  }
}
