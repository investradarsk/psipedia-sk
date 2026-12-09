// Manual, one-time content import. No Notion writes or profile lifecycle operations.
import { readFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { reconcileStrict, scanMigrationIdentity } from './notion-profile-readonly-content-audit.mjs';

const read = path => JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
export const ROOTS=Object.freeze({
  directory:'directory_profiles',breeds:'managed_breeds',events:'managed_events',
  adoptions:'adoption_dogs','lost-found':'lost_found_dog_reports',
  organizations:'help_organizations','other-help':'help_cases',eshops:'managed_eshops'
});
const BREED_CHILDREN=new Set(['breed_public_facts','breed_editorial_text','breed_fci_standard']);
const DIR_CHILDREN=new Set(['directory_profile_seo','directory_profile_additional_categories',
  'directory_profile_service_texts','directory_profile_extra_fields','directory_profile_qualifications',
  'directory_profile_opening_hours','directory_profile_filter_values','directory_profile_public_facts',
  'service_profile_option_choices']);
const ACTOR='NOTION_ONE_TIME_CONTENT_IMPORT';
const PRESERVE_EMPTY_REQUIRED = new Set(['organizations.type', 'other-help.category']);
const own=(o,k)=>Object.hasOwn(o,k);
const norm=id=>decodeURIComponent(id);
const ident=s=>{if(typeof s!=='string'||!/^[a-z][a-z0-9_]*$/.test(s))throw Error('INVALID_SQL_IDENTIFIER');return '"'+s+'"';};
const blanks=v=>v===null||v===''||(Array.isArray(v)&&v.length===0);
const lines=v=>Array.isArray(v)?v:String(v??'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const textValue=p=>p.map(x=>x.plain_text??x.text?.content??'').join('');
const sqlValue=v=>JSON.stringify(v);
const extract="json_extract(?, '$')";
const stmt=(fields,sql,params)=>({fields,sql,params:params.map(x=>String(x))});
const fail=(code)=>{throw Error(code);};

export function excluded(m,f){
  const key=f.adminKey??m.adminFieldId;
  return m.actualType==='relation'||/^(relations\.|partner)/i.test(key)||
    /(?:image|gallery|logo|photo|thumbnail|picture|altText|attribution)/i.test(key)||
    /^(?:id|slug|status|publicationStatus|notionPageId|breedId|organizationId|breedUnknown)$/i.test(key)||
    /(?:^|_)(?:image|gallery|logo|photo|partner)(?:_|$)/i.test(f.sql.column);
}
export function loadContract(){
  const catalog=read('docs/notion-profile-field-catalog-v4.json');
  const final=read('docs/notion-profile-v4-step-4-mapping.json');
  const snapshot=read('docs/notion-profile-sync-v4-step-3-schema-snapshot.json');
  if(final.canonicalMappings.length!==472||new Set(final.canonicalMappings.map(x=>x.adminFieldId)).size!==472)
    fail('CANONICAL_MAPPING_COUNT');
  const byId=new Map(catalog.fields.map(f=>[f.id,f]));
  const agendas=Object.fromEntries(snapshot.agendas.map(a=>[a.agenda==='help'?'other-help':a.agenda,{...a,fields:[],excluded:[]}]));
  const categories=final.canonicalMappings.find(x=>x.adminFieldId==='directory.category').options;
  for(const m of final.canonicalMappings){
    const f=byId.get(m.adminFieldId),a=agendas[m.agenda];
    if(!f||!a||!f.productionSchemaVerified||a.dataSourceId!==m.dataSourceId||m.actualType!==m.expectedType)
      fail('MAPPING_MISMATCH '+m.adminFieldId);
    if(excluded(m,f)){a.excluded.push(m.adminFieldId);continue;}
    const table=f.sql.table;
    if(table!==ROOTS[m.agenda]&&!(m.agenda==='directory'&&DIR_CHILDREN.has(table))&&
      !(m.agenda==='breeds'&&BREED_CHILDREN.has(table))&&!(m.agenda==='organizations'&&table==='organization_locations'))
      fail('UNSUPPORTED_OWNER '+m.adminFieldId);
    ident(table);ident(f.sql.column);
    const previous=a.properties.find(p=>p.notionApiPropertyId&&norm(p.notionApiPropertyId)===norm(m.notionPropertyId));
    let options=m.options;
    if(!options&&['select','multi_select'].includes(m.actualType)){
      options=(previous?.options??[]).map(o=>{
        let v=o.name;
        if(m.adminFieldId==='directory.additionalCategories')v=categories.find(c=>c.name===o.name)?.value;
        else if(f.adminType==='tri_boolean')v=({'Áno':true,'Nie':false,'Nezistené':null,'Neoverené':null})[o.name];
        else if(f.optionLabels)v=Object.keys(f.optionLabels).find(k=>f.optionLabels[k]===o.name)??o.name;
        if(v===undefined||!f.options?.includes(v))fail('UNMAPPED_OPTION '+m.adminFieldId);
        return {id:o.notionApiOptionId,name:o.name,value:v};
      });
      if(!options.length)fail('OPTION_MAPPING_MISSING '+m.adminFieldId);
    }
    a.fields.push({...m,options,field:f});
  }
  if(Object.keys(agendas).length!==8||Object.keys(ROOTS).some(k=>!agendas[k]?.fields.length))fail('AGENDA_COUNT');
  return agendas;
}
function option(m,o){
  const v=m.options?.find(x=>x.id===o.id);
  if(!v||v.name!==o.name)fail('UNKNOWN_SELECT_OPTION');
  return v.value;
}
export function decode(m,p){
  if(!p||p.type!==m.actualType)fail('MISSING_OR_WRONG_NOTION_PROPERTY');
  const f=m.field,s=f.sql;
  let v;
  switch(p.type){
    case 'title':case 'rich_text':v=textValue(p[p.type]);break;
    case 'select':v=p.select===null?null:option(m,p.select);break;
    case 'multi_select':v=p.multi_select.map(o=>option(m,o));break;
    case 'checkbox':if(typeof p.checkbox!=='boolean')fail('INVALID_BOOLEAN');v=p.checkbox;break;
    case 'number':v=p.number;break;
    case 'url':v=p.url;break;
    case 'date':
      v=p.date?.start??null;
      if(v&&f.id==='lost-found.lastSeenDateTime'){
        if(!/T/.test(v)||!Number.isFinite(Date.parse(v)))fail('INVALID_DATETIME');
        v=new Date(v).toISOString();
      }else if(v){
        const date=v.slice(0,10);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
          new Date(date).toISOString().slice(0,10)!==date)fail('INVALID_DATE');
        v=date;
      }break;
    default:fail('UNSUPPORTED_NOTION_TYPE');
  }
  if(typeof v==='string')v=v.trim();
  if(s.table==='service_profile_option_choices'){
    if(v!==null&&!['yes','no'].includes(v))fail('INVALID_V3_CHOICE');
    return {value:v,empty:blanks(v)};
  }
  const empty=blanks(v);
  if(empty){
    if(f.empty?.allowed===false)fail('REQUIRED_VALUE_EMPTY');
    if(own(f.empty??{},'jsonValue'))v=f.empty.jsonValue;
    else if(own(f.empty??{},'sqlValue'))v=f.empty.sqlValue;
    else if(own(f.empty??{},'normalizedFallback')){
      v=f.empty.normalizedFallback;
      // The action label is editable text: blank clears it, not old content.
      if(f.id==='other-help.actionLabel')v='';
    }else if(f.empty?.sqlRows===0||f.empty?.apiNull==='delete row')v=null;
    else fail('MISSING_EMPTY_SEMANTICS');
  }
  if(s.jsonPath)return {value:v,empty};
  if(s.column.endsWith('_json')){
    if(!empty){
      let items=lines(v);
      if(f.id==='eshops.focusTags')items=[...new Map(items.flatMap(x=>x.split(/[,;]+/).map(s=>s.trim()).filter(Boolean)).map(s=>[s.toLowerCase(),s])).values()];
      if(f.id==='eshops.focusTags'&&(items.length>12||items.some(x=>x.length>40)))fail('INVALID_TAG_LIST');
      if(['breeds.healthRisks','breeds.goodFor','breeds.consider'].includes(f.id)&&(items.length>30||items.some(x=>x.length>2000)))fail('INVALID_TEXT_LIST');
      if(p.type==='multi_select'&&f.options)items=[...new Set(items)].sort((a,b)=>f.options.indexOf(a)-f.options.indexOf(b));
      v=JSON.stringify(items);
    }
    return {value:v,empty};
  }
  if(s.table==='directory_profile_additional_categories'||s.table==='directory_profile_service_texts'||s.table==='directory_profile_qualifications')
    return {value:empty?[]:lines(v),empty};
  if(v!==null&&(s.type==='integer'||s.type==='real')){
    if(typeof v==='boolean')v=v?1:0;
    else if(typeof v==='string'&&v!==''&&/^-?\d+(?:\.\d+)?$/.test(v))v=Number(v);
    if(typeof v!=='number'||!Number.isFinite(v)||(s.type==='integer'&&!Number.isSafeInteger(v)))fail('INVALID_SQL_NUMBER');
  }else if(v!==null&&s.type==='text'&&typeof v!=='string')fail('INVALID_SQL_TEXT');
  return {value:v,empty};
}
function fieldGroup(items){return items.map(x=>x.m.adminFieldId);}
function scalarUpdate(table,items,where,whereParams){
  const ordinary=items.filter(x=>!x.m.field.sql.jsonPath);
  const json=items.filter(x=>x.m.field.sql.jsonPath);
  const assignments=ordinary.map(x=>ident(x.m.field.sql.column)+'='+extract);
  const params=ordinary.map(x=>sqlValue(x.value));
  if(json.length){
    const col=ident(json[0].m.field.sql.column);
    if(json.some(x=>ident(x.m.field.sql.column)!==col))fail('JSON_OWNER_MISMATCH');
    // Update only the mapped JSON keys; notably ogImage stays untouched.
    assignments.push(col+'=json_set('+col+','+json.map(x=>{
      if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(x.m.field.sql.jsonPath))fail('INVALID_JSON_PATH');
      return "'$."+x.m.field.sql.jsonPath+"',json(?)";
    }).join(',')+')');
    params.push(...json.map(x=>sqlValue(x.value)));
  }
  return stmt(fieldGroup(items),'UPDATE '+ident(table)+' SET '+assignments.join(',')+' WHERE '+where,[...params,...whereParams]);
}
function upsert(table,keys,items,metadata={}){
  const cols=[...Object.keys(keys),...items.map(x=>x.m.field.sql.column),...Object.keys(metadata)];
  const vals=[...Object.values(keys),...items.map(x=>x.value),...Object.values(metadata)];
  const updates=cols.slice(Object.keys(keys).length);
  return stmt(fieldGroup(items),'INSERT INTO '+ident(table)+' ('+cols.map(ident).join(',')+') VALUES ('+
    vals.map(()=>extract).join(',')+') ON CONFLICT('+Object.keys(keys).map(ident).join(',')+
    ') DO UPDATE SET '+updates.map(x=>ident(x)+'=excluded.'+ident(x)).join(','),vals.map(sqlValue));
}
export function planProfile(agenda,id,properties,now){
  if(!Number.isSafeInteger(id)||id<=0)fail('INVALID_PROFILE_ID');
  const byProp=new Map(Object.values(properties).map(p=>[norm(p.id),p]));
  const groups=new Map(),errors=[];
  let written=0,cleared=0,preserved=0;
  for(const m of agenda.fields){
    try{
      const property = byProp.get(norm(m.notionPropertyId));
      if (PRESERVE_EMPTY_REQUIRED.has(m.adminFieldId) && m.actualType === 'select' &&
          m.field.sql.notNull === true && m.field.empty?.allowed === false &&
          property?.type === 'select' && property.select === null) {
        preserved++;
        continue;
      }
      const decoded=decode(m,property);
      // The retired category cannot be newly assigned by a bulk import.
      if (m.adminFieldId === 'other-help.category' && decoded.value === 'urgentne-pripady') {
        preserved++;
        continue;
      }
      if(decoded.empty)cleared++;else written++;
      const group=groups.get(m.field.sql.table)??[];
      group.push({m,...decoded});groups.set(m.field.sql.table,group);
    }catch(e){errors.push({field:m.adminFieldId,reason:e.message});}
  }
  // An absent/malformed property is never interpreted as an empty value.
  if(errors.length)return {id,errors,statements:[],written:0,cleared:0,preserved:0};
  const statements=[],meta={updated_at:now,updated_by:ACTOR};
  for(const [table,items] of groups){
    if(table===ROOTS[agenda.agenda==='help'?'other-help':agenda.agenda]){
      statements.push(scalarUpdate(table,items,'id=?',[id]));continue;
    }
    if(BREED_CHILDREN.has(table)||table==='directory_profile_seo'){
      statements.push(upsert(table,{[table==='directory_profile_seo'?'profile_id':'breed_id']:id},items,table==='directory_profile_seo'?meta:{}));continue;
    }
    if(table==='organization_locations'){
      const chosen="id=(SELECT id FROM organization_locations WHERE organization_id=? ORDER BY CASE WHEN role='SITE' THEN 0 ELSE 1 END,is_primary DESC,sort_order,id LIMIT 1)";
      statements.push(scalarUpdate(table,items,chosen,[id]));
      if(items.some(x=>!x.empty&&x.m.field.sql.column!=='country_code')){
        const cols=items.map(x=>x.m.field.sql.column);
        statements.push(stmt(fieldGroup(items),'INSERT INTO organization_locations (organization_id,is_primary,sort_order,'+cols.map(ident).join(',')+
          ') SELECT ?,1,0,'+cols.map(()=>extract).join(',')+' WHERE NOT EXISTS (SELECT 1 FROM organization_locations WHERE organization_id=?)',
          [id,...items.map(x=>sqlValue(x.value)),id]));
      }continue;
    }
    if(table==='service_profile_option_choices'){
      const clear=items.filter(x=>x.value===null),set=items.filter(x=>x.value!==null);
      if(clear.length)statements.push(stmt(fieldGroup(clear),'DELETE FROM service_profile_option_choices WHERE profile_id=? AND option_id IN (SELECT value FROM json_each(?))',
        [id,JSON.stringify(clear.map(x=>x.m.field.sql.rowKey.option_id))]));
      if(set.length)statements.push(stmt(fieldGroup(set),'INSERT INTO service_profile_option_choices (profile_id,option_id,choice,version,created_at,updated_at,created_by,updated_by) '+
        "SELECT ?,j.key,j.value,(SELECT COALESCE(MAX(COALESCE(next_version,prior_version)),0)+1 FROM service_catalog_admin_change_audit WHERE entity_type='choice' AND profile_id=? AND option_id=j.key),?,?,?,? FROM json_each(?) j WHERE 1 "+
        'ON CONFLICT(profile_id,option_id) DO UPDATE SET choice=excluded.choice,version=service_profile_option_choices.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE service_profile_option_choices.choice<>excluded.choice',
        [id,id,now,now,ACTOR,ACTOR,JSON.stringify(Object.fromEntries(set.map(x=>[x.m.field.sql.rowKey.option_id,x.value])))]));
      continue;
    }
    if(['directory_profile_additional_categories','directory_profile_service_texts','directory_profile_qualifications','directory_profile_opening_hours'].includes(table)){
      const x=items[0],col=ident(x.m.field.sql.column),isHours=table==='directory_profile_opening_hours',isCategory=table==='directory_profile_additional_categories';
      let v=isHours?(x.empty?[]:[x.value]):x.value;
      if(isCategory){
        const primary=groups.get('directory_profiles').find(y=>y.m.adminFieldId==='directory.category').value;
        v=[...new Set(v)].filter(y=>y!==primary);
      }
      statements.push(stmt(fieldGroup(items),'DELETE FROM '+ident(table)+' WHERE profile_id=?',[id]));
      if(v.length)statements.push(stmt(fieldGroup(items),'INSERT INTO '+ident(table)+' (profile_id,'+
        (isCategory?'':isHours?'day_of_week,':'item_order,')+col+',updated_at,updated_by) SELECT ?,'+
        (isCategory?'':isHours?'0,':'CAST(key AS INTEGER),')+'value,?,? FROM json_each(?)',[id,now,ACTOR,JSON.stringify(v)]));
      continue;
    }
    if(['directory_profile_public_facts','directory_profile_extra_fields','directory_profile_filter_values'].includes(table)){
      // A single scoped write per row-key group, never touching media keys.
      const keyCol=table==='directory_profile_filter_values'?'filter_id':'field_key';
      const rows=items.map(x=>({k:x.m.field.sql.rowKey[keyCol],v:x.value,c:x.m.field.category}));
      if(rows.some(x=>typeof x.k!=='string'))fail('INVALID_CHILD_KEY');
      if(table==='directory_profile_filter_values'){
        const empty=rows.filter(x=>x.v===null),set=rows.filter(x=>x.v!==null);
        if(empty.length)statements.push(stmt(fieldGroup(items),'DELETE FROM directory_profile_filter_values WHERE profile_id=? AND filter_id IN (SELECT value FROM json_each(?))',[id,JSON.stringify(empty.map(x=>x.k))]));
        if(set.length)statements.push(stmt(fieldGroup(items),"INSERT INTO directory_profile_filter_values (profile_id,filter_id,category,value_text,updated_at,updated_by) SELECT ?,json_extract(value,'$.k'),json_extract(value,'$.c'),json_extract(value,'$.v'),?,? FROM json_each(?) WHERE 1 ON CONFLICT(profile_id,filter_id) DO UPDATE SET category=excluded.category,value_text=excluded.value_text,updated_at=excluded.updated_at,updated_by=excluded.updated_by",[id,now,ACTOR,JSON.stringify(set)]));
      }else{
        const extra=table==='directory_profile_extra_fields',col=extra?'text_value':'value_text';
        statements.push(stmt(fieldGroup(items),'INSERT INTO '+ident(table)+' (profile_id,field_key,'+col+
          (extra?',value_kind,number_value':'')+",updated_at,updated_by) SELECT ?,json_extract(value,'$.k'),json_extract(value,'$.v')"+
          (extra?",'text',NULL":"")+",?,? FROM json_each(?) WHERE 1 ON CONFLICT(profile_id,field_key) DO UPDATE SET "+col+'=excluded.'+col+
          (extra?",value_kind='text',number_value=NULL":"")+',updated_at=excluded.updated_at,updated_by=excluded.updated_by',
          [id,now,ACTOR,JSON.stringify(rows)]));
      }continue;
    }
    fail('UNSUPPORTED_SQL_OWNER '+table);
  }
  return {id,errors,statements,written,cleared,preserved};
}
export function matchPages(pages,agenda,ids){
  const existing=new Set(ids),counts=new Map(),parsed=[];
  for(const page of pages){
    const p=Object.values(page.properties??{}).find(p=>norm(p.id)===norm(agenda.identityPropertyId));
    if(p?.type!=='rich_text')fail('IDENTITY_PROPERTY_MISSING');
    const raw=textValue(p.rich_text).trim();
    const id=/^\d+$/.test(raw)?Number(raw):0;
    if(!Number.isSafeInteger(id)||id<=0){parsed.push({page,id:null,reason:'INVALID_OR_BLANK_ID'});continue;}
    counts.set(id,(counts.get(id)??0)+1);
    parsed.push({page,id,reason:existing.has(id)?null:'ID_NOT_IN_D1'});
  }
  return parsed.map(p=>counts.get(p.id)>1?{...p,reason:'DUPLICATE_NOTION_ID'}:p);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function requestRead(url,token,body,notion=false){
  for(let attempt=0;attempt<5;attempt++){
    const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(notion?{'Notion-Version':'2025-09-03'}:{})},
      body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)});
    if((r.status===429||r.status>=500)&&attempt<4){await sleep(Math.min(30000,Math.max(1000,Number(r.headers.get('Retry-After')||attempt+1)*1000)));continue;}
    return r;
  }fail('READ_RETRY_EXHAUSTED');
}
export async function scanNotion(agenda,tokens,request=requestRead){
  const url='https://api.notion.com/v1/data_sources/'+agenda.dataSourceId+'/query';
  const pages=[],seen=new Set(),cursors=new Set();let cursor;
  do{
    let r;
    for(const token of tokens){
      r=await request(url,token,{page_size:100,...(cursor?{start_cursor:cursor}:{})},true);
      if(r.ok||![401,403,404].includes(r.status))break;
    }
    if(!r?.ok)fail('NOTION_QUERY_HTTP_'+(r?.status??'UNKNOWN'));
    const j=await r.json();
    if(!Array.isArray(j.results)||typeof j.has_more!=='boolean')fail('INVALID_NOTION_QUERY_RESULT');
    for(const p of j.results){
      if(p.object!=='page'||!p.id||!p.properties||p.parent?.data_source_id!==agenda.dataSourceId||seen.has(p.id))fail('INVALID_NOTION_PAGE');
      seen.add(p.id);if(!p.archived&&!p.in_trash)pages.push(p);
    }
    if(!j.has_more)break;
    cursor=j.next_cursor;
    if(typeof cursor!=='string'||!cursor||cursors.has(cursor))fail('INVALID_NOTION_CURSOR');
    cursors.add(cursor);
  }while(cursor);
  return pages;
}
async function d1Read(url,token,sql,params=[]){
  const r=await requestRead(url,token,{sql,params});
  if(!r.ok)fail('D1_READ_HTTP_'+r.status);
  const j=await r.json();
  if(!j.success||!j.result?.[0]?.success||!Array.isArray(j.result[0].results))fail('D1_READ_FAILED');
  return j.result[0].results;
}
async function existingIds(url,token,table){
  const scope = table === ROOTS['other-help'] ? " AND category IN ('docasna-opatera','zbierky','dobrovolnictvo','urgentne-pripady')" : '';
  const rows=[];let after=0;
  for(;;){
    const chunk=await d1Read(url,token,'SELECT id FROM '+ident(table)+' WHERE id>?'+scope+' ORDER BY id LIMIT 500',[String(after)]);
    for(const r of chunk){const id=Number(r.id);if(!Number.isSafeInteger(id)||id<=after)fail('INVALID_D1_ID_ORDER');rows.push(id);after=id;}
    if(chunk.length<500)return rows;
  }
}
function sqlReason(j,status){
  const s=(j?.errors??[]).map(e=>String(e.message??'')).join(' ');
  for(const pattern of [/UNIQUE constraint failed: [\w., ]+/i,/NOT NULL constraint failed: [\w., ]+/i,/CHECK constraint failed: [\w.]+/i,/FOREIGN KEY constraint failed/i,/no such (?:table|column): [\w.]+/i,/too many SQL variables/i]){
    const match=s.match(pattern);if(match)return match[0].slice(0,200);
  }
  return 'D1_HTTP_'+status+'_'+(j?.errors?.[0]?.code??'BATCH_FAILED');
}
async function writeBatch(url,token,plans){
  const batch=plans.flatMap(p=>p.statements.map(({sql,params})=>({sql,params})));
  let r,j;
  try{
    r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(batch.length===1?batch[0]:{batch}),redirect:'error',signal:AbortSignal.timeout(120000)});
    j=await r.json();
  }catch{fail('D1_WRITE_RESULT_UNKNOWN');}
  if(!r.ok||!j.success||j.result?.length!==batch.length||j.result.some(x=>!x.success)){
    const reason=sqlReason(j,r.status);
    if(r.status>=500||r.status===429||r.ok&&j.success)fail('D1_WRITE_RESULT_UNKNOWN '+reason);
    return {ok:false,reason};
  }
  return {ok:true};
}
export function batches(plans){
  const result=[];let current=[],count=0,bytes=0;
  for(const p of plans){
    const size=Buffer.byteLength(JSON.stringify(p.statements));
    if(current.length&&(count+p.statements.length>80||bytes+size>700000)){
      result.push(current);current=[];count=0;bytes=0;
    }
    current.push(p);count+=p.statements.length;bytes+=size;
  }
  if(current.length)result.push(current);
  return result;
}
function outputError(agenda,id,field,reason,pageId){
  console.log('IMPORT_ERROR '+JSON.stringify({agenda,id,field,reason,...(pageId?{pageId}:{})}));
}
export async function run(){
  if(process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||process.env.GITHUB_REF!=='refs/heads/main'||
    process.env.GITHUB_REPOSITORY!=='investradarsk/psipedia-sk')fail('MANUAL_MAIN_ONLY');
  if (process.env.PROFILE_IMPORT_ACK !== 'true') fail('IMPORT_CONFIRMATION_REQUIRED');
  if (!/^\s*"NOTION_MIGRATION_PAUSED"\s*:\s*"true"\s*,?\s*$/m.test(
    readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
  )) fail('MIGRATION_PAUSE_REQUIRED');
  const config=read('config/cloudflare-resources.json');
  if(config.d1?.database_name!=='psipedia-sk-db'||!config.d1.database_id||!config.account_id)fail('INVALID_D1_CONFIG');
  const tokens=[...new Set([process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  const token=process.env.CLOUDFLARE_API_TOKEN;
  if(!tokens.length||!token)fail('MISSING_EXISTING_SECRETS');
  const url='https://api.cloudflare.com/client/v4/accounts/'+config.account_id+'/d1/database/'+config.d1.database_id+'/query';
  const agendas=loadContract(),now=new Date().toISOString(),summary=[];
  const registry = await scanMigrationIdentity({ select: (sql, params) => d1Read(url, token, sql, params.map(String)) });
  for(const [key,a] of Object.entries(agendas)){
    const s={agenda:key,loaded:0,matched:0,processed:0,written:0,cleared:0,unmatched:0,errors:0,preserved:0};
    try{
      const [pages,ids]=await Promise.all([scanNotion(a,tokens),existingIds(url,token,ROOTS[key])]);
      s.loaded=pages.length;
      const { pairs, issues } = reconcileStrict({ ...a, agenda: key }, pages, ids, registry);
      s.unmatched = pages.length - pairs.length;
      for (const [kind, entries] of Object.entries(issues)) {
        if (kind === 'd1Only' || kind === 'tombstonedD1' || !entries.length) continue;
        console.log('IMPORT_SKIPPED '+JSON.stringify({ agenda: key, reason: kind, count: entries.length }));
        if (kind === 'duplicates' || kind === 'registryConflicts') s.errors += entries.length;
      }
      const plans=[];
      for(const match of pairs){
        s.matched++;
        try{
          const p=planProfile(a,match.id,match.page.properties,now);
          if(p.errors.length){s.errors+=p.errors.length;for(const e of p.errors)outputError(key,p.id,e.field,e.reason);continue;}
          if (p.statements.length) plans.push(p);
        }catch(e){s.errors++;outputError(key,match.id,'plan',e.message);}
      }
      const success=p=>{s.processed++;s.written+=p.written;s.cleared+=p.cleared;s.preserved+=p.preserved;};
      for(const group of batches(plans)){
        let r;
        try{r=await writeBatch(url,token,group);}
        catch(e){
          for(const p of group){s.errors++;outputError(key,p.id,p.statements.flatMap(x=>x.fields).join(','),e.message);}
          throw Error('STOP_AFTER_UNCERTAIN_WRITE');
        }
        if(r.ok){group.forEach(success);continue;}
        // Only explicit rejected batches are subdivided. All writes are repeatable.
        for(const p of group){
          let single;
          try{single=await writeBatch(url,token,[p]);}
          catch(e){s.errors++;outputError(key,p.id,p.statements.flatMap(x=>x.fields).join(','),e.message);throw Error('STOP_AFTER_UNCERTAIN_WRITE');}
          if(single.ok)success(p);
          else{s.errors++;outputError(key,p.id,p.statements.flatMap(x=>x.fields).join(','),single.reason);}
        }
      }
    }catch(e){
      s.errors++;
      outputError(key,null,'agenda',e.message);
      if (e.message === 'STOP_AFTER_UNCERTAIN_WRITE') {
        summary.push(s); console.log('IMPORT_RESULT '+JSON.stringify(s)); break;
      }
    }
    summary.push(s);console.log('IMPORT_RESULT '+JSON.stringify(s));
  }
  if(process.env.GITHUB_STEP_SUMMARY){
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Notion → Admin/D1\n\n| Agenda | Načítané | Spárované | Spracované | Zapísané | Vyprázdnené | Nespárované | Chyby | Zachované povinné hodnoty |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n'+
      summary.map(s=>'| '+Object.values(s).join(' | ')+' |').join('\n')+'\n\nHodnoty = mapované polia (nie počet SQL riadkov). SQL a mapovacie chyby sú v logu.\n');
  }
  if(summary.some(s=>s.errors))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run().catch(e=>{console.error(e.message);process.exitCode=1;});
