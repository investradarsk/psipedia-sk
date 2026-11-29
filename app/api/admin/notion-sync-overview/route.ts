import { readNotionQueueDiagnostics } from "@/lib/notion-queue-diagnostics";
import { readUnifiedDiagnostics } from "@/lib/notion-unified-diagnostics";
import { env } from "cloudflare:workers";
import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { readNotionSyncOverview } from "@/lib/notion-sync-overview";
import { readNotionRunReceipts } from "@/lib/notion-sync-run-receipts";
import { notionSyncConfigurationPreflight } from "@/lib/notion-sync-preflight";

export const dynamic = "force-dynamic";

export async function GET(request?:Request) {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();

  const db = (env as unknown as { DB?: D1Database }).DB;
  if (!db) {
    return Response.json(
      { error: "Databáza nie je pripojená." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const params=request?new URL(request.url).searchParams:null;
  if(params?.has("v3Preview")){
    const agenda=params.get("v3Preview");
    if(!["directory","breeds","events","organizations","adoptions","lost-found","help-cases","eshops"].includes(agenda??""))
      return Response.json({error:"V3_PREVIEW_AGENDA_INVALID"},{status:400,headers:{"Cache-Control":"no-store"}});
    const id=Number(params.get("id")??0),offset=Number(params.get("offset")??0);
    if(!Number.isSafeInteger(id)||id<0||!Number.isSafeInteger(offset)||offset<0)
      return Response.json({error:"V3_PREVIEW_CURSOR_INVALID"},{status:400,headers:{"Cache-Control":"no-store"}});
    try{
      const {previewV3ProfileBatch}=await import("@/lib/notion-unified-recovery");
      type Input=Parameters<typeof previewV3ProfileBatch>[0];
      const result=await previewV3ProfileBatch({database:db,bindings:env as unknown as Input["bindings"],
        agenda:agenda as Input["agenda"],id,offset,catalog:params.get("catalog")??undefined});
      return Response.json(result,{headers:{"Cache-Control":"no-store"}});
    }catch{
      return Response.json({error:"V3_PREVIEW_UNAVAILABLE_OR_CURSOR_CHANGED"},{status:409,headers:{"Cache-Control":"no-store"}});
    }
  }
  try {
    const rows = await readNotionSyncOverview(db);
    return Response.json({
      readOnly: true,
      basis: "EXISTING_D1_MAPPING_HISTORY",
      liveNotionStatus: "UNKNOWN",
      runBasis: "EXISTING_ADMIN_AUTOMATION_EVENTS",
      checkedAt: new Date().toISOString(),
      rows,
      unified: await readUnifiedDiagnostics(db,(env as unknown as {NOTION_UNIFIED_FIELD_SYNC_ENABLED?:string}).NOTION_UNIFIED_FIELD_SYNC_ENABLED==="true"),
      queues: await readNotionQueueDiagnostics(db),
      runs: await readNotionRunReceipts(db),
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
