import { canonicalAdmin, encodeNotion, notionToAdmin, equivalentProfileValue } from "./notion-profile-v4-values.mjs";

export const propertyId = id => decodeURIComponent(id);
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const fieldValue = (values,m) => values[m.adminFieldId];
const key = m => m.adminFieldId;
export function profileProperty(page,m){
 const matches=Object.values(page.properties??{}).filter(p=>p.id&&propertyId(p.id)===propertyId(m.notionPropertyId));
 if(matches.length!==1)throw Error("V4_PROPERTY_MISSING:"+key(m));
 return matches[0];
}
export function changedAdminFields(fields,before,after,ctx={},scope=null){
 return fields.filter(m=>{
  if(scope&&!scope.has(key(m)))return false;
  if(!Object.hasOwn(before,key(m))||!Object.hasOwn(after,key(m)))return false;
  if(same(fieldValue(before,m),fieldValue(after,m)))return false;
  return !same(canonicalAdmin(m,fieldValue(before,m),ctx),canonicalAdmin(m,fieldValue(after,m),ctx));
 });
}
export async function fingerprint(m,p,ctx){
 const value=canonicalAdmin(m,notionToAdmin(m,p,ctx),ctx);
 const data=new TextEncoder().encode(JSON.stringify(value));
 const hash=await crypto.subtle.digest("SHA-256",data);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
/** Only the supplied Admin delta can leave D1. No unrelated Notion values are copied. */
export async function pushProfileFields({fields,before,after,page,port,ctx={},scope=null}){
 const changed=changedAdminFields(fields,before,after,ctx,scope);
 const properties={},observed=[];
 for(const m of changed){
  const p=await port.readProperty(page,m);
  const desired=fieldValue(after,m);
  if(!equivalentProfileValue(m,desired,p,ctx))properties[m.notionPropertyId]=encodeNotion(m,desired,ctx);
  else observed.push([m,await fingerprint(m,p,ctx)]);
 }
 if(Object.keys(properties).length){
  await port.patchPage(page,properties);
  // Only confirmed values become the observed Notion baseline.
  for(const m of changed.filter(m=>Object.hasOwn(properties,m.notionPropertyId))){
   const p=await port.readProperty(page,m);
   if(!equivalentProfileValue(m,fieldValue(after,m),p,ctx))throw Error("V4_REMOTE_VALUE_NOT_CONFIRMED:"+key(m));
   observed.push([m,await fingerprint(m,p,ctx)]);
  }
 }
 for(const [m,hash] of observed)await port.saveObserved(page.id,m.notionPropertyId,hash);
 return {changed:changed.length,written:Object.keys(properties).length};
}
/** Missing field IDs require a prior NOTION observation, never a D1-vs-Notion diff.
 * Explicit IDs may be processed with no baseline. A repeated observation is not a new edit.
 * Invalid values are reported and not written; baselines are never advanced for failed writes.
 */
export async function pullProfileFields({fields,page,changedPropertyIds,port,ctx={},adminValues}){
 const explicit=Array.isArray(changedPropertyIds)&&changedPropertyIds.length>0;
 const ids=new Set((changedPropertyIds??[]).map(propertyId));
 const selected=fields.filter(m=>!explicit||ids.has(propertyId(m.notionPropertyId)));
 const updates=[],observed=[],errors=[];let missingBaseline=0;
 const prior=await port.loadObserved(page.id);
 for(const m of selected){
  try{
   const p=await port.readProperty(page,m);
   const hash=await fingerprint(m,p,ctx),old=prior[propertyId(m.notionPropertyId)];
   if(old===hash)continue;
   if(!explicit&&!old){missingBaseline++;continue;}
   if(!Object.hasOwn(adminValues,key(m)))throw Error("V4_ADMIN_FIELD_MISSING");
   if(!equivalentProfileValue(m,fieldValue(adminValues,m),p,ctx)){
    updates.push({mapping:m,value:notionToAdmin(m,p,ctx)});
   }
   observed.push([m,hash]);
  }catch(error){errors.push({field:key(m),reason:error.message});}
 }
 // Scope all writes to the selected fields. Port validates the whole candidate
 // and commits an atomic batch; unrelated columns are never included.
 if(updates.length)await port.writeFields(updates);
 for(const [m,hash] of observed)await port.saveObserved(page.id,m.notionPropertyId,hash);
 return {written:updates.length,missingBaseline,errors};
}
/** Explicit initial observation, to be called during the controlled rollout,
 * never implicitly on a webhook missing field IDs. It does not write content. */
export async function seedObservedProfile({fields,page,port,ctx={}}){
 for(const m of fields){
  const p=await port.readProperty(page,m);
  await port.saveObserved(page.id,m.notionPropertyId,await fingerprint(m,p,ctx));
 }
}
