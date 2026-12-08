import {env} from "cloudflare:workers";
import {registerCommittedProfileSave} from "@/lib/admin-profile-save";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";

const bindings=()=>env as unknown as V4Bindings;
export async function syncV4AfterCreation(agenda:string,id:number|undefined,db?:D1Database){
 await registerCommittedProfileSave(agenda,id,db,undefined,true);
}

/** Compound Admin API writes use the same boundary as domain stores. */
export async function syncV4AfterCommittedSave(agenda:string,id:number|undefined,db?:D1Database){
 await registerCommittedProfileSave(agenda,id,db);
}

/** Existing Admin saves remain unchanged. Read committed D1 only after success. */
export async function withV4AdminSave(request:Request,agenda:string,readId:()=>Promise<number>,save:()=>Promise<Response>):Promise<Response>{
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return save();
 const {requireAdminMutation}=await import("@/lib/admin-auth");
 const auth=await requireAdminMutation(request,{strictProvenance:true});
 if(auth.response||!auth.user)return auth.response??new Response(null,{status:401});
 const response=await save();
 if(response.ok){
  try{await syncV4AfterCommittedSave(agenda,await readId());}
  catch{console.error("V4_ADMIN_MIRROR_FAILED",{agenda});}
 }
 return response;
}
export async function syncV4CatalogAfterSave(){
 const cfg=bindings();
 if((cfg.NOTION_MIGRATION_PAUSED ?? "false") !== "false"||cfg.NOTION_PROFILE_V4_ENABLED!=="true")return;
 try{await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).syncCatalog();}
 catch{console.error("V4_CATALOG_MIRROR_FAILED");}
}

const automationAgendas:Readonly<Record<string,string>>={DIRECTORY:"directory",EVENT:"events",ORGANIZATION:"organizations",ADOPTION:"adoptions",LOST_FOUND:"lost-found",FOSTER:"other-help",HELP_ITEM:"other-help"};
export async function syncV4AfterAutomationCreation(entityType:string,id:number,db:D1Database){
 const agenda=automationAgendas[entityType];if(agenda)await syncV4AfterCreation(agenda,id,db);
}
export async function syncV4AfterAutomationUpdate(entityType:string,id:number,db:D1Database){
 const agenda=automationAgendas[entityType];if(agenda)await syncV4AfterCommittedSave(agenda,id,db);
}
