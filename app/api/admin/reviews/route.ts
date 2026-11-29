import { mirrorStandaloneReviewFlag } from "@/lib/notion-reviewed-profile-export";
import { unlockReviewedBreed, type BreedWorkCopyBindings } from "@/lib/notion-breed-workcopy-sync";
import { unlockReviewedEshop, type NotionEshopSyncBindings } from "@/lib/notion-eshop-sync";
import { env } from "cloudflare:workers";
import { unlockReviewedEventsHelpProfile, mirrorEventsHelpReviewById, type NotionEventsHelpSyncBindings } from "@/lib/notion-events-help-sync";
import { getAdminEntityReview } from "@/lib/admin-entity-review-store";
import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import {
  isAdminReviewEntityType,
  setAdminEntityReviewed,
} from "@/lib/admin-entity-review-store";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const user = await getAdminApiUser();
  if (!user) return unauthorizedAdminResponse();

  if (request.headers.get("origin") !== new URL(request.url).origin
    || !request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Neplatný pôvod požiadavky." }, { status: 403 });
  }

  const body = await request.json() as {
    entityType?: unknown;
    entityId?: unknown;
    reviewed?: unknown;
  };

  if (!isAdminReviewEntityType(body.entityType)) {
    return Response.json({ error: "Nepodporovaný typ záznamu." }, { status: 400 });
  }
  const entityId = Number(body.entityId);
  if (!Number.isSafeInteger(entityId) || entityId <= 0 || typeof body.reviewed !== "boolean") {
    return Response.json({ error: "Neplatný stav kontroly." }, { status: 400 });
  }

  try {
    const bindings=env as unknown as NotionEventsHelpSyncBindings & BreedWorkCopyBindings & NotionEshopSyncBindings & {DB?:D1Database};
    if((body.entityType==="BREED"||body.entityType==="ESHOP")&&bindings.NOTION_PROFILE_AUTHORITY_MODE!=="validated-text")return Response.json({error:"Nový režim kontroly ešte nie je aktivovaný."},{status:409});
    if(body.reviewed===false&&bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"){
      if(!bindings.DB)throw Error("Databáza administrácie nie je pripojená.");
      const current=await getAdminEntityReview(body.entityType,entityId,bindings.DB);
      if(current.reviewed){
        if(body.entityType==="BREED"){
          await unlockReviewedBreed({database:bindings.DB,bindings,entityId});
          return Response.json({review:await getAdminEntityReview("BREED",entityId,bindings.DB)});
        }
        if(body.entityType==="ESHOP"){
          await unlockReviewedEshop({database:bindings.DB,bindings,entityId});
          return Response.json({review:await getAdminEntityReview("ESHOP",entityId,bindings.DB)});
        }
        const agendas={EVENT:"events",ORGANIZATION:"organizations",ADOPTION:"adoptions",LOST_FOUND:"lost-found",HELP_CASE:"help-cases"} as const;
        await unlockReviewedEventsHelpProfile({database:bindings.DB,bindings,
          agenda:agendas[body.entityType],entityId});
        return Response.json({review:await getAdminEntityReview(body.entityType,entityId,bindings.DB)});
      }
      // Already unchecked is a no-op in V3, never the legacy direct DELETE:
      // a concurrent review could otherwise be removed without an export.
      return Response.json({review:await getAdminEntityReview(body.entityType,entityId,bindings.DB)});
    }
    if((body.entityType==="BREED"||body.entityType==="ESHOP")&&body.reviewed===false)
      return Response.json({review:await getAdminEntityReview(body.entityType,entityId,bindings.DB)});
    const review = await setAdminEntityReviewed(body.entityType, entityId, body.reviewed, user.email);
    let notionReviewSync:"confirmed"|"pending"|"unmapped"|"disabled"="disabled";
    if(body.reviewed&&bindings.NOTION_PROFILE_AUTHORITY_MODE==="validated-text"&&bindings.DB){
      const db=bindings.DB;
      try{
        if(body.entityType==="BREED"||body.entityType==="ESHOP"){
          const breed=body.entityType==="BREED";
          const mapping=await db.prepare(breed
            ?"SELECT work_notion_page_id AS page_id FROM breed_notion_workcopy_links WHERE breed_id=? AND status='ACTIVE'"
            :"SELECT notion_page_id AS page_id FROM eshop_notion_sync WHERE eshop_id=?"
          ).bind(entityId).first<{page_id:string}>();
          const sourceId=breed?bindings.NOTION_BREEDS_WORK_DATA_SOURCE_ID:bindings.NOTION_ESHOPS_DATA_SOURCE_ID;
          if(!mapping)notionReviewSync="unmapped";
          else if(!sourceId)notionReviewSync="pending";
          else{
            await mirrorStandaloneReviewFlag({database:db,bindings,agenda:breed?"breeds":"eshops",id:entityId,pageId:mapping.page_id,sourceId});
            notionReviewSync="confirmed";
          }
        }else{
          const agendas={EVENT:"events",ORGANIZATION:"organizations",ADOPTION:"adoptions",LOST_FOUND:"lost-found",HELP_CASE:"help-cases"} as const;
          const result=await mirrorEventsHelpReviewById({database:db,bindings,agenda:agendas[body.entityType],entityId});
          notionReviewSync=result==="pushed"||result==="unchanged"?"confirmed":result==="missing-property"?"pending":result;
        }
      }catch(error){
        notionReviewSync="pending";
        console.warn("PROFILE_REVIEW_FLAG_PENDING",body.entityType,entityId,error instanceof Error?error.message:"UNKNOWN");
      }
    }
    return Response.json({ review, notionReviewSync });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stav kontroly sa nepodarilo uložiť.";
    return Response.json({ error: message }, {
      status: /nenašiel/.test(message) ? 404
        : /spravuje partner|partner.*uzamknut|PARTNER_OWNED|SCOPE_BUSY|REVISION_CHANGED/i.test(message) ? 409 : 500,
      headers: { "cache-control": "no-store" },
    });
  }
}
