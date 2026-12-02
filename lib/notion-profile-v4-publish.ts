import {createIdentityRegistry} from "@/lib/notion-profile-v4-identity.mjs";
import {validatePublicationJob,type PublicationJob} from "@/lib/notion-profile-v4-publication";
import {roots} from "@/lib/notion-profile-v4-d1.mjs";
import {acknowledgeAdminPublication,isRecordKind,notionPageIsTombstoned} from "@/lib/admin-record-lifecycle";
import {invalidateRecordPublicCache} from "@/lib/admin-record-lifecycle-cache";
import {enqueueAdminProfilePush,type NotionWebhookInboxResult} from "@/lib/notion-webhook-inbox";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";
export async function processV4Publication(bindings:V4Bindings,job:PublicationJob):Promise<NotionWebhookInboxResult>{
 const db=bindings.DB;if(!db||bindings.NOTION_PROFILE_V4_ENABLED!=="true")return "disabled";
 validatePublicationJob(job);
 if(Date.parse(job.scheduledAt)>Date.now())return "deferred";
 const {agenda,id,actor}=job,kind=agenda==="other-help"?"help":agenda;
 if(!isRecordKind(kind)||kind==="articles")return "review-required";
 const link=await createIdentityRegistry(db).byProfile(agenda,id);
 if(!link||link.notion_page_id!==job.pageId||await notionPageIsTombstoned(db,job.pageId))return "ignored";
 const table=(roots as Record<string,string>)[agenda];
 const row=await db.prepare("SELECT * FROM "+table+" WHERE id=?").bind(id).first<Record<string,unknown>>();
 if(!row)return "ignored";
 const target=agenda==="organizations"?"PUBLISHED":agenda==="adoptions"||agenda==="lost-found"?"ACTIVE":"published";
 if(row.status!==target){
  if(String(row.status).toLowerCase()!=="draft")return "review-required";
  if(agenda==="directory"){
   await (await import("@/lib/admin-directory-publication")).publishDirectoryDraftByCas({db,id,actor,expectedUpdatedAt:String(row.updated_at),expectedSlug:String(row.slug),expectedCategory:String(row.category)});
  }else if(agenda==="breeds"){
   const s=await import("@/lib/breed-store"),before=await s.getManagedBreed(id);
   if(!before||before.status!=="draft")return "review-required";
   await s.saveManagedBreedCombined({database:db,before,patch:{status:"published"},fields:["status"],actor,expectedRevision:before.updatedAt,reviewOnSave:false,controlledStatements:()=>[]});
  }else if(agenda==="events"){
   const s=await import("@/lib/event-store"),before=await s.getManagedEventById(id);
   if(!before||before.status!=="draft")return "review-required";
   await s.updateManagedEvent(id,{...before,status:"published"},actor,before);
  }else if(agenda==="adoptions"){
   const [{getAdoptionById},{updateAdoptionFromAdmin}]=await Promise.all([import("@/lib/adoption-store"),import("@/lib/adoption-admin-write")]);
   const before=await getAdoptionById(id,db);
   if(!before||before.status!=="DRAFT")return "review-required";
   await updateAdoptionFromAdmin(id,{status:"ACTIVE"},actor,before.updatedAt,db);
  }else if(agenda==="lost-found"){
   const s=await import("@/lib/lost-found-dog-store"),before=await s.getAdminDogReport(id,db);
   const {LOST_FOUND_PUBLIC_SOURCE}=await import("@/lib/lost-found-public-submission");
   // Public submissions must follow the existing moderation/media workflow.
   // Do not bypass it from a generic profile schedule.
   if(!before||before.status!=="DRAFT"||before.source===LOST_FOUND_PUBLIC_SOURCE)return "review-required";
   const {duplicateOfId:_duplicate,duplicateReason:_reason,...existing}=before;
   await s.updateAdminDogReport(id,{...existing,status:"ACTIVE"},actor,before.updatedAt);
  }else if(agenda==="organizations"){
   const [{getOrganizationPublicationAdminById},{changeOrganizationPublicationFromAdmin}]=await Promise.all([import("@/lib/help-organization-admin-store"),import("@/lib/help-organization-admin-write")]);
   const before=await getOrganizationPublicationAdminById(id,db);
   if(!before||before.status!=="DRAFT")return "review-required";
   await changeOrganizationPublicationFromAdmin(id,"publish",actor,before.updatedAt,db);
  }else if(agenda==="other-help"){
   const s=await import("@/lib/help-store"),before=await s.getManagedHelpCaseById(id);
   if(!before||before.status!=="draft"||["adopcia","utulky","stratene-a-najdene"].includes(String(row.category)))return "review-required";
   await s.updateManagedHelpCase(id,{...before,status:"published"},actor,before,before.updatedAt);
  }else if(agenda==="eshops"){
   const s=await import("@/lib/eshop-ratings"),before=await s.getManagedEshopById(id,db);
   if(!before||before.status!=="draft")return "review-required";
   await s.updateManagedEshop(id,{...before,status:"published"},actor,db,before.updatedAt);
  }else return "review-required";
 }
 const confirmed=await db.prepare("SELECT status FROM "+table+" WHERE id=?").bind(id).first<{status:string}>();
 if(confirmed?.status!==target)throw Error("V4_PUBLICATION_NOT_CONFIRMED");
 await acknowledgeAdminPublication(db,kind,id,target);
 await invalidateRecordPublicCache(kind,String(row.slug??""),String(row.category??""),(bindings as V4Bindings&{CF_VERSION_METADATA?:{id?:string}}).CF_VERSION_METADATA?.id);
 await enqueueAdminProfilePush(db,{agenda,id,create:false});
 console.info("V4_PROFILE_PUBLICATION",{agenda,id});
 return "processed";
}
