/** Notion is a caller of the Admin domain writers, not another persistence layer.
 * Only translates audited field IDs to existing Admin input types. */
import { applyAdminServiceChoice } from "@/lib/service-catalog-admin-store";
import type { AdminProfileWriteScope } from "@/lib/admin-profile-write-scope";

type Change={mapping:{adminFieldId:string;actualType:string;field:{adminKey?:string;adminType?:string;optionId?:string;sql:{table:string;column:string;rowKey?:unknown;jsonPath?:string}}};value:unknown};
const actor="notion-v4@psipedia.sk";
function required<T>(value:T|null|undefined):T {
 if(value==null)throw Error("V4_ADMIN_PROFILE_NOT_FOUND");
 return value;
}
function patchFor(changes:Change[]){
 const patch:Record<string,unknown>={};
 for(const {mapping:m,value} of changes){
  const key=required(m.field.adminKey),[parent,child,...rest]=key.split(".");
  if(rest.length)throw Error("V4_UNSUPPORTED_ADMIN_FIELD:"+key);
  const v=value!=null&&(m.actualType==="checkbox"||m.field.adminType==="tri_boolean")?Boolean(value):value;
  if(child){const group=(patch[parent]??={}) as Record<string,unknown>;group[child]=v;}
  else patch[parent]=v;
 }
 return patch;
}

function writeScope(changes:Change[],table:string):AdminProfileWriteScope{
 const fields=changes.filter(x=>x.mapping.field.sql.table===table).map(x=>x.mapping.field.sql);
 return {columns:[...new Set(fields.map(f=>f.column))],seoKeys:fields.filter(f=>f.column==="seo_json"&&f.jsonPath).map(f=>f.jsonPath!)};
}

export async function writeAdminProfileFields(db:D1Database,agenda:string,id:number,updates:Change[]){
 if(!updates.length)return;
 if(agenda==="directory"){
  const services=updates.filter(x=>x.mapping.field.optionId);
  const other=updates.filter(x=>!x.mapping.field.optionId);
  if(other.length)await writeDirectory(db,id,other);
  for(const x of services){
   const value=x.value;
   if(value!==null&&value!=="yes"&&value!=="no")throw Error("INVALID_SERVICE_CHOICE");
   await applyAdminServiceChoice(db,{profileId:id,optionId:required(x.mapping.field.optionId),choice:value??"unknown"},actor);
  }
  return;
 }
 if(agenda==="breeds"){
  const store=await import("@/lib/breed-store");
  const before=required(await store.getManagedBreed(id));
  const patch=patchFor(updates),controlled=(patch.controlled??{}) as Record<string,unknown>;
  delete patch.controlled;
  if(Object.hasOwn(controlled,"fciGroupSelect"))controlled.fciGroupSelect=controlled.fciGroupSelect===0||controlled.fciGroupSelect==null?null:String(controlled.fciGroupSelect);
  for(const key of ["fciSectionSelect","sizeSelect"])if(controlled[key]==="")controlled[key]=null;
  const state=Object.keys(controlled).length?await store.getBreedControlledState({database:db,breedId:id}):null;
  const prepared=await store.prepareCombinedBreedControlledEdit({database:db,breedId:id,expectedRevision:state?.revision,changes:controlled,canonicalPatch:patch});
  const fields=updates.map(x=>required(x.mapping.field.adminKey)).filter(k=>!k.startsWith("controlled."));
  for(const key of ["fciGroup","fciSectionNumber","size"])if(Object.hasOwn(prepared.canonicalPatch,key))fields.push(key);
  await store.saveManagedBreedCombined({database:db,before,patch:prepared.canonicalPatch as Parameters<typeof store.saveManagedBreedCombined>[0]["patch"],fields:[...new Set(fields)],actor,expectedRevision:before.updatedAt,reviewOnSave:false,controlledStatements:prepared.statements});
  return;
 }
 if(agenda==="adoptions"){
  const [{getAdoptionById},{updateAdoptionFromAdmin}]=await Promise.all([import("@/lib/adoption-store"),import("@/lib/adoption-admin-write")]);
  const before=required(await getAdoptionById(id,db));
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null)patch.breedName="";
  if(Object.hasOwn(patch,"organizationId")&&patch.organizationId===null){patch.organizationName="";patch.organizationSlug=null;}
  required(await updateAdoptionFromAdmin(id,patch as Parameters<typeof updateAdoptionFromAdmin>[1],actor,before.updatedAt,db,false,false,writeScope(updates,"adoption_dogs")));
  return;
 }
 if(agenda==="eshops"){
  const store=await import("@/lib/eshop-ratings");
  const before=required(await store.getManagedEshopById(id,db));
  if(before.status==="archived")throw Error("ARCHIVED_PROFILE");
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"logoUrl")&&patch.logoUrl!==before.logoUrl)patch.logoKey=null;
  required(await store.updateManagedEshop(id,{...before,...patch},actor,db,before.updatedAt,false,writeScope(updates,"managed_eshops")));
  return;
 }
 if(agenda==="events"){
  const store=await import("@/lib/event-store");
  const before=required(await store.getManagedEventById(id));
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"imageUrl")&&patch.imageUrl!==before.imageUrl){patch.imageKey=null;patch.thumbnailImageDisplay=null;patch.detailImageDisplay=null;}
  required(await store.updateManagedEvent(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before,undefined,false,writeScope(updates,"managed_events")));
  return;
 }
 if(agenda==="other-help"){
  const store=await import("@/lib/help-store");
  const before=required(await store.getManagedHelpCaseById(id));
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"imageUrl")&&patch.imageUrl!==before.imageUrl){patch.imageKey=null;patch.thumbnailImageDisplay=null;patch.detailImageDisplay=null;}
  required(await store.updateManagedHelpCase(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before,before.updatedAt,false,writeScope(updates,"help_cases")));
  return;
 }
 if(agenda==="organizations"){
  const [{getOrganizationPublicationAdminById},{organizationAdminInputFromCandidate},{updateOrganizationFromAdmin}]=await Promise.all([import("@/lib/help-organization-admin-store"),import("@/lib/help-organization-admin-input"),import("@/lib/help-organization-admin-write")]);
  const before=required(await getOrganizationPublicationAdminById(id,db));
  const patch=patchFor(updates),location=patch.location as Record<string,unknown>|undefined;
  delete patch.location;
  let combined:unknown;
  if(location){
   const {listOrganizationLocationsAdmin}=await import("@/lib/organization-location-admin-store");
   const rows=await listOrganizationLocationsAdmin(id,db);
   const old=required([...rows].sort((a,b)=>Number(b.role==="SITE")-Number(a.role==="SITE")||Number(b.isPrimary)-Number(a.isPrimary)||a.sortOrder-b.sortOrder||a.id-b.id)[0]);
   combined={expected:old,payload:{...old,...location}};
  }
  const input={...organizationAdminInputFromCandidate(before),...patch};
  if(Object.hasOwn(patch,"imageUrl")&&patch.imageUrl!==before.imageUrl){input.imageKey=null;input.thumbnailImageDisplay=null;input.detailImageDisplay=null;}
  required(await updateOrganizationFromAdmin(id,input,actor,before.updatedAt,db,new Date(),false,false,combined,writeScope(updates,"help_organizations")));
  return;
 }
 if(agenda==="lost-found"){
  const store=await import("@/lib/lost-found-dog-store");
  const before=required(await store.getAdminDogReport(id,db));
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"type")&&patch.type!==before.type){
   const {assertAdminDogReportTypeChangeKeepsDuplicateInvariant}=await import("@/lib/lost-found-duplicate-invariant");
   await assertAdminDogReportTypeChangeKeepsDuplicateInvariant(id,String(patch.type));
  }
  const {LOST_FOUND_PUBLIC_SOURCE}=await import("@/lib/lost-found-public-submission");
  if(Object.hasOwn(patch,"source")&&patch.source!==before.source&&(before.source===LOST_FOUND_PUBLIC_SOURCE||patch.source===LOST_FOUND_PUBLIC_SOURCE))throw Error("PROTECTED_REPORT_SOURCE");
  if(Object.hasOwn(patch,"mainImage")&&patch.mainImage!==before.mainImage)patch.mainImageKey=null;
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null)patch.breed="";
  const {duplicateOfId:_duplicate,duplicateReason:_reason,...existing}=before;
  await store.updateAdminDogReport(id,{...existing,...patch},actor,before.updatedAt,false,writeScope(updates,"lost_found_dog_reports"));
  return;
 }
 throw Error("V4_UNKNOWN_AGENDA:"+agenda);
}

async function writeDirectory(db:D1Database,id:number,changes:Change[]){
 const store=await import("@/lib/directory-store");
 const meta=changes.filter(x=>{
  const table=x.mapping.field.sql.table,key=x.mapping.field.adminKey;
  return table==="directory_profile_public_facts"||table==="directory_profile_opening_hours"||(table==="directory_profile_extra_fields"&&key!=="trainerServicesText");
 });
 const relations=changes.filter(x=>x.mapping.field.adminKey?.startsWith("relations."));
 const filters=changes.filter(x=>x.mapping.field.adminKey?.startsWith("filter."));
 const base=changes.filter(x=>!meta.includes(x)&&!relations.includes(x)&&!filters.includes(x));
 if(base.length){
  const before=required(await store.getManagedDirectoryProfileById(id,db));
  const patch=patchFor(base);
  if(Object.hasOwn(patch,"imageUrl")&&patch.imageUrl!==before.imageUrl){patch.imageKey=null;patch.thumbnailImageDisplay=null;patch.detailImageDisplay=null;}
  const payload=patch;
  const addressKeys=["region","district","city","address","postalCode","street","houseNumber"];
  if(addressKeys.some(k=>Object.hasOwn(patch,k)&&patch[k]!== (before as unknown as Record<string,unknown>)[k]))Object.assign(payload,{clearServiceAddressConfirmation:true});
  required(await store.updateManagedDirectoryProfile(id,payload,actor,before,db,{expectedUpdatedAt:before.updatedAt,fields:base.map(x=>required(x.mapping.field.adminKey))}));
 }
 if(filters.length){
  const before=required(await store.getManagedDirectoryProfileById(id,db));
  const values=Object.fromEntries(filters.map(x=>[required(x.mapping.field.adminKey).slice(7),x.value]));
  await store.saveDirectoryCategoryFilters(db,id,before.category,values,actor);
 }
 for(const change of meta){
  const before=required(await store.getManagedDirectoryProfileById(id,db));
  const row=change.mapping.field.sql.rowKey as {field_key?:string}|undefined;
  const field=change.mapping.field.adminKey==="openingHours"?"Ordinačné hodiny":required(row?.field_key);
  await store.saveDirectoryPublicMetadataField({database:db,profileId:id,category:before.category,field,value:String(change.value??""),actor});
 }
 if(relations.length){
  const {getBreederRelationSelection,saveBreederRelationSelection}=await import("@/lib/breeder-profile-relations");
  const before=required(await store.getManagedDirectoryProfileById(id,db));
  const selected=required(await getBreederRelationSelection(db,id));
  const patch=patchFor(relations).relations as {breedIds?:number[];clubIds?:number[]};
  await saveBreederRelationSelection(db,id,{breedIds:patch.breedIds??selected.breedIds,clubIds:patch.clubIds??selected.clubIds},actor,{expectedRevision:before.updatedAt});
 }
}
