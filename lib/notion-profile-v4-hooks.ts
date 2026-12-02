import {env} from "cloudflare:workers";
import {requireAdminMutation} from "@/lib/admin-auth";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";

const bindings=()=>env as unknown as V4Bindings;

/** Existing Admin saves remain unchanged. Read committed D1 only after success. */
export async function withV4AdminSave(request:Request,agenda:string,readId:()=>Promise<number>,save:()=>Promise<Response>):Promise<Response>{
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return save();
 const auth=await requireAdminMutation(request,{strictProvenance:true});
 if(auth.response||!auth.user)return auth.response??new Response(null,{status:401});
 const response=await save();
 if(response.ok){
  try{
   const id=await readId();
   if(Number.isSafeInteger(id)&&id>0)await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).pushAdmin(agenda,id);
  }catch(error){console.error("V4_ADMIN_MIRROR_FAILED",agenda,error instanceof Error?error.message:String(error));}
 }
 return response;
}
export async function syncV4CatalogAfterSave(){
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return;
 try{await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).syncCatalog();}
 catch{console.error("V4_CATALOG_MIRROR_FAILED");}
}
