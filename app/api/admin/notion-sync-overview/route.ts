import { readNotionQueueDiagnostics } from "@/lib/notion-queue-diagnostics";
import { env } from "cloudflare:workers";
import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { readNotionSyncOverview } from "@/lib/notion-sync-overview";
import { notionSyncConfigurationPreflight } from "@/lib/notion-sync-preflight";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();

  const bindings = env as unknown as {
    DB?: D1Database;
    NOTION_MIGRATION_PAUSED?: string;
    NOTION_WEBHOOK_SYNC_ENABLED?: string;
    NOTION_WEBHOOK_INBOX_ENABLED?: string;
  };
  const db = bindings.DB;
  if (!db) {
    return Response.json(
      { error: "Databáza nie je pripojená." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const rows = (await readNotionSyncOverview(db)).filter(row=>["articles","service-catalog","facebook-images"].includes(row.area));
    return Response.json({
      readOnly: true,
      basis: "EXISTING_D1_MAPPING_HISTORY",
      liveNotionStatus: "UNKNOWN",
      migrationPause: {
        active: (bindings.NOTION_MIGRATION_PAUSED ?? "false") !== "false",
        signedInboxConfigured: bindings.NOTION_WEBHOOK_SYNC_ENABLED === "true"
          && bindings.NOTION_WEBHOOK_INBOX_ENABLED === "true",
      },
      checkedAt: new Date().toISOString(),
      rows,
      queues: await readNotionQueueDiagnostics(db),
      preflight: notionSyncConfigurationPreflight(
        env as unknown as Record<string, unknown>, rows,
      ),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      { error: "Prehľad synchronizácie nie je dostupný." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
