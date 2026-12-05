import { env } from "cloudflare:workers";
import { enqueueAdminProfilePush } from "./notion-webhook-inbox.ts";

/** Canonical profile writers register their committed changes here. This is
 * the sole outbound profile-save boundary; the existing inbox worker compares
 * the mapped values and writes only differences. No Notion I/O in a writer. */
export function isNotionProfileWriter(actor?:string) {
  return actor==="notion-v4@psipedia.sk" ||
    /^notion-v4\+[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}@psipedia\.sk$/i.test(actor??"");
}

export async function registerCommittedProfileSave(
  agenda:string,id:number|undefined,database?:D1Database,actor?:string,create=false,
) {
  if(isNotionProfileWriter(actor))return;
  const cfg=env as unknown as {NOTION_PROFILE_V4_ENABLED?:string;DB?:D1Database};
  if(cfg?.NOTION_PROFILE_V4_ENABLED!=="true"||id===undefined||!Number.isSafeInteger(id)||id<1)return;
  try {
    const db=database??cfg.DB;
    if(!db)throw Error("V4_D1_MISSING");
    await enqueueAdminProfilePush(db,{agenda,id,create},false,!create);
  } catch {
    // The local commit is already complete; never report it as rolled back.
    console.error("V4_ADMIN_PROFILE_ENQUEUE_FAILED",{agenda,id,create});
  }
}
