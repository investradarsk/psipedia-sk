import {createIdentityRegistry} from "@/lib/notion-profile-v4-identity.mjs";
import {enqueueAdminNotificationEvent} from "@/lib/admin-notifications";
import {notionPageIsTombstoned} from "@/lib/admin-record-lifecycle";
const paths:Record<string,string>={directory:"adresar",breeds:"plemena",events:"podujatia",adoptions:"adopcie","lost-found":"stratene-najdene",organizations:"organizacie","other-help":"pomoc",eshops:"recenzie/eshopy"};
export async function notifyV4RemoteDeletion(db:D1Database,pageId:string){
 if(await notionPageIsTombstoned(db,pageId))return false;
 const link=await createIdentityRegistry(db).byPage(pageId);
 if(!link)return false;
 const path=paths[link.agenda];if(!path)throw Error("V4_UNKNOWN_AGENDA");
 await enqueueAdminNotificationEvent(db,{
  eventType:"notion_v4_profile_deleted",sourceType:"NOTION_PROFILE_V4",resourceType:link.agenda,resourceRef:link.profile_id,
  actorType:"SYSTEM",targetUrl:"/admin/"+path+"/"+link.profile_id,
  title:"Profil odstránený v Notione",body:"Profil v Admine zostal nezmenený. Skontrolujte jeho prepojenie.",
  tag:"notion-v4-deleted-"+pageId,dedupeKey:"notion-v4/deleted/"+pageId.toLowerCase(),
 });
 return true;
}
