import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { requireGeminiAdminD1 } from "@/lib/gemini-automation-admin-db";
import { getGeminiCatalogItem } from "@/lib/gemini-automation-catalog";
import { listGeminiCanonicalConcepts } from "@/lib/gemini-canonical-concepts";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control":"no-store" };

export async function GET(request: Request) {
  if (!await getAdminApiUser()) return unauthorizedAdminResponse();
  const key = new URL(request.url).searchParams.get("stable_key") ?? undefined;
  if (key && !getGeminiCatalogItem(key)) return Response.json({error:"Neznáma kategória."},{status:400,headers});
  try {
    const drafts = await listGeminiCanonicalConcepts(requireGeminiAdminD1(),key);
    return Response.json({drafts},{headers});
  } catch (error) {
    console.error("[gemini-canonical-concepts] D1 read failed", error);
    return Response.json({error:"Koncepty z D1 sa nepodarilo načítať. Skús obnovenie."},{status:503,headers});
  }
}
