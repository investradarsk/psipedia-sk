import {env} from "cloudflare:workers";
import {enqueueAdminProfilePush} from "@/lib/notion-webhook-inbox";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";

const bindings=()=>env as unknown as V4Bindings;
export async function syncV4AfterCreation(agenda:string,id:number|undefined,db?:D1Database){
 const cfg=bindings();if(cfg.NOTION_PROFILE_V4_ENABLED!=="true"||!id)return;
 try{
  const database=db??cfg.DB;if(!database)throw Error("V4_D1_MISSING");
  await enqueueAdminProfilePush(database,{agenda,id,create:true});
 }catch{console.error("V4_ADMIN_CREATION_ENQUEUE_FAILED",{agenda,id});}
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
  let id:number|undefined;
  try{
   id=await readId();
   if(id!==undefined&&Number.isSafeInteger(id)&&id>0)await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).pushAdmin(agenda,id);
  }catch{
   console.error("V4_ADMIN_MIRROR_FAILED",{agenda,id});
   if(cfg.DB&&id&&Number.isSafeInteger(id)&&id>0){
    try{await enqueueAdminProfilePush(cfg.DB,{agenda,id,create:false});}
    catch{console.error("V4_ADMIN_RETRY_ENQUEUE_FAILED",{agenda,id});}
   }
  }
 }
 return response;
}
export async function syncV4CatalogAfterSave(){
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return;
 try{await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).syncCatalog();}
 catch{console.error("V4_CATALOG_MIRROR_FAILED");}
}

export async function syncV4AfterAutomationCreation(entityType:string,id:number,db:D1Database){
 const agendas:Record<string,string>={DIRECTORY:"directory",EVENT:"events",ORGANIZATION:"organizations",ADOPTION:"adoptions",LOST_FOUND:"lost-found",FOSTER:"other-help",HELP_ITEM:"other-help"};
 const agenda=agendas[entityType];if(agenda)await syncV4AfterCreation(agenda,id,db);
}
