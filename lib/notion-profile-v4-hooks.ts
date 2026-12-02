import {env} from "cloudflare:workers";
import {requireAdminMutation} from "@/lib/admin-auth";
import type {V4Bindings} from "@/lib/notion-profile-v4-runtime";

const bindings=()=>env as unknown as V4Bindings;
function scopeFor(fields:readonly {adminFieldId:string;field:{adminKey?:string;optionId?:string;sql?:{rowKey?:unknown};adminLabel?:string}}[],raw:unknown){
 const body=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
 const paths=new Set<string>();
 const visit=(v:unknown,prefix="")=>{
  if(!v||typeof v!=="object"||Array.isArray(v))return;
  for(const [k,val] of Object.entries(v)){
   const path=prefix?prefix+"."+k:k;paths.add(path);
   visit(val,path);
  }
 };
 visit(body);
 for(const key of ["payload","changes","fields","controlledChanges","combinedAddress","pilotMetadataFields","filterPatch"]){
  const nested=body[key];visit(nested);
 }
 const rawDirty=Array.isArray(body.changedFieldKeys)?body.changedFieldKeys:Array.isArray(body.eventEditorialChangedFields)?body.eventEditorialChangedFields:null;
 const dirty=rawDirty?new Set(rawDirty.filter(x=>typeof x==="string")):null;
 const option=typeof body.optionId==="string"?body.optionId:null;
 return new Set(fields.filter(m=>{
  if(m.field.optionId)return m.field.optionId===option;
  const k=m.field.adminKey??m.adminFieldId.split(".").slice(1).join(".");
  const leaf=k.split(".").at(-1)??k;
  const rowKey=m.field.sql?.rowKey;
  const keyName=rowKey&&typeof rowKey==="object"&&!Array.isArray(rowKey)?(rowKey as Record<string,unknown>).field_key:undefined;
  const exact=paths.has(k)||paths.has(m.adminFieldId)||
    (k.startsWith("controlled.")||k.startsWith("location.")||k.startsWith("relations."))&&paths.has(leaf)||
    typeof keyName==="string"&&paths.has(keyName)||
    k.startsWith("location.")&&paths.has("combinedAddress."+leaf)||
    k.startsWith("filter.")&&(paths.has(k.slice(7))||paths.has("filterPatch.updates."+k.slice(7)))||
    k==="image"&&(paths.has("imageUrl")||paths.has("imageKey"))||
    k==="imageUrl"&&(body.clearMainImage===true||body.mainImageAction==="clear")||
    k==="galleryUrls"&&paths.has("gallery")||
    m.adminFieldId==="directory.openingHours"&&paths.has("Ordinačné hodiny")||
    k==="controlled.fciGroupSelect"&&paths.has("fciGroup")||
    k==="controlled.fciSectionSelect"&&paths.has("fciSectionNumber")||
    k==="controlled.sizeSelect"&&paths.has("size")||
    body.field===k;
  if(!exact)return false;
  if(dirty&&!(k.startsWith("controlled.")||k.startsWith("editorial.")||k.startsWith("fciStandard.")))return dirty.has(k)||dirty.has(m.adminFieldId)||k==="image"&&(dirty.has("imageUrl")||dirty.has("imageKey"))||k==="cancelled"&&paths.has("cancelled");
  return true;
 }).map(m=>m.adminFieldId));
}

/** The existing authenticated editor remains the canonical writer. No I/O
 * when disabled. Mirror only the submitted scope and committed D1 delta. */
export async function withV4AdminSave(request:Request,agenda:string,readId:()=>Promise<number>,save:()=>Promise<Response>):Promise<Response>{
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return save();
 const auth=await requireAdminMutation(request,{strictProvenance:true});
 if(auth.response||!auth.user)return auth.response??new Response(null,{status:401});
 type Service=ReturnType<typeof import("@/lib/notion-profile-v4-runtime").runtime>;
 let service:Service|undefined;
 let before:Awaited<ReturnType<Service["snapshotAdmin"]>>|undefined;
 let scope:Set<string>|undefined;
 let id:number|undefined;
 try{
  id=await readId();
  if(Number.isSafeInteger(id)&&id>0){
   const raw:unknown=await request.clone().json().catch(()=>null);
   service=(await import("@/lib/notion-profile-v4-runtime")).runtime(cfg);
   before=await service.snapshotAdmin(agenda,id);
   scope=scopeFor(before.fields,raw);
  }
 }catch{console.error("V4_ADMIN_CAPTURE_FAILED",agenda,id);}
 const response=await save();
 if(response.ok&&service&&before&&scope?.size&&id){
  try{await service.pushAdmin(agenda,id,before,scope);}
  catch{console.error("V4_ADMIN_MIRROR_FAILED",agenda,id);}
 }
 return response;
}
export async function syncV4CatalogAfterSave(){
 const cfg=bindings();
 if(cfg.NOTION_PROFILE_V4_ENABLED!=="true")return;
 try{await (await import("@/lib/notion-profile-v4-runtime")).runtime(cfg).syncCatalog();}
 catch{console.error("V4_CATALOG_MIRROR_FAILED");}
}
