import { env } from "cloudflare:workers";
import { findProfileDuplicate, profileIdentityFromInput, type ProfileDuplicateAgenda } from "./profile-duplicate-review.ts";

/** Advisory only. Canonical identity constraints remain authoritative.
 * The existing editor duplicate panel independently reads saved candidates. */
export async function adminProfileDuplicateResponse(agenda:ProfileDuplicateAgenda,payload:unknown):Promise<Response|null>{
 const bindings=env as unknown as {DB?:D1Database;NOTION_PROFILE_AUTHORITY_MODE?:string};
 if(bindings.NOTION_PROFILE_AUTHORITY_MODE!=="validated-text")return null;
 try{
  if(!bindings.DB)throw Error("DUPLICATE_SCAN_UNAVAILABLE");
  const duplicate=await findProfileDuplicate(bindings.DB,agenda,profileIdentityFromInput(agenda,payload));
  if(duplicate)console.warn("ADMIN_POSSIBLE_DUPLICATE",{agenda,candidateId:duplicate.id});
 }catch{console.warn("ADMIN_DUPLICATE_SCAN_UNAVAILABLE",{agenda});}
 return null;
}
