import { canonicalAdmin } from "./notion-profile-v4-values.mjs";

export const roots=Object.freeze({directory:"directory_profiles",breeds:"managed_breeds",events:"managed_events",adoptions:"adoption_dogs","lost-found":"lost_found_dog_reports",organizations:"help_organizations","other-help":"help_cases",eshops:"managed_eshops"});
const owners=Object.freeze({...Object.fromEntries(Object.values(roots).map(t=>[t,"id"])),breed_public_facts:"breed_id",breed_editorial_text:"breed_id",breed_fci_standard:"breed_id",directory_profile_seo:"profile_id",directory_profile_additional_categories:"profile_id",directory_profile_service_texts:"profile_id",directory_profile_extra_fields:"profile_id",directory_profile_qualifications:"profile_id",directory_profile_opening_hours:"profile_id",directory_profile_filter_values:"profile_id",directory_profile_public_facts:"profile_id",service_profile_option_choices:"profile_id",directory_profile_media:"profile_id",organization_locations:"organization_id",breed_directory_relations:"profile_id",directory_breeder_club_relations:"station_profile_id"});
const lists=new Set(["directory_profile_additional_categories","directory_profile_service_texts","directory_profile_qualifications","directory_profile_media","breed_directory_relations","directory_breeder_club_relations"]);
const ordered=new Set(["directory_profile_service_texts","directory_profile_qualifications","directory_profile_media"]);
const keyed=new Set(["directory_profile_extra_fields","directory_profile_filter_values","directory_profile_public_facts","directory_profile_opening_hours","service_profile_option_choices"]);
const stamps=new Set(["directory_profile_seo","directory_profile_extra_fields","directory_profile_filter_values","directory_profile_public_facts","directory_profile_opening_hours","directory_profile_additional_categories","directory_profile_service_texts","directory_profile_qualifications","directory_profile_media"]);
const imageKeys={ "directory.imageUrl":"image_key","events.imageUrl":"image_key","breeds.imageUrl":"image_key","organizations.imageUrl":"image_key","other-help.imageUrl":"image_key","lost-found.mainImage":"main_image_key","eshops.logoUrl":"logo_key"};
const idn=s=>{if(typeof s!=="string"||!/^[_a-z][_a-z0-9]*$/i.test(s))throw Error("INVALID_SQL_IDENTIFIER");return '"'+s+'"';};
const check=(v,code)=>{if(!v)throw Error(code);};
const has=(x,k)=>Object.hasOwn(x,k);
const valueOrNull=(v)=>v===undefined?null:v;
function whereFor(m,id){
 const s=m.field.sql,owner=owners[s.table];check(owner,"UNMAPPED_SQL_OWNER");
 const pairs=[[owner,id]];
 if(s.rowKey&&!Array.isArray(s.rowKey))for(const [k,v] of Object.entries(s.rowKey))if(k!==owner)pairs.push([k,v]);
 return pairs;
}
function where(pairs){return pairs.map(([k])=>idn(k)+"=?").join(" AND ");}
function selectRows(m,rows,id){
 const s=m.field.sql;
 let found=rows.filter(r=>whereFor(m,id).every(([k,v])=>r[k]===v));
 if(s.table==="organization_locations")found=found.sort((a,b)=>Number(b.role==="SITE")-Number(a.role==="SITE")||b.is_primary-a.is_primary||a.sort_order-b.sort_order||a.id-b.id).slice(0,1);
 if(ordered.has(s.table))found=found.sort((a,b)=>a.item_order-b.item_order);
 return found;
}
function readValue(m,rows,id){
 const s=m.field.sql,found=selectRows(m,rows,id);
 if(lists.has(s.table)){
  if(s.table==="directory_profile_media")return found.map(r=>r.image_url|| (r.image_key?"/media/"+r.image_key:null));
  return found.map(r=>r[s.column]);
 }
 check(found.length<=1,"AMBIGUOUS_SQL_FIELD");
 let v=found[0]?.[s.column];
 if(s.jsonPath&&v!==null&&v!==undefined){
  const obj=typeof v==="string"?JSON.parse(v):v;check(obj&&typeof obj==="object"&&!Array.isArray(obj),"INVALID_SQL_JSON");
  v=obj[s.jsonPath];
 }
 if(v===undefined||v===null){
  if(m.actualType==="checkbox")return s.jsonPath?false:0;
  if(m.field.empty?.sqlRows===0&&lists.has(s.table))return [];
  return null;
 }
 return v;
}
/** Select each table once, by the audited owner key. No legacy JSON/profile projection. */
export async function readProfileValues(db,agenda,id,fields){
 check(Number.isSafeInteger(id)&&id>0&&roots[agenda],"INVALID_PROFILE");
 const tables=[...new Set([roots[agenda],...fields.map(m=>m.field.sql.table)])];
 const statements=tables.map(t=>{check(owners[t],"UNMAPPED_SQL_OWNER");return db.prepare("SELECT * FROM "+idn(t)+" WHERE "+idn(owners[t])+"=?").bind(id);});
 const result=await db.batch(statements);
 const rows=new Map(tables.map((t,i)=>[t,result[i].results??[]]));
 const root=rows.get(roots[agenda])[0];check(root,"PROFILE_NOT_FOUND");
 check(agenda!=="other-help"||!["adopcia","utulky","stratene-a-najdene"].includes(root.category),"WRONG_HELP_DOMAIN");
 const values={};
 for(const m of fields)values[m.adminFieldId]=readValue(m,rows.get(m.field.sql.table),id);
 return {values,rows,root};
}
function insert(db,table,values,keys,updates){
 const columns=Object.keys(values);
 const sql="INSERT INTO "+idn(table)+" ("+columns.map(idn).join(",")+") VALUES ("+columns.map(()=>"?").join(",")+")"+(keys?.length?" ON CONFLICT ("+keys.map(idn).join(",")+") "+(updates?.length?"DO UPDATE SET "+updates.map(k=>idn(k)+"=excluded."+idn(k)).join(","):"DO NOTHING"):"");
 return db.prepare(sql).bind(...columns.map(k=>values[k]));
}
function remove(db,table,pairs){return db.prepare("DELETE FROM "+idn(table)+" WHERE "+where(pairs)).bind(...pairs.map(x=>x[1]));}
export function validateProfileField(m,v){
 const f=m.field,fmt=f.format??"";
 if(v===null){check(f.empty?.allowed!==false,"REQUIRED_FIELD:"+m.adminFieldId);return v;}
 canonicalAdmin(m,v,{defaultHelpActionLabel:()=>"Pomôcť",helpCategory:"zbierky"});
 if(typeof v==="string"){
  if(f.empty?.allowed===false)check(v.trim().length>0,"REQUIRED_FIELD");
  if(/\btrim/i.test(fmt))v=v.trim();
  if(/collapse whitespace/i.test(fmt))v=v.replace(/\s+/g," ");
  if(/lower-case/i.test(fmt))v=v.toLowerCase();
  if(m.adminFieldId==="directory.trainerServicesText"||m.field.sql.table==="directory_profile_extra_fields"||m.field.sql.table==="directory_profile_public_facts")check(v.length<=2000,"TEXT_TOO_LONG:"+m.adminFieldId);
  const max=fmt.match(/(?:max(?:imum)?\s+|<=\s*|truncat(?:e|ed) to\s+|1[–-])(\d[\d_]*)(?!\d)/i);
  if(max&&m.actualType!=="number"){
   const n=Number(max[1].replaceAll("_",""));
   if(/truncat/i.test(fmt))v=v.slice(0,n);else check(v.length<=n,"TEXT_TOO_LONG:"+m.adminFieldId);
  }
  if(m.adminFieldId==="adoptions.name")check(v.length<=180,"TEXT_TOO_LONG:"+m.adminFieldId);
  if(/email regex|valid email/i.test(fmt)&&v)check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),"INVALID_EMAIL");
  if(/phone validation/i.test(fmt)&&v)check(/^[+\d\s()./-]{3,80}$/.test(v),"INVALID_PHONE");
  if((m.actualType==="url"||/HTTP\(S\)|HTTPS/.test(fmt))&&v){
   if(m.adminFieldId.endsWith(".canonicalUrl")){
    const url=new URL(v,"https://psipedia.sk");check(url.origin==="https://psipedia.sk","INVALID_CANONICAL_URL");v=url.origin+url.pathname;
   }else{const url=new URL(v,"https://psipedia.sk");check(["http:","https:"].includes(url.protocol)&&!url.username&&!url.password&&(!/^HTTPS\b/.test(fmt)||url.protocol==="https:"),"INVALID_URL");const internal=/^\/(media|images)\//.test(v);
    check(/^https?:\/\//i.test(v)||internal&&/\/media\//.test(fmt),"INVALID_URL");
    if(/normalized URL|HTTP\(S\) normalized/i.test(fmt)&&!internal)v=url.toString();}
  }
  if(m.adminFieldId==="organizations.location.countryCode"){v=v.toUpperCase();check(/^[A-Z]{2}$/.test(v),"INVALID_COUNTRY");}
  if(/FCI measurement validation/.test(fmt)&&v)check(/\d/.test(v),"INVALID_FCI_MEASUREMENT");
 }
 if(Array.isArray(v)){
  if(m.field.adminType==="text_list")v=v.map(x=>typeof x==="string"?x.trim():x).filter(Boolean);
  if(/^breeds\.(healthRisks|goodFor|consider)$/.test(m.adminFieldId))check(v.every(x=>typeof x==="string"&&x.length<=2000),"LIST_ITEM_TOO_LONG");
  if(m.actualType==="relation")check(v.length<=40,"TOO_MANY_RELATIONS");
  const limit=m.adminFieldId==="directory.gallery"?6:m.adminFieldId==="adoptions.gallery"?20:m.adminFieldId==="lost-found.gallery"?8:m.adminFieldId==="eshops.focusTags"?12:/breeds\.(healthRisks|goodFor|consider)$/.test(m.adminFieldId)?30:null;
  if(limit)check(v.length<=limit,"LIST_TOO_LONG");
  if(m.adminFieldId.endsWith(".gallery"))check(new Set(v).size===v.length,"DUPLICATE_IMAGE");
  if(m.adminFieldId==="eshops.focusTags")check(v.every(x=>typeof x==="string"&&x.trim()&&x.length<=40)&&new Set(v.map(x=>x.toLowerCase())).size===v.length,"INVALID_FOCUS_TAGS");
 }
 return v;
}
/** Validate cross-field invariants on the current record plus just the incoming delta.
 * Reject inconsistent changes rather than implicitly changing another mapped field. */
function validateCandidate(agenda,root,updates,values){
 check(String(root.status??"").toLowerCase()!=="archived","ARCHIVED_PROFILE");
 const next={...root},changed=new Set();
 for(const {mapping:m,value} of updates){const s=m.field.sql;if(s.table===roots[agenda]&&!s.jsonPath){next[s.column]=value;changed.add(s.column);}}
 const touched=(...keys)=>keys.some(k=>changed.has(k));
 if(agenda==="events"&&touched("start_date","end_date"))check(!next.end_date||!next.start_date||next.end_date>=next.start_date,"END_BEFORE_START");
 if(agenda==="adoptions"&&touched("birth_date","approximate_age_months"))check(!next.birth_date||next.approximate_age_months==null,"AGE_DATE_CONFLICT");
 if(agenda==="lost-found"){
  if(touched("public_latitude","public_longitude"))check((next.public_latitude==null)===(next.public_longitude==null),"COORDINATE_PAIR_REQUIRED");
  if(touched("breed_unknown","breed_id"))check(!next.breed_unknown||next.breed_id==null,"UNKNOWN_BREED_CONFLICT");
  if(touched("type"))check(!root.duplicate_of_id,"DUPLICATE_TYPE_CHANGE_UNSUPPORTED");
  if(touched("source"))check(root.source!=="PUBLIC_SUBMISSION"&&next.source!=="PUBLIC_SUBMISSION","PROTECTED_REPORT_SOURCE");
 }
 if(agenda==="other-help"&&touched("goal_amount","raised_amount"))check(next.goal_amount==null||next.raised_amount==null||next.raised_amount<=10*next.goal_amount,"INVALID_FUNDRAISING_AMOUNTS");
 if(agenda==="breeds"&&String(root.status).toLowerCase()==="published")for(const {mapping:m,value} of updates)if(m.field.empty?.condition?.startsWith("draft combined edit")||m.adminFieldId==="breeds.controlled.fciGroupSelect")check(value!==0&&value!==null,"PUBLISHED_BREED_VALUE_REQUIRED");
 if(agenda==="directory"){
  const secondary=updates.find(x=>x.mapping.adminFieldId==="directory.additionalCategories")?.value??values["directory.additionalCategories"]??[];
  check(!secondary.includes(next.category),"PRIMARY_CATEGORY_DUPLICATE");
 }
 return next;
}
export async function writeProfileFields(db,agenda,id,fields,updates,{actor="notion-v4@psipedia.sk",now=new Date().toISOString(),definitions=[]}={}){
 if(!updates.length)return;
 const allowed=new Map(fields.map(m=>[m.adminFieldId,m]));
 const seen=new Set();
 // Do not accept arbitrary column names or mappings from a caller.
 const clean=updates.map(x=>{const m=allowed.get(x.mapping.adminFieldId);check(m===x.mapping&&!seen.has(m.adminFieldId),"UNSCOPED_OR_DUPLICATE_FIELD");seen.add(m.adminFieldId);return {mapping:m,value:validateProfileField(m,x.value)};});
 const snap=await readProfileValues(db,agenda,id,fields),next=validateCandidate(agenda,snap.root,clean,snap.values);
 const statements=[],root=roots[agenda],derived={};
 const addStamp=(table,obj)=>{if(stamps.has(table)){obj.updated_at=now;obj.updated_by=actor;}return obj;};
 for(const {mapping:m,value:v} of clean){
  const s=m.field.sql,t=s.table,col=s.column,pairs=whereFor(m,id),base=Object.fromEntries(pairs);
  if(m.actualType==="relation"){
   const target=m.adminFieldId.endsWith("organizationId")?"help_organizations":m.adminFieldId.endsWith("clubIds")?"directory_profiles":"managed_breeds";
   const ids=Array.isArray(v)?v:v==null?[]:[v];
   if(t==="breed_directory_relations"||t==="directory_breeder_club_relations"){
    check(["chovatelske-stanice","chovatelske-kluby"].includes(next.category),"INVALID_BREEDER_CATEGORY");
    if(t==="directory_breeder_club_relations")check(next.category==="chovatelske-stanice"||!ids.length,"INVALID_CLUB_RELATION_OWNER");
   }
   for(const targetId of ids){
    const row=await db.prepare("SELECT * FROM "+idn(target)+" WHERE id=?").bind(targetId).first();
    check(row&&String(row.status).toLowerCase()!=="archived","INVALID_RELATION_TARGET");
    if(m.adminFieldId==="lost-found.breedId"||t==="breed_directory_relations")check(String(row.status).toLowerCase()==="published","BREED_NOT_PUBLISHED");
    if(t==="directory_breeder_club_relations")check(row.category==="chovatelske-kluby"&&["draft","published"].includes(row.status),"INVALID_CLUB_RELATION_TARGET");
    if(m.adminFieldId==="adoptions.breedId")derived.breed_name=row.name;
    if(m.adminFieldId==="lost-found.breedId")derived.breed=row.name;
    if(m.adminFieldId==="adoptions.organizationId"){derived.organization_name=row.name;derived.organization_slug=row.slug;}
   }
   if(v===null&&m.adminFieldId==="adoptions.organizationId"){derived.organization_name="";derived.organization_slug=null;}
   if(v===null&&m.adminFieldId==="adoptions.breedId")derived.breed_name="";
   if(v===null&&m.adminFieldId==="lost-found.breedId")derived.breed="";
  }
  if(t===root){
   let val=typeof v==="boolean"&&!s.jsonPath?Number(v):v;
   if(col.endsWith("_json")&&!s.jsonPath)val=typeof v==="string"?JSON.stringify(JSON.parse(v)):JSON.stringify(v??[]);
   let expr="?",params=[val],extra="";
   if(s.jsonPath){
    check(/^[A-Za-z0-9_]+$/.test(s.jsonPath),"INVALID_JSON_PATH");
    expr="json_set(COALESCE("+idn(col)+",'{}'),?,json(?))";params=["$."+s.jsonPath,JSON.stringify(v)];
   }
   if(imageKeys[m.adminFieldId]&&has(snap.root,imageKeys[m.adminFieldId]))extra=", "+idn(imageKeys[m.adminFieldId])+"=NULL";
   // Only the changed column (or JSON member) and technical media pointer.
   statements.push(db.prepare("UPDATE "+idn(t)+" SET "+idn(col)+"="+expr+extra+" WHERE id=?").bind(...params,id));
  }else if(t==="service_profile_option_choices"){
   const def=definitions.find(d=>d.id===m.field.optionId);
   const cats=[next.category,...(clean.find(x=>x.mapping.adminFieldId==="directory.additionalCategories")?.value??snap.values["directory.additionalCategories"]??[])];
   check(def&&(def.status??"ACTIVE")==="ACTIVE"&&def.categories?.some(c=>cats.includes(c)),"INACTIVE_OR_INELIGIBLE_SERVICE");
   if(v===null){
    // Reuse the existing reset audit shape required by the 0134 delete trigger.
    statements.push(db.prepare("INSERT INTO service_catalog_admin_change_audit (entity_type,operation,option_id,profile_id,actor,occurred_at,prior_version,prior_json) SELECT 'choice','RESET',option_id,profile_id,?,?,version,json_object('choice',choice) FROM service_profile_option_choices WHERE profile_id=? AND option_id=?").bind(actor,now,id,m.field.optionId));
    statements.push(remove(db,t,pairs));
   }else{
    check(v==="yes"||v==="no","INVALID_SERVICE_CHOICE");
    statements.push(db.prepare("INSERT INTO service_profile_option_choices (profile_id,option_id,choice,version,created_at,updated_at,created_by,updated_by) VALUES (?,?,?,(SELECT COALESCE(MAX(COALESCE(next_version,prior_version)),0)+1 FROM service_catalog_admin_change_audit WHERE entity_type='choice' AND profile_id=? AND option_id=?),?,?,?,?) ON CONFLICT(profile_id,option_id) DO UPDATE SET choice=excluded.choice,version=service_profile_option_choices.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE choice<>excluded.choice").bind(id,m.field.optionId,v,id,m.field.optionId,now,now,actor,actor));
   }
  }else if(lists.has(t)){
   const existing=selectRows(m,snap.rows.get(t),id);
   // Preserve the gallery metadata for the same URL even when its position changes.
   const oldMedia=new Map(t==="directory_profile_media"?existing.map(r=>[canonicalAdmin(m,[r.image_url||"/media/"+r.image_key])[0],r]):[]);
   statements.push(remove(db,t,pairs));
   for(const [i,item] of (v??[]).entries()){
    const obj={...base,[col]:item};
    if(ordered.has(t))obj.item_order=i;
    if(t==="directory_profile_media"){const old=oldMedia.get(item);obj.image_url=old?.image_url??item;obj.image_key=old?.image_key??null;obj.alt_text=old?.alt_text??"";obj.attribution_text=old?.attribution_text??"";}
    if(t==="breed_directory_relations"||t==="directory_breeder_club_relations"){obj.created_at=now;obj.created_by=actor;}
    if(t==="breed_directory_relations"){obj.relation_type=next.category==="chovatelske-kluby"?"breed-club":"breeding-station";obj.source="manual";}
    statements.push(insert(db,t,addStamp(t,obj)));
   }
  }else if(t==="organization_locations"){
   const row=selectRows(m,snap.rows.get(t),id)[0];
   // Location creation is not implicit; use the existing location editor first.
   check(row,"ORGANIZATION_LOCATION_MISSING");
   statements.push(db.prepare("UPDATE organization_locations SET "+idn(col)+"=? WHERE id=? AND organization_id=?").bind(v,row.id,id));
  }else{
   check(keyed.has(t)||["breed_public_facts","breed_editorial_text","breed_fci_standard","directory_profile_seo"].includes(t),"UNSUPPORTED_SQL_FIELD_OWNER");
   if((t==="directory_profile_filter_values"&&v===null)||(t==="directory_profile_opening_hours"&&!v)){statements.push(remove(db,t,pairs));continue;}
   const obj={...base,[col]:Array.isArray(v)?JSON.stringify(v):typeof v==="boolean"?Number(v):v};
   if(t==="directory_profile_extra_fields"){obj.value_kind="text";obj.number_value=null;}
   if(t==="directory_profile_filter_values")obj.category="veterinari";
   addStamp(t,obj);
   statements.push(insert(db,t,obj,Object.keys(base),Object.keys(obj).filter(k=>!has(base,k))));
  }
 }
 if(clean.some(x=>x.mapping.adminFieldId==="lost-found.breedUnknown")&&next.breed_unknown)derived.breed="";
 // Search indexes are derived, not independent editorial fields. Build them
 // only when one of their source fields changed.
 const searchColumns={
  directory:["name","excerpt","description","city","district","region","address","postal_code","street","house_number"],
  breeds:["name","official_fci_name","origin","group_name","fci_section"],
  adoptions:["name","breed_name","color","region","district","city","organization_name","short_description","temperament"],
  "lost-found":["type","dog_name","breed","color","short_description","description","distinguishing_marks","region","district","city","location_description","source"]
 }[agenda];
 const searchLists=agenda==="directory"?["directory.services","directory.qualifications"]:[];
 if(has(snap.root,"search_text")&&searchColumns&&clean.some(({mapping:m})=>searchColumns.includes(m.field.sql.column)||searchLists.includes(m.adminFieldId)||m.actualType==="relation"&&m.field.sql.table===root)){
  const values={...next,...derived};
  const parts=searchColumns.map(c=>values[c]);
  for(const key of searchLists){const list=clean.find(x=>x.mapping.adminFieldId===key)?.value??snap.values[key]??[];if(Array.isArray(list))parts.push(...list);}
  let search=parts.filter(v=>v!=null).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if(agenda==="directory")search=search.replace(/[^a-z0-9]+/g," ");
  derived.search_text=search.replace(/\s+/g," ").trim();
  // Protect derived indexes against a concurrent root save, using the existing
  // revision, in the same D1 batch as the scoped content writes.
  statements.unshift(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM "+idn(root)+" WHERE id=? AND updated_at IS ?) THEN 1 ELSE json_extract('V4_CONCURRENT_PROFILE_EDIT','statements.push(db.prepare("UPDATE "+idn(root)+" SET "+idn(col)+"=? WHERE id=?").bind(value,id));
 // The profile editor's ordinary revision must observe scoped Notion edits.
 // No application-level lock or full-profile replacement is introduced.
 if(clean.every(x=>x.mapping.field.optionId)){await db.batch(statements);return;}
 const revision=has(snap.root,"updated_by")?",updated_by=?":"";
 statements.push(db.prepare("UPDATE "+idn(root)+" SET updated_at=CASE WHEN updated_at>=? THEN COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ',updated_at,'+0.001 seconds'),?) ELSE ? END"+revision+" WHERE id=?").bind(now,now,now,...(revision?[actor]:[]),id));
 await db.batch(statements);
}
) END AS verified").bind(id,snap.root.updated_at));
 }
 for(const [col,value] of Object.entries(derived))if(has(snap.root,col))statements.push(db.prepare("UPDATE "+idn(root)+" SET "+idn(col)+"=? WHERE id=?").bind(value,id));
 // The profile editor's ordinary revision must observe scoped Notion edits.
 // No application-level lock or full-profile replacement is introduced.
 if(clean.every(x=>x.mapping.field.optionId)){await db.batch(statements);return;}
 const revision=has(snap.root,"updated_by")?",updated_by=?":"";
 statements.push(db.prepare("UPDATE "+idn(root)+" SET updated_at=CASE WHEN updated_at>=? THEN COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ',updated_at,'+0.001 seconds'),?) ELSE ? END"+revision+" WHERE id=?").bind(now,now,now,...(revision?[actor]:[]),id));
 await db.batch(statements);
}
