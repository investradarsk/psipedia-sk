import { env } from "cloudflare:workers";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { runNotionArticleSyncSweep } from "@/lib/notion-article-sync";

export const dynamic = "force-dynamic";

type RuntimeBindings = {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  NOTION_ARTICLE_SYNC_ENABLED?: string;
  NOTION_API_TOKEN?: string;
  NOTION_ARTICLES_DATA_SOURCE_ID?: string;
  NOTION_ARTICLE_EDITORIAL_MODE?: string;
};

export async function POST(request: Request) {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();

  const bindings = env as unknown as RuntimeBindings;
  if (!bindings.DB) {
    return Response.json({ error: "Databáza Psipedia nie je pripojená." }, { status: 503 });
  }

  try {
    let baselinePageId: string | undefined;
    if (request.headers.get("content-type")?.includes("application/json")) {
      const body: unknown = await request.json().catch(() => undefined);
      if (body === undefined) return Response.json({error:"Neplatná požiadavka synchronizácie."}, {status:400});
      if (body && typeof body === "object" && "baselineNotionPageId" in body) {
        const mutation = await requireAdminMutation(request, {strictProvenance:true});
        if (!mutation.user) return mutation.response ?? unauthorizedAdminResponse();
        if (typeof body.baselineNotionPageId !== "string" ||
            !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.baselineNotionPageId)) {
          return Response.json({error:"Na overenie je potrebné presné ID stránky v Notione."}, {status:400});
        }
        baselinePageId = body.baselineNotionPageId;
      }
    }
    const summary = await runNotionArticleSyncSweep({
      database: bindings.DB,
      bindings,
      ...(baselinePageId ? {targetPageId:baselinePageId, bootstrapEditorialBaseline:true} : {}),
    });
    return Response.json({ summary });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Notion synchronizácia zlyhala." },
      { status: 500 },
    );
  }
}
