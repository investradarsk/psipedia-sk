import { assertCompleteArticleSnapshot, type ArticleFullSnapshot } from "./article-full-snapshot.ts";

function canonical(value:unknown):unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value!==null&&typeof value==="object"){
    return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));
  }
  return value;
}
/** Full snapshot equality; preserve content order and all explicit empties.
 * Only membership order of the two unordered D1 join sets is normalized. */
export function articleRevisionPayload(snapshot:ArticleFullSnapshot):string{
  assertCompleteArticleSnapshot(snapshot);
  return JSON.stringify(canonical({...snapshot,
    relatedBreedIds:[...snapshot.relatedBreedIds].sort((a,b)=>a-b),
    topicIds:[...snapshot.topicIds].sort((a,b)=>a-b),
  }));
}
export async function articleRevisionDigest(snapshot:ArticleFullSnapshot):Promise<string>{
  const bytes=new TextEncoder().encode(articleRevisionPayload(snapshot));
  const result=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(result),n=>n.toString(16).padStart(2,"0")).join("");
}
export type VerifiedArticleRevision={admin_digest:string;notion_digest:string};
export type ArticleRevisionDecision="unchanged"|"admin"|"notion"|"concurrent"|"unseeded";
/** The queue order and webhook arrival time are not editorial revision order.
 * A fresh, unchanged source cannot overwrite another editor's real edit.
 * Genuine concurrent divergence preserves both versions for reconciliation.
 * Cutover may record separate observed digests without changing either editor.
 * Different observed digests are NOT a verified transfer or permission to write. */
export function chooseArticleRevision(
  baseline:VerifiedArticleRevision|null,admin:string,notion:string
):ArticleRevisionDecision{
  if(admin===notion)return "unchanged";
  if(!baseline)return "unseeded";
  const adminChanged=admin!==baseline.admin_digest;
  const notionChanged=notion!==baseline.notion_digest;
  if(adminChanged&&notionChanged)return "concurrent";
  if(adminChanged)return "admin";
  if(notionChanged)return "notion";
  return "unchanged"; // both editors are still at their individually observed cutover revisions
}
