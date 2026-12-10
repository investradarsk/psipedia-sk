/** Notion is a caller of the Admin domain writers, not another persistence layer.
 * Only translates audited field IDs to existing Admin input types. */
// Vinext can coalesce a dynamic native store import into the Worker entry,
// whose namespace does not expose the store methods. Bind the existing
// canonical Admin functions at build time instead.
import { createAdoptionFromAdmin, updateAdoptionFromAdmin } from "@/lib/adoption-admin-write";
import { getAdoptionById } from "@/lib/adoption-store";
import { createManagedBreed, getBreedControlledState, getManagedBreed, prepareCombinedBreedControlledEdit, saveManagedBreedCombined } from "@/lib/breed-store";
import { getBreederRelationSelection, saveBreederRelationSelection } from "@/lib/breeder-profile-relations";
import { createManagedDirectoryProfile, getManagedDirectoryProfileById, saveDirectoryCategoryFilters, saveDirectoryPublicMetadataField, updateManagedDirectoryProfile } from "@/lib/directory-store";
import { createManagedEshop, getManagedEshopById, updateManagedEshop } from "@/lib/eshop-ratings";
import { createManagedEvent, getManagedEventById, updateManagedEvent } from "@/lib/event-store";
import { organizationAdminInputFromCandidate } from "@/lib/help-organization-admin-input";
import { getOrganizationPublicationAdminById } from "@/lib/help-organization-admin-store";
import { createOrganizationFromAdmin, updateOrganizationFromAdmin } from "@/lib/help-organization-admin-write";
import { createManagedHelpCase, getManagedHelpCaseById, updateManagedHelpCase } from "@/lib/help-store";
import { createAdminDogReport, getAdminDogReport, updateAdminDogReport } from "@/lib/lost-found-dog-store";
import { assertAdminDogReportTypeChangeKeepsDuplicateInvariant } from "@/lib/lost-found-duplicate-invariant";
import { LOST_FOUND_PUBLIC_SOURCE } from "@/lib/lost-found-public-submission";
import { roots } from "@/lib/notion-profile-v4-d1.mjs";
import { breedGalleryUrl } from "@/lib/notion-profile-v4-values.mjs";
import type { BreedImage } from "@/lib/content";
import { ownedBreedImage } from "@/lib/breed-image";
import { listOrganizationLocationsAdmin } from "@/lib/organization-location-admin-store";
import { applyAdminServiceChoice } from "@/lib/service-catalog-admin-store";

type Change={mapping:{adminFieldId:string;actualType:string;field:{adminKey?:string;adminType?:string;optionId?:string;sql:{table:string;column:string;rowKey?:unknown;jsonPath?:string}}};value:unknown};
const actor="notion-v4@psipedia.sk";
type DiagnosticMark=(phase:string,field?:string)=>void;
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
// Compare each occurrence, rather than collapsing duplicate URLs and losing its metadata.
function mergeBreedGallery(urls: unknown, existing: BreedImage[] = []): BreedImage[] {
  if (!Array.isArray(urls)) throw Error("V4_INVALID_BREED_GALLERY");
  const previous = new Map<string, BreedImage[]>();
  for (const image of existing) {
    let url: string;
    try { url = breedGalleryUrl(image.imageUrl); }
    catch { continue; } // A malformed historical reference cannot match a valid incoming URL.
    const entries = previous.get(url) ?? [];
    entries.push(image);
    previous.set(url, entries);
  }
  return urls.map(value => {
    const url = breedGalleryUrl(value);
    const retained = previous.get(url)?.shift();
    if (retained) return retained;
    // The existing public renderer does not show third-party images.
    // Keep an old exact match, but never accept a new invisible photo.
    if (!ownedBreedImage(url)) throw Error("V4_BREED_GALLERY_IMAGE_NOT_OWNED");
    return { imageUrl: url, imageKey: null, alt: "", caption: "", credit: "" };
  });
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

export async function writeAdminProfileFields(db:D1Database,agenda:string,id:number,updates:Change[],mark:DiagnosticMark=()=>{}){
 if(!updates.length)return;
 if(agenda==="directory"){
  const services=updates.filter(x=>x.mapping.field.optionId);
  const other=updates.filter(x=>!x.mapping.field.optionId);
  if(other.length)await writeDirectory(db,id,other,mark);
  for(const x of services){
   mark("write_directory_service",x.mapping.adminFieldId);
   const value=x.value;
   if(value!==null&&value!=="yes"&&value!=="no")throw Error("INVALID_SERVICE_CHOICE");
   await applyAdminServiceChoice(db,{profileId:id,optionId:required(x.mapping.field.optionId),choice:value??"unknown"},actor);
  }
  return;
 }
 if(agenda==="breeds"){
  mark("read_breed_for_write");
  const before=required(await getManagedBreed(id));
  const patch=patchFor(updates),controlled=(patch.controlled??{}) as Record<string,unknown>;
  preserveMedia(patch,before,"image");
  if (Object.hasOwn(patch, "gallery")) {
   mark("validate_breed_gallery","breeds.gallery");
   patch.gallery = mergeBreedGallery(patch.gallery, before.gallery);
  }
  delete patch.controlled;
  if(Object.hasOwn(controlled,"fciGroupSelect"))controlled.fciGroupSelect=controlled.fciGroupSelect===0||controlled.fciGroupSelect==null?null:String(controlled.fciGroupSelect);
  for(const key of ["fciSectionSelect","sizeSelect"])if(controlled[key]==="")controlled[key]=null;
  mark("prepare_breed_write");
  const state=Object.keys(controlled).length?await getBreedControlledState({database:db,breedId:id}):null;
  const prepared=await prepareCombinedBreedControlledEdit({database:db,breedId:id,expectedRevision:state?.revision,changes:controlled,canonicalPatch:patch});
  const fields=updates.map(x=>required(x.mapping.field.adminKey)).filter(k=>!k.startsWith("controlled."));
  for(const key of ["fciGroup","fciSectionNumber","size"])if(Object.hasOwn(prepared.canonicalPatch,key))fields.push(key);
  mark("save_breed_combined");
  await saveManagedBreedCombined({database:db,before,patch:prepared.canonicalPatch as Parameters<typeof saveManagedBreedCombined>[0]["patch"],fields:[...new Set(fields)],actor,expectedRevision:before.updatedAt,reviewOnSave:false,controlledStatements:prepared.statements});
  return;
 }
 if(agenda==="adoptions"){
  const before=required(await getAdoptionById(id,db));
  const patch=patchFor(updates);
  const birthDate = Object.hasOwn(patch, "birthDate") ? patch.birthDate : before.birthDate;
  if (birthDate) patch.approximateAgeMonths = null;
  preserveMedia(patch,before,"mainImage");
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null&&before.breedId!==null)patch.breedName="";
  if(Object.hasOwn(patch,"organizationId")&&patch.organizationId===null&&before.organizationId!==null){patch.organizationName="";patch.organizationSlug=null;}
  required(await updateAdoptionFromAdmin(id,patch as Parameters<typeof updateAdoptionFromAdmin>[1],actor,before.updatedAt,db));
  return;
 }
 if(agenda==="eshops"){
  const before=required(await getManagedEshopById(id,db));
  if(before.status==="archived")throw Error("ARCHIVED_PROFILE");
  const patch=patchFor(updates);
  preserveMedia(patch,before,"logoUrl","logoKey");
  required(await updateManagedEshop(id,{...before,...patch},actor,db,before.updatedAt));
  return;
 }
 if(agenda==="events"){
  const before=required(await getManagedEventById(id));
  const patch=patchFor(updates);
  preserveMedia(patch,before,"imageUrl","imageKey");
  required(await updateManagedEvent(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before));
  return;
 }
 if(agenda==="other-help"){
  const before=required(await getManagedHelpCaseById(id));
  const patch=patchFor(updates);
  preserveMedia(patch,before,"imageUrl","imageKey");
  required(await updateManagedHelpCase(id,{...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}},actor,before,before.updatedAt));
  return;
 }
 if(agenda==="organizations"){
  const before=required(await getOrganizationPublicationAdminById(id,db));
  const patch=patchFor(updates),location=patch.location as Record<string,unknown>|undefined;
  delete patch.location;
  let combined:unknown;
  if(location){
   const rows=await listOrganizationLocationsAdmin(id,db);
   const old=[...rows].sort((a,b)=>Number(b.role==="SITE")-Number(a.role==="SITE")||Number(b.isPrimary)-Number(a.isPrimary)||a.sortOrder-b.sortOrder||a.id-b.id)[0];
   // The canonical address writer requires a complete form. Fill omitted
   // inputs from the selected existing location, not from empty defaults.
   const payload={
    address:old?.address??"",city:old?.city??"",district:old?.district??"",
    region:old?.region??"",countryCode:old?.countryCode??"SK",
    ...Object.fromEntries(Object.entries(location).map(([k,v])=>[k,v??(k==="countryCode"?"SK":"")]))
   };
   if(old){if(Object.entries(payload).some(([k,v])=>v!==(old as unknown as Record<string,unknown>)[k]))combined={expected:old,payload:{...payload,role:old.role,label:old.label,isPrimary:old.isPrimary,sortOrder:old.sortOrder}};}
   else if(Object.entries(payload).some(([k,v])=>k==="countryCode"?v!=="SK":Boolean(v)))combined={expected:null,payload:{...payload,role:"SITE",label:"",isPrimary:true,sortOrder:0}};
  }
  preserveMedia(patch,before,"imageUrl","imageKey");
  const input={...organizationAdminInputFromCandidate(before),...patch};
  required(await updateOrganizationFromAdmin(id,input,actor,before.updatedAt,db,new Date(),false,false,combined));
  return;
 }
 if(agenda==="lost-found"){
  const before=required(await getAdminDogReport(id,db));
  const patch=patchFor(updates);
  if(Object.hasOwn(patch,"type")&&patch.type!==before.type){
   await assertAdminDogReportTypeChangeKeepsDuplicateInvariant(id,String(patch.type));
  }
  if(Object.hasOwn(patch,"source")&&patch.source!==before.source&&(before.source===LOST_FOUND_PUBLIC_SOURCE||patch.source===LOST_FOUND_PUBLIC_SOURCE))throw Error("PROTECTED_REPORT_SOURCE");
  preserveMedia(patch,before,"mainImage","mainImageKey");
  if(Object.hasOwn(patch,"breedId")&&patch.breedId===null&&before.breedId!==null)patch.breed="";
  const {duplicateOfId:_duplicate,duplicateReason:_reason,...existing}=before;
  await updateAdminDogReport(id,{...existing,...patch},actor,before.updatedAt);
  return;
 }
 throw Error("V4_UNKNOWN_AGENDA:"+agenda);
}

async function writeDirectory(db:D1Database,id:number,changes:Change[],mark:DiagnosticMark){
 const meta=changes.filter(x=>{
  const table=x.mapping.field.sql.table,key=x.mapping.field.adminKey;
  return table==="directory_profile_public_facts"||table==="directory_profile_opening_hours"||(table==="directory_profile_extra_fields"&&key!=="trainerServicesText");
 });
 const relations=changes.filter(x=>x.mapping.field.adminKey?.startsWith("relations."));
 const filters=changes.filter(x=>x.mapping.field.adminKey?.startsWith("filter."));
 const base=changes.filter(x=>!meta.includes(x)&&!relations.includes(x)&&!filters.includes(x));
 if(base.length){
  mark("read_directory_for_write");
  const before=required(await getManagedDirectoryProfileById(id,db));
  if(before.status==="archived")throw Error("ARCHIVED_PROFILE");
  mark("assemble_directory_input");
  const patch=patchFor(base);
  preserveMedia(patch,before,"imageUrl","imageKey");
  const payload={...before,...patch,seo:{...before.seo,...(patch.seo as object??{})}};
  if(!Object.hasOwn(patch,"galleryUrls")||JSON.stringify((patch.galleryUrls as unknown[]??[]).map(absolute))===JSON.stringify((before.galleryUrls??[]).map(absolute)))delete payload.galleryUrls;
  if(!Object.hasOwn(patch,"additionalCategories"))delete payload.additionalCategories;
  const addressKeys=["region","district","city","address","postalCode","street","houseNumber"];
  if(addressKeys.some(k=>Object.hasOwn(patch,k)&&patch[k]!== (before as unknown as Record<string,unknown>)[k]))Object.assign(payload,{clearServiceAddressConfirmation:true});
  mark("call_directory_update");
  required(await updateManagedDirectoryProfile(id,payload,actor,before,db,{expectedUpdatedAt:before.updatedAt,markDiagnosticPhase:mark}));
 }
 if(filters.length){
  mark("write_directory_filters",filters.length===1?filters[0].mapping.adminFieldId:undefined);
  const before=required(await getManagedDirectoryProfileById(id,db));
  const values=Object.fromEntries(filters.map(x=>[required(x.mapping.field.adminKey).slice(7),x.value]));
  await saveDirectoryCategoryFilters(db,id,before.category,values,actor);
 }
 for(const change of meta){
  mark("write_directory_metadata",change.mapping.adminFieldId);
  const before=required(await getManagedDirectoryProfileById(id,db));
  const row=change.mapping.field.sql.rowKey as {field_key?:string}|undefined;
  const field=change.mapping.field.adminKey==="openingHours"?"Ordinačné hodiny":required(row?.field_key);
  await saveDirectoryPublicMetadataField({database:db,profileId:id,category:before.category,field,value:String(change.value??""),actor});
 }
 if(relations.length){
  mark("write_directory_relations",relations.length===1?relations[0].mapping.adminFieldId:undefined);
  const before=required(await getManagedDirectoryProfileById(id,db));
  const selected=required(await getBreederRelationSelection(db,id));
  const patch=patchFor(relations).relations as {breedIds?:number[];clubIds?:number[]};
  await saveBreederRelationSelection(db,id,{breedIds:patch.breedIds??selected.breedIds,clubIds:patch.clubIds??selected.clubIds},actor,{expectedRevision:before.updatedAt});
 }
}

/** Existing creator columns allow recovery if a native create committed
 * before Notion received its identity. No duplicate profile on webhook retry. */
export async function createAdminProfileFromNotion(db:D1Database,agenda:string,pageId:string,updates:Change[],expectedId?:number){
 if(!Object.hasOwn(roots,agenda)||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(pageId))throw Error("V4_INVALID_CREATE_IDENTITY");
 const owner="notion-v4+"+pageId.toLowerCase()+"@psipedia.sk";
 const table=(roots as Record<string,string>)[agenda];
 const lookup=agenda==="lost-found"?"SELECT report_id AS id FROM lost_found_dog_private_details WHERE created_by=? LIMIT 2":"SELECT id FROM "+table+" WHERE created_by=? LIMIT 2";
 const prior=(await db.prepare(lookup).bind(owner).all<{id:number}>()).results??[];
 if(prior.length>1)throw Error("V4_DUPLICATE_INBOUND_CREATION");
 if(expectedId!==undefined&&prior[0]?.id!==expectedId)throw Error("V4_EXISTING_IDENTITY_CLEARED");
 if(prior.length===1){
  const kind=agenda==="other-help"?"help":agenda;
  if(await db.prepare("SELECT 1 FROM admin_record_tombstones WHERE kind=? AND record_id=?").bind(kind,prior[0].id).first())throw Error("V4_PROFILE_DELETED");
  return prior[0].id;
 }
 // Only mapped base input; category-specific metadata, services, locations
 // and controlled breed fields are subsequently saved by the same Admin
 // writers as any other V4 profile update.
 const payload=patchFor(updates.filter(x=>!x.mapping.field.optionId));
 const label=String(payload.name??payload.title??payload.dogName??"profil");
 const prefix=label.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,45).replace(/-$/,"")||"profil";
 const slug=prefix+"-"+pageId.replaceAll("-","").toLowerCase();
 delete payload.controlled;
 delete payload.filter;
 delete payload.relations;
 delete payload.location;
 delete payload.status;
 let created:{id:number}|null|undefined;
 if(agenda==="directory"){
  created=await createManagedDirectoryProfile({...payload,slug,status:"draft"} as Parameters<typeof createManagedDirectoryProfile>[0],owner,db);
 }else if(agenda==="breeds"){
  if (Object.hasOwn(payload, "gallery")) payload.gallery = mergeBreedGallery(payload.gallery);
  created=await createManagedBreed({...payload,slug,status:"draft"} as Parameters<typeof createManagedBreed>[0],owner);
 }else if(agenda==="events"){
  created=await createManagedEvent({...payload,slug,status:"draft"} as Parameters<typeof createManagedEvent>[0],owner,db);
 }else if(agenda==="adoptions"){
  if(payload.birthDate)delete payload.approximateAgeMonths;
  created=await createAdoptionFromAdmin({...payload,slug,status:"DRAFT"} as Parameters<typeof createAdoptionFromAdmin>[0],owner,db);
 }else if(agenda==="lost-found"){
  if(payload.source===LOST_FOUND_PUBLIC_SOURCE)throw Error("PROTECTED_REPORT_SOURCE");
  created=await createAdminDogReport({...payload,slug,status:"DRAFT"} as Parameters<typeof createAdminDogReport>[0],owner,db);
 }else if(agenda==="organizations"){
  created=await createOrganizationFromAdmin({...payload,slug},owner,db);
 }else if(agenda==="other-help"){
  if(["adopcia","utulky","stratene-a-najdene"].includes(String(payload.category)))throw Error("WRONG_HELP_DOMAIN");
  created=await createManagedHelpCase({...payload,slug,status:"draft"} as Parameters<typeof createManagedHelpCase>[0],owner,db);
 }else if(agenda==="eshops"){
  created=await createManagedEshop({...payload,slug,status:"draft"} as Parameters<typeof createManagedEshop>[0],owner,db);
 }
 const id=required(created).id;
 if(!Number.isSafeInteger(id)||id<1)throw Error("V4_ADMIN_CREATION_FAILED");
 return id;
}
