// V4 step 2: pure field codecs and service-column planning. No I/O, triggers, or production writes.
// D1 inputs are extracted logical field values (JSON lists may also be serialized strings).
function invariant(ok, message){if(!ok)throw new Error(message);}

function propertyKey(id){return decodeURIComponent(id);}

export function buildProfileContract(catalog, mapping, snapshot){
 const fields=new Map(catalog.fields.map(f=>[f.id,f]));
 const props=new Map(snapshot.agendas.flatMap(a=>a.properties.map(p=>[a.dataSourceId+":"+propertyKey(p.notionApiPropertyId),p])));
 const ids=new Set(), destinations=new Set();
 const base=mapping.canonicalMappings.find(m=>m.adminFieldId==="directory.category").options;
 return mapping.canonicalMappings.map(m=>{
   const f=fields.get(m.adminFieldId), key=m.dataSourceId+":"+propertyKey(m.notionPropertyId);
   invariant(f&&!ids.has(m.adminFieldId)&&!destinations.has(key)&&m.actualType===m.expectedType,"INVALID_FIELD_MAPPING:"+m.adminFieldId);
   ids.add(m.adminFieldId);destinations.add(key);
   let options=m.options;
   if(!options&&["select","multi_select"].includes(m.actualType)){
     const p=props.get(key);
     invariant(p?.options?.length,"MISSING_OPTION_SCHEMA:"+m.adminFieldId);
     options=p.options.map(o=>{
       let v=o.name;
       if(m.adminFieldId==="directory.additionalCategories")v=base.find(b=>b.name===o.name)?.value;
       else if(f.optionLabels)v=Object.keys(f.optionLabels).find(k=>f.optionLabels[k]===o.name);
       else if(f.options?.includes(true))v=o.name==="Áno"?true:o.name==="Nie"?false:o.name==="Nezistené"?null:undefined;
       invariant(f.options?.includes(v),"UNMAPPED_OPTION:"+m.adminFieldId+":"+o.name);
       return {id:o.notionApiOptionId,name:o.name,value:v};
     });
   }
   return {...m,options,field:f};
 });
}

function isService(m){return m.field.sql.table==="service_profile_option_choices";}

function isGallery(m){return m.adminFieldId.endsWith(".gallery");}

function isList(m){return isGallery(m)||m.field.adminType==="text_list"||m.actualType==="multi_select"||m.actualType==="relation"&&m.field.empty?.sqlRows===0;}

function isBlank(v){return v===null||v==="";}

function arrayValue(v){if(v===null||v==="")return [];const a=typeof v==="string"?JSON.parse(v):v;invariant(Array.isArray(a),"EXPECTED_ARRAY");return a;}

function normalizeText(v){invariant(typeof v==="string","EXPECTED_TEXT");return v.replace(/\r\n?/g,"\n");}

function absoluteImage(v,origin="https://psipedia.sk"){
 invariant(typeof v==="string","INVALID_IMAGE_URL");
 if(/^\/(?:media|images)\//.test(v))return origin.replace(/\/$/,"")+v;
 invariant(/^https?:\/\/[^/\s?#]+(?:[/?#][^\s]*)?$/i.test(v),"INVALID_IMAGE_URL");
 return v;
}

// Breed galleries accept URL lines, matching the native editor's 30 x 700 limits.
export function breedGalleryUrl(value, origin = "https://psipedia.sk") {
  invariant(typeof value === "string", "V4_INVALID_BREED_GALLERY_URL");
  const input = value.trim();
  const url = input.startsWith("/migrated-media/")
    ? origin.replace(/\/$/, "") + input
    : absoluteImage(input, origin);
  let parsed;
  try { parsed = new URL(url); }
  catch { throw Error("V4_INVALID_BREED_GALLERY_URL"); }
  invariant(!parsed.username && !parsed.password &&
    url.length <= 700 && !/[\s\u0000-\u001f\u007f]/.test(url), "V4_INVALID_BREED_GALLERY_URL");
  return parsed.href;
}

function validDate(v,datetime){
 invariant(typeof v==="string","INVALID_DATE");
 if(datetime){invariant(/T/.test(v)&&/(?:Z|[+-]\d\d:\d\d)$/i.test(v)&&Number.isFinite(Date.parse(v)),"INVALID_DATETIME");return new Date(v).toISOString();}
 invariant(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,"INVALID_DATE");return v;
}

function numeric(m,v){
 invariant(typeof v==="number"&&Number.isFinite(v),"INVALID_NUMBER");
 const id=m.adminFieldId;
 const ranges={"adoptions.approximateAgeMonths":[0,360,true],"adoptions.weight":[0,500,false],"lost-found.publicLatitude":[-90,90,false],"lost-found.publicLongitude":[-180,180,false],"other-help.goalAmount":[0,100000000,true],"other-help.raisedAmount":[0,100000000,true],"breeds.fciNumber":[1,Number.MAX_SAFE_INTEGER,true]};
 if(m.field.empty?.condition?.startsWith("draft combined edit"))ranges[id]=[1,5,true];
 const r=ranges[id];
 invariant(!r||(v>=r[0]&&v<=r[1]&&(!r[2]||Number.isSafeInteger(v))),"NUMBER_OUT_OF_RANGE:"+id);
 return id==="adoptions.weight"?Math.round(v*10)/10:v;
}

function selectAdmin(m,v){
 if(m.options?.some(o=>typeof o.value==="boolean")&&(v===0||v===1))v=!!v;
 if(m.field.sql.type==="integer"&&typeof v==="number"&&m.options?.some(o=>o.value===String(v)))v=String(v);
 invariant(m.options?.some(o=>Object.is(o.value,v)),"INVALID_SELECT:"+m.adminFieldId);
 return v;
}

function optionByValue(m,v){const o=m.options?.find(o=>Object.is(o.value,v));invariant(o,"UNKNOWN_ADMIN_OPTION:"+m.adminFieldId);return o.id?{id:o.id}:{name:o.name};}

function optionFromNotion(m,v){const o=m.options?.find(o=>v?.id?o.id===v.id: o.name===v?.name);invariant(o&&(!v.name||o.name===v.name),"UNKNOWN_NOTION_OPTION:"+m.adminFieldId);return o.value;}

function positiveId(v){invariant(Number.isSafeInteger(v)&&v>0,"INVALID_PROFILE_ID");return v;}

export function canonicalAdmin(m,v,ctx={}){
 invariant(v!==undefined,"MISSING_FIELD_VALUE:"+m.adminFieldId);
 const t=m.actualType,f=m.field,e=f.empty??{};
 if(isService(m)){invariant(v===null||v==="yes"||v==="no","INVALID_SERVICE_CHOICE");return v;}
 if(isList(m)){
  let a=arrayValue(v);
  if(isGallery(m)){
    const urls=a.map(x=>typeof x==="string"?x:x?.url??x?.imageUrl??x?.image_url);
    if(m.adminFieldId==="breeds.gallery"){
      invariant(urls.length<=30,"V4_BREED_GALLERY_LIMIT");
      return urls.map(url=>breedGalleryUrl(url,ctx.origin));
    }
    return urls.map(url=>absoluteImage(url,ctx.origin));
  }
  if(t==="relation")return [...new Set(a.map(positiveId))].sort((a,b)=>a-b);
  if(t==="multi_select")return [...new Set(a.map(x=>selectAdmin(m,x)))].sort();
  return a.map(x=>normalizeText(x));
 }
 if(t==="checkbox"){invariant(v===true||v===false||v===0||v===1,"INVALID_BOOLEAN");return !!v;}
 if(isBlank(v)||((t==="number"||t==="select")&&v===0&&(e.condition?.startsWith("draft combined edit")||e.normalizedFallback===0))){
   if(t==="select"&&e.normalizedFallback!==undefined&&e.normalizedFallback!==0&&e.normalizedFallback!=="")return selectAdmin(m,e.normalizedFallback);
   if((t==="rich_text"||t==="title")&&typeof e.normalizedFallback==="string"&&e.normalizedFallback!==""){
    if(m.adminFieldId==="other-help.actionLabel"){const label=ctx.defaultHelpActionLabel?.(ctx.helpCategory);invariant(typeof label==="string"&&label.length>0,"MISSING_HELP_CATEGORY_DEFAULT");return label;}
    return e.normalizedFallback;
   }
   return null;
 }
 if(t==="select")return selectAdmin(m,v);
 if(t==="number")return numeric(m,v);
 if(t==="date")return validDate(v,f.adminType==="datetime");
 if(t==="relation")return positiveId(v);
 if(t==="url")return absoluteImage(v,ctx.origin);
 const s=normalizeText(v);
 if (f.adminType === "time") {
  const time = s.trim();
  if (!time) return null;
  invariant(/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(time), "INVALID_TIME:" + m.adminFieldId);
  return time.padStart(5, "0");
 }
 return s;
}

// Only the two existing event Markdown editors serialize inline formatting.
function usesAdminMarkdown(m){return m.adminFieldId==="events.description"||m.adminFieldId==="events.practicalInfo";}

function notionText(items,rich=false){
 invariant(Array.isArray(items),"INVALID_RICH_TEXT");
 return items.map(x=>{
  let s=x.text?.content??x.plain_text;
  invariant(typeof s==="string","INVALID_RICH_TEXT");
  if(!rich)return s;
  const a=x.annotations??{},href=x.text?.link?.url??x.href;
  // Same inline subset as the existing Admin event Markdown editor:
  // bold, italic and links. Ignore Notion-only visual annotations.
  if(a.bold)s="**"+s+"**";
  if(a.italic)s="*"+s+"*";
  if(href&&href!==s&&/^https?:\/\//i.test(href))s="["+s+"]("+href+")";
  return s;
 }).join("");
}

function textPayload(value,rich=false){
 const input=value??"";
 if(rich){
  const pattern=/\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const formatted=[];let end=0;
  for(const match of input.matchAll(pattern)){
   formatted.push(...textPayload(input.slice(end,match.index)));
   const values=match.slice(1,5),i=values.findIndex(v=>v!==undefined);
   const attrs=[{bold:true,italic:true},{bold:true},{italic:true},{}][i];
   formatted.push(...textPayload(values[i]).map(piece=>({...piece,annotations:attrs,text:{...piece.text,...(i===3?{link:{url:match[5]}}:{})}})));
   end=match.index+match[0].length;
  }
  formatted.push(...textPayload(input.slice(end)));
  if(formatted.length<=100&&notionText(formatted,true)===input)return formatted;
 }
 const chars=Array.from(input);const chunks=[];
 for(let i=0;i<chars.length;){let s="";while(i<chars.length&&s.length+chars[i].length<=2000)s+=chars[i++];chunks.push({type:"text",text:{content:s}});}
 invariant(chunks.length<=100,"NOTION_TEXT_LIMIT");
 return chunks;
}

function relationAgenda(m){return m.adminFieldId.endsWith("organizationId")?"organizations":m.adminFieldId.endsWith("clubIds")?"directory":"breeds";}

function decodeNotion(m,p,ctx={}){
 const t=m.actualType;
 invariant(p&&(!p.type||p.type===t)&&Object.hasOwn(p,t),"MISSING_OR_WRONG_NOTION_PROPERTY:"+m.adminFieldId);
 let v=p[t];
 if(t==="title"||t==="rich_text"){
   v=notionText(v,usesAdminMarkdown(m));
   if(isList(m))v=v===""?[]:v.split(/\r?\n/);
   if(m.adminFieldId==="breeds.gallery")v=v.map(line=>line.trim()).filter(Boolean);
 }else if(t==="select"){v=v===null?null:optionFromNotion(m,v);}
 else if(t==="multi_select"){invariant(Array.isArray(v),"INVALID_MULTI_SELECT");v=v.map(o=>optionFromNotion(m,o));}
 else if(t==="date"){invariant(!v?.end&&!v?.time_zone,"UNSUPPORTED_DATE_RANGE");v=v?.start??null;}
 else if(t==="relation"){
   invariant(!p.has_more&&Array.isArray(v),"INCOMPLETE_RELATION");
   const ids=v.map(x=>positiveId(ctx.pageToId?.(relationAgenda(m),x.id)));
   invariant(isList(m)||ids.length<=1,"SCALAR_RELATION_MULTIPLE_TARGETS");v=isList(m)?ids:ids[0]??null;
 }
 return canonicalAdmin(m,v,ctx);
}

export function encodeNotion(m,raw,ctx={}){
 const v=canonicalAdmin(m,raw,ctx),t=m.actualType;
 invariant(!(v===null&&m.field.empty?.allowed===false),"REQUIRED_FIELD:"+m.adminFieldId);
 if(t==="title"||t==="rich_text")return {[t]:textPayload(Array.isArray(v)?v.join("\n"):v,usesAdminMarkdown(m))};
 if(t==="select")return {select:v===null?null:optionByValue(m,v)};
 if(t==="multi_select")return {multi_select:v.map(x=>optionByValue(m,x))};
 if(t==="date")return {date:v===null?null:{start:v}};
 if(t==="relation"){
   const values=isList(m)?v:v===null?[]:[v];
   return {relation:values.map(id=>{const page=ctx.idToPage?.(relationAgenda(m),id);invariant(typeof page==="string"&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(page),"UNRESOLVED_PROFILE_ID");return {id:page};})};
 }
 return {[t]:v};
}

export function notionToAdmin(m,p,ctx={}){
 const v=decodeNotion(m,p,ctx),e=m.field.empty??{},s=m.field.sql;
 invariant(!(v===null&&e.allowed===false),"REQUIRED_FIELD:"+m.adminFieldId);
 if(isService(m))return v;
 if(v===null){
  if(Object.hasOwn(e,"sqlValue"))return e.sqlValue;
  if(Object.hasOwn(e,"jsonValue"))return e.jsonValue;
  if(Object.hasOwn(e,"normalizedFallback"))return e.normalizedFallback;
  return null;
 }
 if(m.actualType==="checkbox"||m.actualType==="select"&&typeof v==="boolean")return s.type==="integer"&&!s.jsonPath?Number(v):v;
 if(m.actualType==="select"&&s.type==="integer")return Number(v);
 // Lists are logical field values for the existing Admin input.
 return v;
}

export function equivalentProfileValue(m,admin,notion,ctx={}){return JSON.stringify(canonicalAdmin(m,admin,ctx))===JSON.stringify(decodeNotion(m,notion,ctx));}

export function serviceBindings(contract){return contract.filter(isService).map(m=>({serviceId:m.field.optionId,propertyId:m.notionPropertyId,name:m.name}));}

export function planServiceColumns(definitions,bindings,properties){
 const ids=new Set(),byService=new Map(),claimed=new Set(),byProperty=new Map();
 for(const p of properties){const k=propertyKey(p.id);invariant(!byProperty.has(k),"DUPLICATE_PROPERTY_ID");byProperty.set(k,p);}
 for(const b of bindings){const k=propertyKey(b.propertyId);invariant(!byService.has(b.serviceId)&&!claimed.has(k),"DUPLICATE_SERVICE_BINDING");byService.set(b.serviceId,b);claimed.add(k);}
 const plan=[];
 for(const d of definitions){
  invariant(typeof d.id==="string"&&d.id&&typeof d.label==="string"&&d.label.trim()&&!ids.has(d.id),"INVALID_SERVICE_DEFINITION");ids.add(d.id);
  const b=byService.get(d.id);
  if(d.status!==undefined&&d.status!=="ACTIVE"){plan.push({action:"paused",serviceId:d.id,propertyId:b?.propertyId??null});continue;}
  if(!b){
   invariant(!properties.some(p=>p.name===d.label)&&!plan.some(p=>p.action==="create"&&p.name===d.label),"SERVICE_COLUMN_NAME_COLLISION:"+d.id);
   plan.push({action:"create",serviceId:d.id,name:d.label,schema:{select:{options:[{name:"Áno"},{name:"Nie"}]}}});continue;
  }
  const p=byProperty.get(propertyKey(b.propertyId));
  invariant(p?.type==="select"&&p.select?.options?.length===2&&["Áno","Nie"].every(n=>p.select.options.some(o=>o.name===n)),"INVALID_SERVICE_COLUMN:"+d.id);
  if(p.name!==d.label){invariant(!properties.some(x=>propertyKey(x.id)!==propertyKey(b.propertyId)&&x.name===d.label),"SERVICE_COLUMN_NAME_COLLISION:"+d.id);plan.push({action:"rename",serviceId:d.id,propertyId:b.propertyId,name:d.label});}
  else plan.push({action:"keep",serviceId:d.id,propertyId:b.propertyId});
 }
 for(const b of bindings)if(!ids.has(b.serviceId))plan.push({action:"paused",serviceId:b.serviceId,propertyId:b.propertyId});
 return plan;
}

export function confirmedServiceBinding(action,property){
 invariant(action.action==="create"&&property?.id&&property.name===action.name&&property.type==="select"&&property.select?.options?.length===2&&["Áno","Nie"].every(n=>property.select.options.some(o=>o.name===n)),"UNCONFIRMED_SERVICE_COLUMN");
 return {serviceId:action.serviceId,propertyId:property.id,name:property.name};
}

export function serviceChoiceOperation(profileId,serviceId,value){
 positiveId(profileId);invariant(typeof serviceId==="string"&&serviceId&&[null,"yes","no"].includes(value),"INVALID_SERVICE_CHOICE");
 return {table:"service_profile_option_choices",profileId,optionId:serviceId,action:value===null?"delete":"upsert",choice:value};
}

/** Explicitly invoked adapter only; the caller owns persistence and Notion I/O.
 * Existing bindings are never deleted or matched by label. The persistent port
 * must save the returned property ID before further catalog operations.
 */
export async function reconcileServiceColumns(definitions,seedBindings,port){
 const saved=await port.loadBindings();
 const merged=new Map(seedBindings.map(b=>[b.serviceId,b]));
 for(const b of saved){
  const prior=merged.get(b.serviceId);
  invariant(!prior||propertyKey(prior.propertyId)===propertyKey(b.propertyId),"SERVICE_BINDING_CHANGED");
  merged.set(b.serviceId,b);
 }
 const bindings=[...merged.values()];
 const properties=await port.readProperties();
 const plan=planServiceColumns(definitions,bindings,properties);
 for(const action of plan){
  if(action.action==="create"){
   const property=await port.createProperty(action.name,action.schema);
   const binding=confirmedServiceBinding(action,property);
   invariant(!bindings.some(b=>propertyKey(b.propertyId)===propertyKey(binding.propertyId)),"DUPLICATE_SERVICE_BINDING");
   await port.saveBinding(binding);
   bindings.push(binding);
  }else if(action.action==="rename"){
   const property=await port.renameProperty(action.propertyId,action.name);
   invariant(property?.id&&propertyKey(property.id)===propertyKey(action.propertyId)&&property.name===action.name,"UNCONFIRMED_SERVICE_RENAME");
  }
 }
 return {plan,bindings};
}

/** Build a live codec for a new service using the existing catalog template.
 * Only active definitions participate; the column binding is by immutable ID.
 */
export function dynamicServiceMapping(definition,binding,property,catalog,dataSourceId){
 invariant(definition.id===binding.serviceId&&propertyKey(binding.propertyId)===propertyKey(property.id),"INVALID_SERVICE_BINDING");
 invariant(definition.status===undefined||definition.status==="ACTIVE","INACTIVE_SERVICE");
 invariant(property.type==="select"&&property.select?.options?.length===2&&["Áno","Nie"].every(n=>property.select.options.some(o=>o.name===n&&o.id)),"INVALID_SERVICE_COLUMN");
 const id="directory.serviceChoice."+definition.id;
 const template=catalog.dynamicProfileChoiceTemplate;
 const field={...template,id,agenda:"directory",optionId:definition.id,adminLabel:definition.label,sql:{...template.sql,rowKey:{profile_id:"current profile",option_id:definition.id}}};
 return {agenda:"directory",adminFieldId:id,dataSourceId,notionPropertyId:binding.propertyId,name:property.name,actualType:"select",expectedType:"select",field,options:property.select.options.map(o=>({id:o.id,name:o.name,value:o.name==="Áno"?"yes":"no"}))};
}
