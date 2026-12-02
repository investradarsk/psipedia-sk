import { buildProfileContract, serviceBindings, reconcileServiceColumns, dynamicServiceMapping, canonicalAdmin, notionToAdmin } from "./notion-profile-v4-values.mjs";
import { propertyId, profileProperty, changedAdminFields, pushProfileFields, pullProfileFields, seedObservedProfile } from "./notion-profile-v4-sync.mjs";
import { readProfileValues } from "./notion-profile-v4-d1.mjs";

const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const sameId=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.replaceAll("-","").toLowerCase()===b.replaceAll("-","").toLowerCase();
const check=(v,code)=>{if(!v)throw Error(code);};
const relationAgenda=m=>m.adminFieldId.endsWith("organizationId")?"organizations":m.adminFieldId.endsWith("clubIds")?"directory":"breeds";
const active=d=>d&&(d.status??"ACTIVE")==="ACTIVE";
const asPropertyArray=s=>Object.entries(s.properties??{}).map(([name,p])=>({...p,name}));
const ids=(x)=>Array.isArray(x)?x:x==null?[]:[x];
const fieldId=m=>m.adminFieldId;

/** Existing verified field/identity artifacts, no newly guessed field mapping. */
export function createV4Runtime({db,request,catalog,mapping,snapshot,loadDefinitions,defaultHelpActionLabel,writeAdminFields}){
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
   fields=fields.filter(m=>!m.field.optionId||active(byId.get(m.field.optionId)));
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
 function verifyPage(page,agenda,id){
  const s=sources[agenda];
  check(page&&uuid.test(page.id)&&page.parent?.type==="data_source_id"&&sameId(page.parent.data_source_id,s.source)&&!page.archived&&!page.in_trash,"NOTION_PAGE_SOURCE_MISMATCH");
  const p=profileProperty(page,{notionPropertyId:s.identity,adminFieldId:"identity"});
  check(p.type==="rich_text"&&Array.isArray(p.rich_text),"NOTION_IDENTITY_TYPE");
  const raw=p.rich_text.map(t=>t.plain_text??t.text?.content??"").join("");
  const profileId=Number(raw);
  check(/^[1-9]\d*$/.test(raw)&&Number.isSafeInteger(profileId)&&(id===undefined||id===profileId),"NOTION_PROFILE_ID_MISMATCH");
  return profileId;
 }
 async function pageFor(agenda,id){
  const s=sources[agenda];check(s&&Number.isSafeInteger(id)&&id>0,"INVALID_PROFILE_ID");
  const r=await request("/data_sources/"+s.source+"/query","POST",{page_size:2,filter:{property:s.identity,rich_text:{equals:String(id)}}});
  check(Array.isArray(r.results)&&r.results.length===1&&!r.has_more,"NOTION_IDENTITY_NOT_UNIQUE_OR_MISSING");
  verifyPage(r.results[0],agenda,id);return r.results[0];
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
 function fieldPort(agenda,id,fields,definitions,relation,initialPage){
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
   async loadObserved(pageId){
    const result=await db.prepare("SELECT property_id,value_hash FROM notion_profile_v4_observed WHERE page_id=?").bind(pageId).all();
    return Object.fromEntries((result.results??[]).map(r=>[r.property_id,r.value_hash]));
   },
   async saveObserved(pageId,id,hash){
    await db.prepare("INSERT INTO notion_profile_v4_observed(page_id,property_id,value_hash) VALUES (?,?,?) ON CONFLICT(page_id,property_id) DO UPDATE SET value_hash=excluded.value_hash WHERE value_hash<>excluded.value_hash").bind(pageId,propertyId(id),hash).run();
   },
   async writeFields(updates){
    check(typeof writeAdminFields==="function","V4_ADMIN_WRITER_REQUIRED");
    return writeAdminFields(agenda,id,updates);
   }
  };
 }
 async function snapshotAdmin(agenda,id){
  const {fields,definitions}=await fieldsFor(agenda);
  return {...await readProfileValues(db,agenda,id,fields),fields,definitions};
 }
 /** @param {string} agenda @param {number} id @param {any} before @param {Set<string>|null} [scope] */
 async function pushAdmin(agenda,id,before,scope=null){
  const {fields,definitions}=before;
  const after=await readProfileValues(db,agenda,id,fields);
  const relation=relationContext(after.root.category);
  const changed=changedAdminFields(fields,before.values,after.values,relation.ctx,scope);
  if(!changed.length)return {changed:0,written:0};
  const page=await pageFor(agenda,id);
  for(const m of changed)if(m.actualType==="relation")await relation.prepareAdmin(m,canonicalAdmin(m,after.values[fieldId(m)],relation.ctx));
  const port=fieldPort(agenda,id,fields,definitions,relation,page);
  return pushProfileFields({fields:changed,before:before.values,after:after.values,page,port,ctx:relation.ctx});
 }
 async function pullNotion(page,event){
  const agenda=Object.keys(sources).find(a=>sameId(page.parent?.data_source_id,sources[a].source));
  if(!agenda)return null;
  if(event.type!=="page.properties_updated")return {ignored:true};
  const id=verifyPage(page,agenda),{fields,definitions}=await fieldsFor(agenda);
  // An existing page with a verified canonical ID is the only supported identity.
  const owner=await pageFor(agenda,id);check(sameId(owner.id,page.id),"NOTION_IDENTITY_MISMATCH");
  page=owner;
  const snap=await readProfileValues(db,agenda,id,fields);
  const relation=relationContext(snap.root.category);
  if(agenda==="other-help"&&(event.data?.updated_properties??[]).some(p=>propertyId(p)===propertyId(fields.find(m=>fieldId(m)==="other-help.category").notionPropertyId))){
   const m=fields.find(m=>fieldId(m)==="other-help.category");
   relation.ctx.helpCategory=notionToAdmin(m,profileProperty(page,m));
  }
  const port=fieldPort(agenda,id,fields,definitions,relation,page);
  return pullProfileFields({fields,page,changedPropertyIds:event.data?.updated_properties,port,ctx:relation.ctx,adminValues:snap.values});
 }
 async function seedProfile(agenda,id){
  const snap=await snapshotAdmin(agenda,id),page=await pageFor(agenda,id),relation=relationContext(snap.root.category);
  return seedObservedProfile({fields:snap.fields,page,port:fieldPort(agenda,id,snap.fields,snap.definitions,relation,page),ctx:relation.ctx});
 }
 return {snapshotAdmin,pushAdmin,pullNotion,syncCatalog,seedProfile,fieldsFor,hasSource:id=>Object.values(sources).some(s=>sameId(s.source,id))};
}
