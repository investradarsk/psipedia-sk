import { buildProfileContract, serviceBindings, reconcileServiceColumns, dynamicServiceMapping, canonicalAdmin, notionToAdmin } from "./notion-profile-v4-values.mjs";
import { propertyId, profileProperty, pushProfile, pullProfile, encodeAdminProfileProperty } from "./notion-profile-v4-sync.mjs";
import { hasNewerAdminSave, readProfileValues } from "./notion-profile-v4-d1.mjs";

const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sameId=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.replaceAll("-","").toLowerCase()===b.replaceAll("-","").toLowerCase();
const check=(v,code)=>{if(!v)throw Error(code);};
const relationAgenda=m=>m.adminFieldId.endsWith("organizationId")?"organizations":m.adminFieldId.endsWith("clubIds")?"directory":"breeds";
const active=d=>d&&(d.status??"ACTIVE")==="ACTIVE";
const asPropertyArray=s=>Object.entries(s.properties??{}).map(([name,p])=>({...p,name}));
const ids=(x)=>Array.isArray(x)?x:x==null?[]:[x];
const fieldId=m=>m.adminFieldId;

// A complete, verified receipt may safely narrow independent edits. Do not
// infer scope from a partial/legacy receipt or from unknown property IDs.
// Keep category, publication, relation and other coupled changes
// on the existing full-profile path until their partial writer is verified.
const independentKeys=new Set([
 "excerpt","description","shortDescription","intro","history","character",
 "training","exercise","needs","coat","health","healthRisks","goodFor","consider",
 "practicalInfo","temperament","healthNotes","specialNeeds","adoptionRequirements",
 "distinguishingMarks","collarDescription","locationDescription","contactNote",
 "controlled.heightMinCm","controlled.heightMaxCm",
 "controlled.weightMinKg","controlled.weightMaxKg",
 "controlled.lifespanMinYears","controlled.lifespanMaxYears",
 "controlled.originCountries","controlled.coatTypes","controlled.useTypes",
 "location.address","location.city","location.district","location.region","location.countryCode",
]);
const independentEventKeys = new Set(["city", "venue", "organizer", "admissionFee"]);
function independentReceiptFields(fields,event){
 const supplied=event.data?.updated_properties;
 if(event.type!=="page.properties_updated"||event.completeProperties!==true||
    !Array.isArray(supplied)||!supplied.length||
    supplied.some(id=>typeof id!=="string"||!id.length))return undefined;
 let touched;
 try{touched=new Set(supplied.map(propertyId));}catch{return undefined;}
 const selected=fields.filter(m=>touched.has(propertyId(m.notionPropertyId)));
 if(selected.length!==touched.size||!selected.every(m=>{
  const key=m.field.adminKey??"";
  return independentKeys.has(key)||
    (m.agenda === "events" && independentEventKeys.has(key)) ||
    (m.agenda==="breeds"&&key.startsWith("fciStandard.")&&m.actualType==="rich_text")||
    (m.agenda==="breeds"&&key.startsWith("editorial.")&&m.actualType==="rich_text");
 }))return undefined;
 return selected;
}

/** Existing verified field/identity artifacts, no newly guessed field mapping. */
export function createV4Runtime({db,request,catalog,mapping,snapshot,loadDefinitions,defaultHelpActionLabel,writeAdminFields,identityRegistry,createAdminProfile}){
 const contract=buildProfileContract(catalog,mapping,snapshot);
 const sources=Object.fromEntries(snapshot.agendas.map(a=>[a.agenda==="help"?"other-help":a.agenda,{source:a.dataSourceId,identity:a.identityPropertyId}]));
 const seed=serviceBindings(contract),directorySource=sources.directory.source;
 const pagePath=id=>"/pages/"+encodeURIComponent(id);
 const sourcePath="/data_sources/"+directorySource;
 const readPage=async id=>{check(uuid.test(id),"INVALID_NOTION_PAGE_ID");return request(pagePath(id));};
 const getSchema=async()=>asPropertyArray(await request(sourcePath));
 async function loadBindings(){
  const rows=(await db.prepare("SELECT service_id,property_id FROM notion_profile_v4_service_columns").all()).results??[];
  return rows.map(r=>({serviceId:r.service_id,propertyId:r.property_id}));
 }
 const schemaPort={
  loadBindings,
  readProperties:getSchema,
  async saveBinding(b){
   await db.prepare("INSERT INTO notion_profile_v4_service_columns(service_id,property_id) VALUES (?,?) ON CONFLICT(service_id) DO NOTHING").bind(b.serviceId,b.propertyId).run();
   const r=await db.prepare("SELECT property_id FROM notion_profile_v4_service_columns WHERE service_id=?").bind(b.serviceId).first();
   check(r&&propertyId(r.property_id)===propertyId(b.propertyId),"SERVICE_BINDING_NOT_PERSISTED");
  },
  async createProperty(name,schema){
   // Notion enforces unique property names. Never adopt an unrelated column by name.
   const before=await getSchema();
   check(!before.some(p=>p.name===name),"SERVICE_COLUMN_NAME_COLLISION");
   const result=await request(sourcePath,"PATCH",{properties:{[name]:schema}});
   const property=asPropertyArray(result).find(p=>p.name===name);
   check(property&&!before.some(p=>propertyId(p.id)===propertyId(property.id)),"SERVICE_COLUMN_CREATE_UNCONFIRMED");
   return property;
  },
  async renameProperty(id,name){
   const result=await request(sourcePath,"PATCH",{properties:{[id]:{name}}});
   return asPropertyArray(result).find(p=>propertyId(p.id)===propertyId(id));
  }
 };
 async function syncCatalog(){return reconcileServiceColumns(await loadDefinitions(),seed,schemaPort);}
 async function fieldsFor(agenda){
  let fields=contract.filter(m=>m.agenda===agenda),definitions=[];
  if(agenda==="directory"){
   definitions=await loadDefinitions();
   const byId=new Map(definitions.map(d=>[d.id,d]));
   fields=fields.filter(m=>!m.field.optionId||active(byId.get(m.field.optionId))).map(m=>m.field.optionId?{...m,field:{...m.field,categories:byId.get(m.field.optionId).categories}}:m);
   const known=new Set(seed.map(b=>b.serviceId)),saved=(await loadBindings()).filter(b=>!known.has(b.serviceId)&&active(byId.get(b.serviceId)));
   if(saved.length){
    const props=await getSchema();
    for(const b of saved){
     const prop=props.find(p=>propertyId(p.id)===propertyId(b.propertyId));
     check(prop,"SERVICE_COLUMN_MISSING");
     fields.push(dynamicServiceMapping(byId.get(b.serviceId),b,prop,catalog,directorySource));
    }
   }
  }
  return {fields,definitions};
 }
 function identityValue(page,agenda){
  const s=sources[agenda];
  check(page&&uuid.test(page.id)&&page.parent?.type==="data_source_id"&&sameId(page.parent.data_source_id,s.source)&&!page.archived&&!page.in_trash,"NOTION_PAGE_SOURCE_MISMATCH");
  const p=profileProperty(page,{notionPropertyId:s.identity,adminFieldId:"identity"});
  check(p.type==="rich_text"&&Array.isArray(p.rich_text),"NOTION_IDENTITY_TYPE");
  const raw=p.rich_text.map(t=>t.plain_text??t.text?.content??"").join("");
  return raw;
 }
 function verifyPage(page,agenda,id){
  const raw=identityValue(page,agenda),profileId=Number(raw);
  check(/^[1-9]\d*$/.test(raw)&&Number.isSafeInteger(profileId)&&(id===undefined||id===profileId),"NOTION_PROFILE_ID_MISMATCH");
  return profileId;
 }
 async function findPageFor(agenda,id,allowUnwrittenIdentity=false){
  const s=sources[agenda];check(s&&Number.isSafeInteger(id)&&id>0,"INVALID_PROFILE_ID");
  const r=await request("/data_sources/"+s.source+"/query","POST",{page_size:2,filter:{property:s.identity,rich_text:{equals:String(id)}}});
  check(Array.isArray(r.results)&&r.results.length<=1&&!r.has_more,"NOTION_IDENTITY_NOT_UNIQUE_OR_MISSING");
  const bound=await identityRegistry?.byProfile(agenda,id);
  if(!r.results.length){
   // A registered page that disappears is not permission to create another.
   if(bound&&!allowUnwrittenIdentity)throw Error("V4_LINKED_PAGE_UNAVAILABLE");
   return null;
  }
  verifyPage(r.results[0],agenda,id);
  if(identityRegistry)await identityRegistry.link(agenda,id,r.results[0].id);
  return r.results[0];
 }
 async function pageFor(agenda,id){
  const page=await findPageFor(agenda,id);
  check(page,"NOTION_IDENTITY_NOT_UNIQUE_OR_MISSING");return page;
 }
 // Resolve only exact, source-verified identity. The existing Admin
 // lifecycle tombstone persists this target before trashing anything.
 async function findNotionTarget(agenda,id){
  const bound=await identityRegistry?.byProfile(agenda,id);
  if(bound)return {pageId:bound.notion_page_id,sourceId:sources[agenda].source,v4:true};
  const page=await findPageFor(agenda,id);
  return page?{pageId:page.id,sourceId:sources[agenda].source,v4:true}:null;
 }
 function relationContext(helpCategory){
  const byPage=new Map(),byAdmin=new Map();
  function store(agenda,page,id){byPage.set(agenda+":"+page.toLowerCase(),id);byAdmin.set(agenda+":"+id,page);}
  return {
   ctx:{helpCategory,defaultHelpActionLabel,
    idToPage:(agenda,id)=>byAdmin.get(agenda+":"+id),
    pageToId:(agenda,page)=>byPage.get(agenda+":"+page.toLowerCase())},
   async prepareAdmin(m,value){
    const agenda=relationAgenda(m);
    for(const id of ids(value)){
     if(byAdmin.has(agenda+":"+id))continue;
     const page=await pageFor(agenda,id);store(agenda,page.id,id);
    }
   },
   async prepareNotion(m,p){
    const agenda=relationAgenda(m);
    for(const r of p.relation??[]){
     if(byPage.has(agenda+":"+r.id.toLowerCase()))continue;
     const page=await readPage(r.id),id=verifyPage(page,agenda);
     store(agenda,page.id,id);
    }
   }
  };
 }
 async function fullProperty(page,m,p){
  // The page endpoint can truncate relations/rich text at 25 items.
  if(!p.has_more&&(!["title","rich_text"].includes(m.actualType)||p[m.actualType]?.length<25))return p;
  const path=pagePath(page.id)+"/properties/"+encodeURIComponent(propertyId(m.notionPropertyId));
  const values=[];let cursor,visited=new Set();
  do{
   const r=await request(path+"?page_size=100"+(cursor?"&start_cursor="+encodeURIComponent(cursor):""));
   check(r.object==="list"&&Array.isArray(r.results),"NOTION_PROPERTY_LIST_INVALID");
   for(const item of r.results){check(item.type===m.actualType&&Object.hasOwn(item,item.type),"NOTION_PROPERTY_ITEM_INVALID");values.push(item[item.type]);}
   if(!r.has_more)break;
   check(r.next_cursor&&!visited.has(r.next_cursor),"NOTION_PROPERTY_CURSOR_INVALID");
   cursor=r.next_cursor;visited.add(cursor);
  }while(true);
  return {...p,[m.actualType]:values,has_more:false};
 }
 function fieldPort(agenda,id,fields,definitions,relation,initialPage,mark=(_phase,_field)=>{}){
  let page=initialPage;
  return {
   async readProperty(_page,m){
    const p=await fullProperty(page,m,profileProperty(page,m));
    if(m.actualType==="relation")await relation.prepareNotion(m,p);
    return p;
   },
   async patchPage(_page,properties){
    await request(pagePath(page.id),"PATCH",{properties});
    page=await readPage(page.id);verifyPage(page,agenda,id);
   },
   async writeFields(updates){
    check(typeof writeAdminFields==="function","V4_ADMIN_WRITER_REQUIRED");
    return writeAdminFields(agenda,id,updates,mark);
   }
  };
 }
 async function snapshotAdmin(agenda,id){
  const {fields,definitions}=await fieldsFor(agenda);
  return {...await readProfileValues(db,agenda,id,fields),fields,definitions};
 }
 // Category-specific fields belong to the relevant Admin form only.
 function applicable(fields,agenda,category,additional=[]){
  if(agenda!=="directory")return fields;
  return fields.filter(m=>{
   const f=m.field;
   if(f.optionId)return f.categories?.some(c=>c===category||additional.includes(c));
   if(f.category)return f.category===category;
   if(f.categories)return f.categories.includes(category);
   return true;
  });
 }
 /** @param {string} agenda @param {number} id @param {boolean} [allowCreate] @param {(started:boolean)=>Promise<void>} [markCreate] */
 async function pushAdmin(agenda,id,allowCreate=false,markCreate){
  const snap=await snapshotAdmin(agenda,id);
  const fields=applicable(snap.fields,agenda,snap.root.category,snap.values["directory.additionalCategories"]);
  let page=await findPageFor(agenda,id);
  const relation=relationContext(snap.root.category);
  for(const m of fields)if(m.actualType==="relation")await relation.prepareAdmin(m,canonicalAdmin(m,snap.values[fieldId(m)],relation.ctx));
  if(!page){
   check(allowCreate&&identityRegistry,"NOTION_IDENTITY_NOT_UNIQUE_OR_MISSING");
   // Outbound creation is invoked only by the durable inbox's serialized
   // Admin-create job. Each attempt rechecks the exact numeric identity.
   const s = sources[agenda], properties = {};
   for (const m of fields) {
    const encoded = encodeAdminProfileProperty(m, snap.values[fieldId(m)], relation.ctx);
    if (encoded) properties[m.notionPropertyId] = encoded;
   }
   if(agenda==="lost-found"){
    // The title is derived only on creation; dogName remains the mapped field.
    const titleProperty=snapshot.agendas.find(a=>a.agenda===agenda)?.properties.find(p=>p.mappingDisposition==="required_derived_title"&&p.notionApiType==="title")?.notionApiPropertyId;
    check(titleProperty,"NOTION_LOST_FOUND_TITLE_MAPPING_MISSING");
    const title=snap.values["lost-found.dogName"]?.trim()||(snap.values["lost-found.type"]==="FOUND"?"Nájdený pes":"Stratený pes");
    properties[titleProperty]={title:[{text:{content:title}}]};
   }
   properties[s.identity]={rich_text:[{text:{content:String(id)}}]};
   // Persist the attempt before POST. An ambiguous timeout or 5xx must only
   // reconcile by exact ID on retry, not risk a second remote creation.
   if(markCreate)await markCreate(true);
   let created;
   try{created=await request("/pages","POST",{parent:{type:"data_source_id",data_source_id:s.source},properties});}
   catch(error){
    if(markCreate&&error instanceof Error&&/^Notion API (400|401|403|404|429):/.test(error.message))await markCreate(false);
    throw error;
   }
   verifyPage(created,agenda,id);
   await identityRegistry.link(agenda,id,created.id);
   page=await readPage(created.id);verifyPage(page,agenda,id);
  }
  return pushProfile({fields,adminValues:snap.values,page,port:fieldPort(agenda,id,fields,snap.definitions,relation,page),ctx:relation.ctx});
 }
 /** @param {{id:string,parent?:{data_source_id?:string}}} page @param {{type?:string,timestamp?:string,completeProperties?:true,data?:{updated_properties?:string[]}}} event @param {(phase:string,field?:string,context?:{agenda:string,profileId?:number})=>void} [diagnose] @param {string[]} [choiceProperties] */
 async function pullNotion(page,event,diagnose=(_phase,_field,_context)=>{},choiceProperties){
  const agenda=Object.keys(sources).find(a=>sameId(page.parent?.data_source_id,sources[a].source));
  if(!agenda)return null;
  let profileId;
  const mark=(phase,field)=>diagnose(phase,field,{agenda,profileId});
  mark("notion_identity",undefined);
  if(!["page.created","page.properties_updated"].includes(event.type))return {ignored:true};
  const raw=identityValue(page,agenda);
  if(raw===""){
   check(identityRegistry&&typeof createAdminProfile==="function","V4_CREATION_NOT_CONFIGURED");
   // The inbox serializes Notion events per page. Never treat a removed or
   // edited numeric identity as a new record.
   const bound=await identityRegistry.byPage(page.id);
   if(bound)check(bound.agenda===agenda,"V4_IDENTITY_LINK_CONFLICT");
   mark("load_mapping",undefined);
   const schema=await fieldsFor(agenda),relation=relationContext(undefined);
   const read=async m=>{
    mark("read_property",m.adminFieldId);
    const p=await fullProperty(page,m,profileProperty(page,m));
    if(m.actualType==="relation")await relation.prepareNotion(m,p);
    mark("decode_property",m.adminFieldId);
    return notionToAdmin(m,p,relation.ctx);
   };
   const value=key=>read(schema.fields.find(m=>fieldId(m)===key));
   if(agenda==="other-help")relation.ctx.helpCategory=await value("other-help.category");
   const fields=agenda==="directory"?applicable(schema.fields,agenda,await value("directory.category"),await value("directory.additionalCategories")):schema.fields;
   const updates=[];
   for(const m of fields)updates.push({mapping:m,value:await read(m)});
   mark("admin_create",undefined);
   const id=await createAdminProfile(agenda,page.id,updates,bound?.profile_id);
   profileId=id;
   mark("read_admin",undefined);
   const snap=await snapshotAdmin(agenda,id);
   // Save all decoded fields through the same validated profile writers.
   const result=await pullProfile({fields,page,port:fieldPort(agenda,id,fields,schema.definitions,relation,page,mark),ctx:relation.ctx,adminValues:snap.values,mark});
   mark("link_created_profile",undefined);
   const duplicate=await findPageFor(agenda,id,true);
   if(duplicate)check(sameId(duplicate.id,page.id),"V4_IDENTITY_LINK_CONFLICT");
   await identityRegistry.link(agenda,id,page.id);
   const fresh=await readPage(page.id),current=identityValue(fresh,agenda);
   check(current===""||current===String(id),"NOTION_PROFILE_ID_MISMATCH");
   if(current==="")await request(pagePath(page.id),"PATCH",{properties:{[sources[agenda].identity]:{rich_text:[{text:{content:String(id)}}]}}});
   verifyPage(await readPage(page.id),agenda,id);
   return {...result,created:id};
  }
  if(event.type==="page.created")return {ignored:true};
  const id=verifyPage(page,agenda);
  profileId=id;
  mark("read_admin",undefined);
  const snap=await snapshotAdmin(agenda,id);
  mark("verify_notion_link",undefined);
  const readStartedAt=Date.now();
  const owner=await pageFor(agenda,id);check(sameId(owner.id,page.id),"NOTION_IDENTITY_MISMATCH");
  page=owner;
  const relation=relationContext(snap.root.category);
  const port=fieldPort(agenda,id,snap.fields,snap.definitions,relation,page,mark);
  const get=async key=>{
   const m=snap.fields.find(f=>fieldId(f)===key);
   mark("read_property",key);
   const property=await port.readProperty(page,m);
   mark("decode_property",key);
   return notionToAdmin(m,property,relation.ctx);
  };
  const scoped=independentReceiptFields(snap.fields,event);
  if(agenda==="other-help")relation.ctx.helpCategory=scoped?snap.values["other-help.category"]:await get("other-help.category");
  let fields=scoped??snap.fields;
  if(agenda==="directory"){
   if(choiceProperties?.length){
    // The signed receipt identifies only canonical choices. Use current Admin
    // categories so an unrelated stale Notion category cannot change scope.
    const touched=new Set(choiceProperties.map(propertyId));
    fields=applicable(fields,agenda,snap.root.category,snap.values["directory.additionalCategories"])
      .filter(m=>m.field.optionId&&touched.has(propertyId(m.notionPropertyId)));
   }else if(scoped)fields=applicable(fields,agenda,snap.root.category,snap.values["directory.additionalCategories"]);
   else fields=applicable(fields,agenda,await get("directory.category"),await get("directory.additionalCategories"));
  }
  let includeDecodedField;
  if (agenda === "breeds") {
   // Older Notion pages have blank/legacy gallery text while the Admin
   // already owns their images. Only a signed receipt that names this
   // property can overwrite the existing collection on a linked breed.
   const gallery = fields.find(m => fieldId(m) === "breeds.gallery");
   const supplied = event.data?.updated_properties;
   const changed = event.completeProperties && Array.isArray(supplied) ? supplied : undefined;
   if (snap.root.status === "published") {
    const signedFields = new Set((changed ?? []).map(propertyId));
    includeDecodedField=(m,value)=>{
     // The mapped rating's zero is the draft-only blank sentinel. An
     // unrelated full-profile pull must not turn it into a deliberate edit.
     if (!(m.actualType === "number" && m.field.empty?.condition?.startsWith("draft combined edit") && value === 0)) return true;
     if (signedFields.has(propertyId(m.notionPropertyId))) {
      mark("validate_breed_rating",m.adminFieldId);
      throw Error("BREED_DRAFT_REQUIRED_RATINGS");
     }
     return false;
    };
   }
   if (gallery) {
    const touchesGallery = changed?.some(id => id === gallery.notionPropertyId ||
      id === propertyId(gallery.notionPropertyId));
    if (!touchesGallery) fields = fields.filter(m => m !== gallery);
    else if (changed?.length === 1) fields = [gallery];
   }
  }
  // This is a Notion-originated save, not an Admin-originated save. Do
  // not mirror it back: an outbound failure must never turn a committed
  // inbound write into a replay of an unrelated outbound operation.
  // Check after reading Notion. An outbound patch that completed during this
  // read can also leave the fetched page older than the current Admin save.
  const shouldDefer = () => hasNewerAdminSave(db, agenda, id, event.timestamp, readStartedAt);
  // Choice and gallery receipts narrow the write outside independentReceiptFields.
  // Verify only the submitted mappings, including an explicit empty gallery.
  const verifyWrite =
    scoped || (agenda === "directory" && choiceProperties?.length) ||
    (fields.length === 1 && fieldId(fields[0]) === "breeds.gallery");
  const readAdminAfterWrite = verifyWrite
    ? async (mappings) => (await readProfileValues(db, agenda, id, mappings)).values
    : undefined;
  return pullProfile({fields,page,port,ctx:relation.ctx,adminValues:snap.values,mark,shouldDefer,includeDecodedField,readAdminAfterWrite});
 }
 return {snapshotAdmin,pushAdmin,pullNotion,syncCatalog,fieldsFor,findNotionTarget,hasSource:id=>Object.values(sources).some(s=>sameId(s.source,id))};
}
