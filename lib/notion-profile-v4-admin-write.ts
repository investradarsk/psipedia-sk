/** Notion is a caller of the Admin domain writers, not another persistence layer.
 * Only translates audited field IDs to existing Admin input types. */
import { applyAdminServiceChoice } from "@/lib/service-catalog-admin-store";

type Change={mapping:{adminFieldId:string;actualType:string;field:{adminKey?:string;adminType?:string;optionId?:string;sql:{table:string;column:string;rowKey?:unknown;jsonPath?:string}}};value:unknown};
const actor="notion-v4@psipedia.sk";
function required<T>(value:T|null|undefined):T {
 if(value==null)throw Error("V4_ADMIN_PROFILE_NOT_FOUND");
 return value;
}
// Preserve an existing relative media reference when Notion's absolute URL
// denotes the same object; changing only text must not detach image keys/crops.
const absolute=(value:unknown)=>typeof value==="string"&&/^\/(media|images)\//.test(value)?"https://psipedia.sk"+value:value;
function preserveMedia(patch:Record<string,unknown>,before:object,key:string,technicalKey?:string){
 if(!Object.hasOwn(patch,key))return;
 const old=(before as Record<string,unknown>)[key];
 if(absolute(old)===absolute(patch[key])||(!old&&!patch[key]))patch[key]=old;
 else if(technicalKey){patch[technicalKey]=null;patch.thumbnailImageDisplay=null;patch.detailImageDisplay=null;}
}
function patchFor(changes:Change[]){
 const patch:Record<string,unknown>={};
 for(const {mapping:m,value} of changes){
  const key=required(m.field.adminKey),[parent,...parts]=key.split("."),child=parts.join(".");
  const v=value!=null&&(m.actualType==="checkbox"||m.field.adminType==="tri_boolean")?Boolean(value):value;
  if(child){const group=(patch[parent]??={}) as Record<string,unknown>;group[child]=v;}
  else patch[parent]=v;
 }
 return patch;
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
  preserveMedia(patch,before,"image");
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
  preserveMedia(patch,before,"mainImage");
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null&&before.breedId!==null)patch.breedName="";
  if(Object.hasOwn(patch,"organizationId")&&patch.organizationId===null&&before.organizationId!==null){patch.organizationName="";patch.organizationSlug=null;}
  required(await updateAdoptionFromAdmin(id,patch as Parameters<typeof updateAdoptionFromAdmin>[1],actor,before.updatedAt,db));
  return;
 }
 if(agenda==="eshops"){
  const store=await import("@/lib/eshop-ratings");
  const before=required(await store.getManagedEshopById(id,db));
  if(before.status==="archived")throw Error("ARCHIVED_PROFILE");
  const patch=patchFor(updates);
  preserveMedia(patch,before,"logoUrl","logoKey");
  required(await store.updateManagedEshop(id,{...before,...patch},actor,db,before.updatedAt));
  return;
 }
 if(agenda==="events"){
  const store=await import("@/lib/event-store");
  const before=required(await store.getManagedEventById(id));
  const patch=patchFor(updates);
  preserveMedia(patch,before,"imageUrl","imageKey");
  required(await store.updateManagedEvent(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before));
  return;
 }
 if(agenda==="other-help"){
  const store=await import("@/lib/help-store");
  const before=required(await store.getManagedHelpCaseById(id));
  const patch=patchFor(updates);
  preserveMedia(patch,before,"imageUrl","imageKey");
  required(await store.updateManagedHelpCase(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before,before.updatedAt));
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
   const old=[...rows].sort((a,b)=>Number(b.role==="SITE")-Number(a.role==="SITE")||Number(b.isPrimary)-Number(a.isPrimary)||a.sortOrder-b.sortOrder||a.id-b.id)[0];
   const payload={address:"",city:"",district:"",region:"",countryCode:"SK",...Object.fromEntries(Object.entries(location).map(([k,v])=>[k,v??(k==="countryCode"?"SK":"")]))};
   if(old){if(Object.entries(payload).some(([k,v])=>v!==(old as unknown as Record<string,unknown>)[k]))combined={expected:old,payload:{...payload,role:old.role,label:old.label,isPrimary:old.isPrimary,sortOrder:old.sortOrder}};}
   else if(Object.entries(payload).some(([k,v])=>k==="countryCode"?v!=="SK":Boolean(v)))combined={expected:null,payload:{...payload,role:"SITE",label:"",isPrimary:true,sortOrder:0}};
  }
  preserveMedia(patch,before,"imageUrl","imageKey");
  const input={...organizationAdminInputFromCandidate(before),...patch};
  required(await updateOrganizationFromAdmin(id,input,actor,before.updatedAt,db,new Date(),false,false,combined));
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
  preserveMedia(patch,before,"mainImage","mainImageKey");
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null&&before.breedId!==null)patch.breed="";
  const {duplicateOfId:_duplicate,duplicateReason:_reason,...existing}=before;
  await store.updateAdminDogReport(id,{...existing,...patch},actor,before.updatedAt);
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
  if(before.status==="archived")throw Error("ARCHIVED_PROFILE");
  const patch=patchFor(base);
  preserveMedia(patch,before,"imageUrl","imageKey");
  const payload={...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}};
  if(!Object.hasOwn(patch,"galleryUrls")||JSON.stringify((patch.galleryUrls as unknown[]??[]).map(absolute))===JSON.stringify((before.galleryUrls??[]).map(absolute)))delete payload.galleryUrls;
  if(!Object.hasOwn(patch,"additionalCategories"))delete payload.additionalCategories;
  const addressKeys=["region","district","city","address","postalCode","street","houseNumber"];
  if(addressKeys.some(k=>Object.hasOwn(patch,k)&&patch[k]!== (before as unknown as Record<string,unknown>)[k]))Object.assign(payload,{clearServiceAddressConfirmation:true});
  required(await store.updateManagedDirectoryProfile(id,payload,actor,before,db,{expectedUpdatedAt:before.updatedAt}));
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
