// Independent read-only reconciliation using the pure V4 field codecs and read-only D1 reader.
// Only Notion read endpoints and fixed, parameterized D1 SELECTs are reachable.
import { readFileSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import {assertMigrationAuditTrigger} from './notion-full-migration-audit-trigger.mjs';
import { buildProfileContract, canonicalAdmin, equivalentProfileValue, notionToAdmin } from '../lib/notion-profile-v4-values.mjs';
import { readProfileValues } from '../lib/notion-profile-v4-d1.mjs';
import { defaultHelpActionLabel } from '../lib/help.ts';

const read = p => JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const own = (o,k) => Object.hasOwn(o,k);
const norm = id => decodeURIComponent(id);
const uuid = id => typeof id==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const ident = s => { if(typeof s!=='string'||!/^[a-z][a-z0-9_]*$/.test(s)) throw Error('INVALID_SQL_IDENTIFIER'); return '"'+s+'"'; };
const fail = code => { throw Error(code); };
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const text = items => {
  if(!Array.isArray(items)||items.some(x=>typeof (x.plain_text??x.text?.content)!=='string')) fail('INVALID_RICH_TEXT');
  return items.map(x=>x.plain_text??x.text.content).join('');
};
const key = a => a==='help'?'other-help':a;
const ROOTS = Object.freeze({directory:'directory_profiles',breeds:'managed_breeds',events:'managed_events',adoptions:'adoption_dogs','lost-found':'lost_found_dog_reports',organizations:'help_organizations','other-help':'help_cases',eshops:'managed_eshops'});
const COUNTS = {directory:244,breeds:77,events:30,adoptions:36,'lost-found':32,organizations:17,'other-help':30,eshops:6};
// Explicit read owners corresponding to the existing catalog, not new mappings.
const OWNERS = Object.freeze({
  ...Object.fromEntries(Object.values(ROOTS).map(t=>[t,'id'])),
  breed_public_facts:'breed_id',breed_editorial_text:'breed_id',breed_fci_standard:'breed_id',
  directory_profile_seo:'profile_id',directory_profile_additional_categories:'profile_id',
  directory_profile_service_texts:'profile_id',directory_profile_extra_fields:'profile_id',
  directory_profile_qualifications:'profile_id',directory_profile_opening_hours:'profile_id',
  directory_profile_filter_values:'profile_id',directory_profile_public_facts:'profile_id',
  service_profile_option_choices:'profile_id',directory_profile_media:'profile_id',
  directory_profile_image_display_settings:'profile_id',
  organization_locations:'organization_id',organization_fundraising_methods:'organization_id',
  breed_directory_relations:'profile_id',directory_breeder_club_relations:'station_profile_id'
});
const LISTS = new Set(['directory_profile_additional_categories','directory_profile_service_texts','directory_profile_qualifications','directory_profile_media','breed_directory_relations','directory_breeder_club_relations']);
const EXTRA = {
  directory_profile_extra_fields:['value_kind','number_value'],
  directory_profile_service_texts:['item_order'],directory_profile_qualifications:['item_order'],
  directory_profile_media:['item_order','image_key','alt_text','attribution_text'],
  directory_profile_opening_hours:['day_of_week'],
  organization_locations:['id','role','is_primary','sort_order']
};
const exception = (m,f) => {
  const k=f.adminKey??m.adminFieldId;
  return m.actualType==='relation'||/^(relations\.|partner)/i.test(k)||
    /(?:image|gallery|logo|photo|thumbnail|picture|altText|attribution)/i.test(k)||
    /^(?:id|slug|status|publicationStatus|notionPageId|breedId|organizationId|breedUnknown)$/i.test(k)||
    /(?:^|_)(?:image|gallery|logo|photo|partner)(?:_|$)/i.test(f.sql.column);
};
const exceptionCandidate = f => /(?:image|gallery|logo|photo|thumbnail|picture|altText|attribution|partner|status|slug|notionPageId|lastVerifiedAt)/i.test(f.adminKey??f.id);
const notionExceptionName = /(?:obráz|fotograf|galéri|logo|partner|stav|sync|psipedia id|slug|alt text|zdroj obráz|image|gallery|photo|status)/i;

function contract(){
  const cat=read('docs/notion-profile-field-catalog-v4.json');
  const final=read('docs/notion-profile-v4-step-4-mapping.json');
  const identities=read('docs/notion-profile-v4-step-3-identity-audit.json');
  const snapshot=read('docs/notion-profile-sync-v4-step-3-schema-snapshot.json');
  const fields=new Map(cat.fields.map(f=>[f.id,f]));
  const agendas=Object.fromEntries(identities.agendas.map(a=>[key(a.agenda),{...a,agenda:key(a.agenda),fields:[],unmapped:[],notionOnly:[],technical:[]}]));
  if(Object.keys(agendas).length!==8||final.canonicalMappings.length!==472||
    new Set(final.canonicalMappings.map(m=>m.adminFieldId)).size!==472)fail('INVALID_CANONICAL_MAPPING_COUNT');
  const categoryOptions=final.canonicalMappings.find(m=>m.adminFieldId==='directory.category')?.options;
  const v4Fields=new Map(buildProfileContract(cat,final,snapshot).map(m=>[m.adminFieldId,m]));
  for(const a of Object.values(agendas)){
    const old=snapshot.agendas.find(s=>key(s.agenda)===a.agenda);
    if(!old||old.dataSourceId!==a.dataSourceId||norm(old.identityPropertyId)!==norm(a.identityPropertyId)||
      a.d1Table!==ROOTS[a.agenda]||!uuid(a.dataSourceId))fail('IDENTITY_CONTRACT_MISMATCH');
    a.old=old;
  }
  for(const m of final.canonicalMappings){
    const f=fields.get(m.adminFieldId),a=agendas[m.agenda];
    if(!f||!a||!f.productionSchemaVerified||a.dataSourceId!==m.dataSourceId||
      m.actualType!==m.expectedType||!OWNERS[f.sql.table]||!m.notionPropertyId)fail('MAPPING_CONTRACT_MISMATCH');
    let options=m.options;
    if(!options&&['select','multi_select'].includes(m.actualType)){
      const previous=a.old.properties.find(p=>p.notionApiPropertyId&&norm(p.notionApiPropertyId)===norm(m.notionPropertyId));
      options=(previous?.options??[]).map(o=>{
        let v=o.name;
        if(m.adminFieldId==='directory.additionalCategories')v=categoryOptions?.find(c=>c.name===o.name)?.value;
        else if(f.adminType==='tri_boolean')v=({'Áno':true,'Nie':false,'Nezistené':null,'Neoverené':null})[o.name];
        else if(f.optionLabels)v=Object.keys(f.optionLabels).find(k=>f.optionLabels[k]===o.name)??o.name;
        if(v===undefined||!f.options?.includes(v))fail('UNMAPPED_EXISTING_OPTION');
        return {id:o.notionApiOptionId,name:o.name,value:v};
      });
    }
    if(['select','multi_select'].includes(m.actualType)&&!options?.length)fail('MISSING_EXISTING_OPTIONS');
    a.fields.push({...m,f,options,v4:v4Fields.get(m.adminFieldId),exception:exception(m,f)});
  }
  for(const a of Object.values(agendas)){
    if(a.fields.length!==COUNTS[a.agenda]||new Set(a.fields.map(m=>norm(m.notionPropertyId))).size!==a.fields.length)fail('AGENDA_MAPPING_COUNT_OR_DUPLICATE');
    const mapped=new Set(a.fields.map(m=>m.adminFieldId));
    const used=new Set(a.fields.map(m=>norm(m.notionPropertyId)));
    for(const f of cat.fields.filter(f=>key(f.agenda)===a.agenda&&!mapped.has(f.id)&&exceptionCandidate(f))){
      // Existing snapshot links only; do not infer a mapping from a property name.
      const candidates=a.old.properties.filter(p=>p.notionApiPropertyId&&!used.has(norm(p.notionApiPropertyId))&&
        (p.adminFieldId===f.id||p.adminFieldIds?.includes(f.id)||p.legacyOrWorkflowAdminFieldIds?.includes(f.id)));
      a.unmapped.push({f,candidates});
    }
    a.notionOnly=a.old.properties.filter(p=>p.notionApiPropertyId&&!used.has(norm(p.notionApiPropertyId))&&notionExceptionName.test(p.name));
    // Do not export internal/sensitive technical values; record lack of canonical counterpart.
    a.technical=(cat.technicalAndUnclassified??[]).filter(f=>key(f.agenda)===a.agenda).map(f=>({key:f.key,table:f.table,column:f.column,classification:f.classification,productionSchemaVerified:f.productionSchemaVerified,reason:'NO_CANONICAL_COMPARISON_MAPPING'}));
    // Record actual non-sensitive lifecycle/media/identity technical values separately;
    // never select internal email, actor credentials, search text or legacy source JSON.
    a.technicalValues=a.technical.filter(f=>f.productionSchemaVerified&&f.table===a.d1Table&&/^(?:status|.*ImageKey|imageKey|logoKey|publishedAt|archivedAt|resolvedAt|directoryProfileId|duplicateOfId|lastVerifiedAt)$/i.test(f.key));
  }
  if(agendas.directory.fields.filter(m=>m.f.sql.table==='service_profile_option_choices').length!==163)fail('V3_MAPPING_COUNT');
  return agendas;
}

async function request(url,token,method,body,notion){
  for(let i=0;i<5;i++){
    let r;
    try{
      r=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(notion?{'Notion-Version':'2025-09-03'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(60000)});
    }catch{if(i===4)fail('READ_NETWORK_FAILED');await sleep(1000*(i+1));continue;}
    if((r.status===429||r.status>=500)&&i<4){await sleep(Math.min(30000,Math.max(1000,1000*Number(r.headers.get('Retry-After')||i+1))));continue;}
    return r;
  }fail('READ_RETRY_EXHAUSTED');
}
function reader(config,tokens,d1token){
  const url='https://api.cloudflare.com/client/v4/accounts/'+config.account_id+'/d1/database/'+config.d1.database_id+'/query';
  return {
    async select(sql,params=[]){
      if(!/^SELECT /i.test(sql)||/[;]|--|\/\*/.test(sql))fail('NON_SELECT_BLOCKED');
      const r=await request(url,d1token,'POST',{sql,params},false);
      if(!r.ok)fail('D1_READ_HTTP_'+r.status);
      const j=await r.json();
      if(!j.success||j.result?.length!==1||!j.result[0].success||!Array.isArray(j.result[0].results))fail('D1_READ_FAILED');
      return j.result[0].results;
    },
    async notion(path,body){
      if(!/^\/data_sources\/[0-9a-f-]+\/query$/i.test(path)&&
        !/^\/pages\/[0-9a-f-]+\/properties\/[^/?#]+(?:\?.*)?$/i.test(path))fail('NON_READ_NOTION_PATH_BLOCKED');
      const method=body===undefined?'GET':'POST';
      if(method==='POST'&&!path.endsWith('/query'))fail('NON_QUERY_NOTION_POST_BLOCKED');
      let r;
      for(const token of tokens){
        r=await request('https://api.notion.com/v1'+path,token,method,body,true);
        if(r.ok||![401,403,404].includes(r.status))break;
      }
      if(!r?.ok)fail('NOTION_READ_HTTP_'+(r?.status??'UNKNOWN'));
      return r.json();
    }
  };
}
async function scanNotion(a,api){
  const pages=[],seen=new Set(),cursors=new Set();let cursor;
  do{
    const j=await api.notion('/data_sources/'+a.dataSourceId+'/query',{page_size:100,...(cursor?{start_cursor:cursor}:{})});
    if(!Array.isArray(j.results)||typeof j.has_more!=='boolean')fail('INVALID_NOTION_QUERY');
    for(const p of j.results){
      if(p.object!=='page'||!uuid(p.id)||!p.properties||p.parent?.data_source_id!==a.dataSourceId||seen.has(p.id))fail('INVALID_OR_DUPLICATE_NOTION_PAGE');
      seen.add(p.id);
      if(!p.archived&&!p.in_trash)pages.push(p);
    }
    cursor=j.has_more?j.next_cursor:null;
    if(j.has_more&&(typeof cursor!=='string'||!cursor||cursors.has(cursor)))fail('INVALID_NOTION_CURSOR');
    cursors.add(cursor);
  }while(cursor);
  return pages;
}
async function fullProperty(api,page,p){
  // Page objects can truncate relation lists and rich text containing references.
  if(!(p?.type==='relation'&&p.has_more||['rich_text','title'].includes(p?.type)&&p[p.type]?.length>=25))return p;
  const items=[],cursors=new Set();let cursor;
  do{
    const qs=new URLSearchParams({page_size:'100',...(cursor?{start_cursor:cursor}:{})});
    const j=await api.notion('/pages/'+page.id+'/properties/'+encodeURIComponent(norm(p.id))+'?'+qs);
    if(j.object!=='list'||!Array.isArray(j.results)||typeof j.has_more!=='boolean')fail('INVALID_PROPERTY_PAGE');
    for(const item of j.results){
      if(item.type!==p.type||!own(item,p.type))fail('INVALID_PROPERTY_ITEM');
      items.push(item[p.type]);
    }
    cursor=j.has_more?j.next_cursor:null;
    if(j.has_more&&(typeof cursor!=='string'||!cursor||cursors.has(cursor)))fail('INVALID_PROPERTY_CURSOR');
    cursors.add(cursor);
  }while(cursor);
  return {...p,[p.type]:items,has_more:false};
}
async function scanIds(a,api){
  const ids=[];let after=0;
  for(;;){
    const rows=await api.select('SELECT id FROM '+ident(a.d1Table)+' WHERE id>? ORDER BY id LIMIT 500',[after]);
    for(const r of rows){if(!Number.isSafeInteger(r.id)||r.id<=after)fail('INVALID_D1_ID_ORDER');ids.push(r.id);after=r.id;}
    if(rows.length<500)return ids;
  }
}
function reconcile(a,pages,ids){
  const all=new Set(ids),byId=new Map(),issues={missing:[],invalid:[],noncanonical:[],duplicates:[],notionOnly:[],d1Only:[]};
  const pageIndex=new Map();
  for(const page of pages){
    const p=Object.values(page.properties).find(p=>norm(p.id)===norm(a.identityPropertyId));
    let raw;
    try{if(p?.type!=='rich_text')fail('IDENTITY_PROPERTY_MISSING');raw=text(p.rich_text);}catch{issues.invalid.push({pageId:page.id,reason:'IDENTITY_PROPERTY_MISSING_OR_INVALID'});continue;}
    if(!raw.trim()){issues.missing.push({pageId:page.id});continue;}
    const v=raw.trim(),id=/^\d+$/.test(v)?Number(v):0;
    if(!Number.isSafeInteger(id)||id<=0){issues.invalid.push({pageId:page.id,reason:'INVALID_ID',raw});continue;}
    if(raw!==String(id))issues.noncanonical.push({pageId:page.id,id,raw});
    const list=byId.get(id)??[];list.push(page);byId.set(id,list);
    if(!all.has(id))issues.notionOnly.push({id,pageId:page.id});
  }
  const pairs=[];
  for(const [id,list] of byId){
    if(list.length!==1){issues.duplicates.push({id,pageIds:list.map(p=>p.id)});continue;}
    if(all.has(id)){pairs.push({id,page:list[0]});pageIndex.set(list[0].id,id);}
  }
  issues.d1Only=ids.filter(id=>!byId.has(id));
  return {pairs,issues,pageIndex};
}
// Strict migration uses the deployed identity registry, not a mutable Notion page property alone.
async function scanMigrationIdentity(api){
  const readAll=async (sql)=>{
    const rows=[];
    for(let offset=0;;offset+=500){
      const page=await api.select(sql,[offset]);
      if(!Array.isArray(page)||page.length>500)fail('INVALID_STRICT_IDENTITY_PAGE');
      rows.push(...page);
      if(page.length<500)return rows;
    }
  };
  const links=await readAll('SELECT agenda,profile_id,notion_page_id FROM notion_profile_v4_identity_links ORDER BY agenda,profile_id LIMIT 500 OFFSET ?');
  const removed=await readAll('SELECT kind,record_id,notion_page_id,notion_targets_json FROM admin_record_tombstones ORDER BY kind,record_id LIMIT 500 OFFSET ?');
  return migrationIdentityIndex(links,removed);
}
function migrationIdentityIndex(links,removed){
  const byPage=new Map(),byOwner=new Map(),tombstonePages=new Set(),tombstoneOwners=new Set();
  for(const {agenda,profile_id,notion_page_id} of links){
    if(!own(ROOTS,agenda)||!Number.isSafeInteger(profile_id)||profile_id<=0||!uuid(notion_page_id))fail('INVALID_REGISTRY_ROW');
    const page=notion_page_id.toLowerCase(),owner=agenda+':'+profile_id;
    if(byPage.has(page)||byOwner.has(owner))fail('DUPLICATE_REGISTRY_ROW');
    byPage.set(page,owner);
    byOwner.set(owner,page);
  }
  for(const {kind,record_id,notion_page_id,notion_targets_json} of removed){
    const owner=key(kind)+':'+record_id;
    if(!Number.isSafeInteger(record_id)||record_id<=0||tombstoneOwners.has(owner))fail('INVALID_TOMBSTONE_ROW');
    tombstoneOwners.add(owner);
    if(notion_page_id!==null){
      if(!uuid(notion_page_id))fail('INVALID_TOMBSTONE_PAGE');
      tombstonePages.add(notion_page_id.toLowerCase());
    }
    const targets=JSON.parse(notion_targets_json);
    if(!Array.isArray(targets)||targets.some(t=>!uuid(t?.pageId)))fail('INVALID_TOMBSTONE_TARGETS');
    for(const t of targets)tombstonePages.add(t.pageId.toLowerCase());
  }
  return {byPage,byOwner,tombstonePages,tombstoneOwners,serialized:JSON.stringify([links,removed])};
}
function reconcileStrict(a,pages,ids,registry){
  if(pages.some(p=>!uuid(p.id))||new Set(pages.map(p=>p.id.toLowerCase())).size!==pages.length)fail('INVALID_STRICT_PAGE_IDENTITY');
  const loose=reconcile(a,pages,ids),issues={...loose.issues,noRegistry:[],registryConflicts:[],tombstonedSources:[],tombstonedD1:[]};
  const pageIndex=new Map(),pairs=[],pageIds=new Set(pages.map(p=>p.id.toLowerCase()));
  const noncanonical=new Set(issues.noncanonical.map(x=>x.pageId));
  const owner=id=>a.agenda+':'+id;
  const removed=(id,page)=>registry.tombstoneOwners.has(owner(id))||registry.tombstonePages.has(page);
  const knownIds=new Map([...loose.pairs.map(({id,page})=>[page.id,id]),...issues.notionOnly.map(x=>[x.pageId,x.id])]);
  for(const {id,page} of loose.pairs){
    const pageId=page.id.toLowerCase(),recordOwner=owner(id);
    if(removed(id,pageId)){issues.tombstonedSources.push({id,pageId});continue;}
    if(noncanonical.has(page.id))continue;
    const linkPage=registry.byOwner.get(recordOwner),linkOwner=registry.byPage.get(pageId);
    if(!linkPage&&!linkOwner){issues.noRegistry.push({id,pageId});continue;}
    if(linkPage!==pageId||linkOwner!==recordOwner){issues.registryConflicts.push({id,pageId});continue;}
    pairs.push({id,page});pageIndex.set(page.id,id);
  }
  const classified=new Set(loose.pairs.map(x=>x.page.id));
  for(const page of pages){
    if(classified.has(page.id))continue;
    const pageId=page.id.toLowerCase(),id=knownIds.get(page.id),linkOwner=registry.byPage.get(pageId);
    if(removed(id,pageId)||(linkOwner&&registry.tombstoneOwners.has(linkOwner)))issues.tombstonedSources.push({id,pageId});
    else if(linkOwner||(id&&registry.byOwner.has(owner(id))))issues.registryConflicts.push({id,pageId});
  }
  issues.tombstonedD1=ids.filter(id=>removed(id,registry.byOwner.get(owner(id))));
  const retiredIds=new Set(issues.tombstonedD1);
  // A registered active page claiming a different number is a conflict, not evidence that D1 is orphaned.
  issues.d1Only=issues.d1Only.filter(id=>!retiredIds.has(id)&&!pageIds.has(registry.byOwner.get(owner(id))));
  return {pairs,issues,pageIndex};
}
function directoryApplicability(a,props){
  const decode=key=>{
    const m=a.fields.find(m=>m.adminFieldId==='directory.'+key);
    const p=m&&props.get(norm(m.notionPropertyId));
    if(!p||p.type!==m.actualType||!own(p,p.type))fail('DIRECTORY_SCOPE_NOT_READ');
    return notionToAdmin(m.v4,p);
  };
  try{
    const category=decode('category'),additional=decode('additionalCategories');
    if(typeof category!=='string'||!category||!Array.isArray(additional))return null;
    return f=>f.optionId?Boolean(f.categories?.some(c=>c===category||additional.includes(c))):
      f.category?f.category===category:f.categories?f.categories.includes(category):true;
  }catch{return null;}
}
function strictCoverageIncomplete(agendas){
  return agendas.some(a=>a.coverage!=='COMPARED'||a.paired!==a.notionRecords||
    ['missing','invalid','noncanonical','duplicates','notionOnly','noRegistry','registryConflicts','tombstonedSources']
      .some(k=>a.identities?.[k]?.length));
}
function tableSpecs(a){
  const specs=new Map();
  const add=f=>{
    const s=f.sql;if(!OWNERS[s?.table])return;
    const cols=specs.get(s.table)??new Set([OWNERS[s.table],...(EXTRA[s.table]??[])]);
    if(s.column)cols.add(s.column);
    for(const c of s.columns??[])cols.add(c);
    if(s.rowKey&&!Array.isArray(s.rowKey))for(const k of Object.keys(s.rowKey))cols.add(k);
    specs.set(s.table,cols);
  };
  a.fields.forEach(m=>add(m.f));
  if(a.agenda==='directory'){
    const focus=a.fields.find(m=>m.adminFieldId==='directory.focus');
    if(focus)add({sql:{...focus.f.sql,table:'directory_profile_public_facts',column:'value_text'}});
  }
  a.unmapped.forEach(m=>add(m.f));
  a.technicalValues.forEach(f=>add({sql:{table:f.table,column:f.column}}));
  // Root row is also needed for the name and current category; all other columns are from catalog.
  return specs;
}
async function scanTable(api,table,cols){
  const owner=OWNERS[table];if(!owner)fail('UNSUPPORTED_TABLE');
  const data=new Map();
  const select=[...cols].map(ident).join(',');
  // Rowid keyset pagination avoids cutting a profile's child list at a page boundary.
  let after=-9007199254740991,seen=0;
  const limit=Object.values(ROOTS).includes(table)?50:500;
  for(;;){
    const rows=await api.select('SELECT rowid AS audit_rowid,'+select+' FROM '+ident(table)+' WHERE rowid>? ORDER BY rowid LIMIT '+limit,[after]);
    for(const row of rows){
      if(!Number.isSafeInteger(row.audit_rowid)||row.audit_rowid<=after||!Number.isSafeInteger(row[owner]))fail('INVALID_D1_ROW');
      after=row.audit_rowid;seen++;
      const list=data.get(row[owner])??[];list.push(row);data.set(row[owner],list);
    }
    if(rows.length<limit)break;
  }
  const count=await api.select('SELECT COUNT(*) AS n FROM '+ident(table));
  if(count.length!==1||count[0].n!==seen)fail('D1_TABLE_COUNT_CHANGED_OR_TRUNCATED');
  return data;
}
const isBlank=v=>v===null||v==='';
const newline=v=>typeof v==='string'?v.replace(/\r\n/g,'\n'):v;
const lines=v=>isBlank(v)?[]:newline(v).split('\n').filter(x=>x!=='');
const stable=v=>JSON.stringify(v);
const setSort=v=>[...v].sort((a,b)=>stable(a).localeCompare(stable(b)));
function parseArray(v){
  if(v===null)return null;
  let a;try{a=typeof v==='string'?JSON.parse(v):v;}catch{fail('INVALID_D1_JSON');}
  if(!Array.isArray(a))fail('D1_JSON_NOT_ARRAY');
  return a;
}
function galleryUrls(a){
  if(a===null)return null;
  return a.map(x=>{
    const v=typeof x==='string'?x:x?.url??x?.imageUrl??x?.image_url;
    if(typeof v!=='string'||!v)fail('GALLERY_URL_NOT_RESOLVABLE');
    return v;
  });
}
function dateValue(v,datetime){
  if(v===null)return null;
  if(typeof v!=='string')fail('INVALID_DATE');
  if(datetime){
    if(!/T/.test(v)||!/(?:Z|[+-]\d\d:\d\d)$/i.test(v)||!Number.isFinite(Date.parse(v)))fail('INVALID_DATETIME');
    return new Date(v).toISOString();
  }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('INVALID_DATE');
  return v;
}
function option(m,o){
  const found=m.options?.find(x=>x.id===o?.id&&x.name===o?.name);
  if(!found||!own(found,'value'))fail('UNKNOWN_OR_CHANGED_NOTION_OPTION');
  return found.value;
}
function rawNotion(p){
  if(!p||!own(p,p.type))fail('MISSING_NOTION_PROPERTY');
  switch(p.type){
    case 'title':case 'rich_text':return text(p[p.type]);
    case 'select':case 'status':return p[p.type]===null?null:p[p.type].name;
    case 'multi_select':return p.multi_select.map(x=>x.name);
    case 'relation':return p.relation.map(x=>x.id);
    case 'files':return p.files.map(x=>x.external?.url??x.file?.url??null);
    default:return p[p.type];
  }
}
function notionValue(m,p,relationIndex){
  if(!p||p.type!==m.actualType||!own(p,p.type))fail('MISSING_OR_WRONG_NOTION_PROPERTY');
  const s=m.f.sql;
  let v;
  switch(p.type){
    case 'title':case 'rich_text':v=text(p[p.type]);break;
    case 'select':v=p.select===null?null:option(m,p.select);break;
    case 'multi_select':v=p.multi_select.map(x=>option(m,x));break;
    case 'checkbox':if(typeof p.checkbox!=='boolean')fail('INVALID_NOTION_BOOLEAN');v=p.checkbox;break;
    case 'number':if(p.number!==null&&(!Number.isFinite(p.number)||typeof p.number!=='number'))fail('INVALID_NOTION_NUMBER');v=p.number;break;
    case 'url':if(p.url!==null&&typeof p.url!=='string')fail('INVALID_NOTION_URL');v=p.url;break;
    case 'date':
      if(p.date?.end||p.date?.time_zone)fail('DATE_RANGE_OR_ZONE_NOT_REPRESENTABLE');
      v=dateValue(p.date?.start??null,m.adminFieldId==='lost-found.lastSeenDateTime');break;
    case 'relation':
      if(p.has_more)fail('TRUNCATED_NOTION_RELATION');
      v=p.relation.map(x=>{const target=relationIndex.get(x.id);if(!target)fail('RELATION_TARGET_ID_UNVERIFIED');return target.id;});
      if(!LISTS.has(s.table)){if(v.length>1)fail('MULTIPLE_TARGETS_FOR_SCALAR_RELATION');v=v[0]??null;}
      break;
    default:fail('UNSUPPORTED_NOTION_TYPE');
  }
  if(s.table==='service_profile_option_choices'){
    if(v!==null&&v!=='yes'&&v!=='no')fail('INVALID_V3_NOTION_CHOICE');
    return v;
  }
  if(/\.gallery$/.test(m.adminFieldId))return lines(v);
  if(LISTS.has(s.table)||s.column?.endsWith('_json')&&!s.jsonPath){
    if(Array.isArray(v))return v;
    return lines(v);
  }
  if(v!==null&&m.actualType==='select'&&s.type==='integer'&&typeof v==='string'&&/^-?\d+$/.test(v))return Number(v);
  if(typeof v==='boolean'&&!s.jsonPath&&s.type==='integer')return v?1:0;
  return newline(v);
}
function pickRows(f,rows){
  const s=f.sql;
  if(s.table==='organization_locations'){
    return [...rows].sort((a,b)=>Number(b.role==='SITE')-Number(a.role==='SITE')||b.is_primary-a.is_primary||a.sort_order-b.sort_order||a.id-b.id).slice(0,1);
  }
  if(s.table==='directory_profile_opening_hours'){
    if(rows.some(r=>r.day_of_week!==0))fail('D1_ADDITIONAL_WEEKDAY_HOURS_NOT_REPRESENTABLE');
  }
  if(s.rowKey&&!Array.isArray(s.rowKey))return rows.filter(r=>Object.entries(s.rowKey).every(([k,v])=>v==='current profile'||r[k]===v));
  return rows;
}
function rawD1(f,tables,id){
  const s=f.sql,table=tables.get(s.table);
  if(!table||table.error)fail(table?.error??'D1_TABLE_NOT_READ');
  const rows=pickRows(f,table.data.get(id)??[]);
  if(s.table==='directory_profile_media'){
    return [...rows].sort((a,b)=>a.item_order-b.item_order).map(r=>({url:r.image_url,key:r.image_key,alt:r.alt_text,source:r.attribution_text}));
  }
  if(LISTS.has(s.table)){
    const ordered=EXTRA[s.table]?.includes('item_order')?[...rows].sort((a,b)=>a.item_order-b.item_order):rows;
    return ordered.map(r=>r[s.column]);
  }
  if(rows.length>1)fail('DUPLICATE_D1_FIELD_ROWS');
  if(!rows.length){
    if(Object.values(ROOTS).includes(s.table))fail('D1_ROOT_ROW_MISSING');
    return null;
  }
  if(!s.column&&s.columns)return Object.fromEntries(s.columns.map(c=>[c,rows[0][c]]));
  if(!own(rows[0],s.column))fail('D1_COLUMN_NOT_RETURNED');
  let v=rows[0][s.column];
  if(s.table==='service_profile_option_choices'&&(v!=='yes'&&v!=='no'))fail('INVALID_STORED_V3_CHOICE');
  if(s.jsonPath){
    if(v===null)return null;
    let j;try{j=JSON.parse(v);}catch{fail('INVALID_D1_JSON');}
    if(/^\$\[\*\]\.[a-z]+$/i.test(s.jsonPath)){
      if(!Array.isArray(j))fail('D1_JSON_NOT_ARRAY');return j.map(x=>x?.[s.jsonPath.split('.').at(-1)]??null);
    }
    if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(s.jsonPath)||!j||typeof j!=='object'||Array.isArray(j))fail('INVALID_D1_JSON_PATH');
    v=own(j,s.jsonPath)?j[s.jsonPath]:null;
  }
  return v;
}
function d1Value(m,raw){
  const s=m.f.sql;
  if(/\.gallery$/.test(m.adminFieldId))return galleryUrls(s.table==='directory_profile_media'?raw:parseArray(raw));
  if(LISTS.has(s.table))return raw.map(newline);
  if(s.column?.endsWith('_json')&&!s.jsonPath)return parseArray(raw)?.map(newline)??null;
  if(m.actualType==='date')return dateValue(raw,m.adminFieldId==='lost-found.lastSeenDateTime');
  if(m.actualType==='checkbox'&&raw!==null){
    if(s.jsonPath){if(typeof raw!=='boolean')fail('INVALID_D1_JSON_BOOLEAN');}
    else if(raw!==0&&raw!==1)fail('INVALID_D1_BOOLEAN');
  }
  if(raw!==null&&(s.type==='integer'||s.type==='real')&&!s.jsonPath&&typeof raw!=='number')fail('INVALID_D1_NUMBER');
  return newline(raw);
}
function equivalent(m,d,n){
  if(m.f.sql.table==='service_profile_option_choices')return d===n;
  // Empty string and null are both empty *text*, never a number, checkbox or default option.
  if(['rich_text','title','url'].includes(m.actualType)&&isBlank(d)&&isBlank(n))return true;
  if(Array.isArray(d)&&Array.isArray(n)&&(m.actualType==='multi_select'||m.actualType==='relation')){
    return stable(setSort(d))===stable(setSort(n));
  }
  // SQL JSON NULL is not an empty list unless the documented empty storage is SQL NULL.
  if(d===null&&Array.isArray(n)&&!n.length&&m.f.empty?.sqlValue===null)return true;
  return stable(d)===stable(n);
}
const errorCode=e=>/^[A-Z][A-Z0-9_]{2,100}$/.test(e?.message??'')?e.message:'READ_OR_DECODE_FAILED';
// Explicit allowlist of existing V4 decoder and D1 reader error codes.
// Never emit exception messages, stack traces, suffixes or raw field values.
const normalizationCodes=new Set([
  'AMBIGUOUS_SQL_FIELD','EXPECTED_ARRAY','EXPECTED_TEXT','INCOMPLETE_RELATION','INVALID_BOOLEAN','INVALID_DATE','INVALID_DATETIME','INVALID_IMAGE_URL','INVALID_MULTI_SELECT','INVALID_NUMBER','INVALID_PROFILE','INVALID_PROFILE_ID','INVALID_RICH_TEXT','INVALID_SELECT','INVALID_SERVICE_CHOICE','INVALID_SQL_IDENTIFIER','INVALID_SQL_JSON','INVALID_TIME','MISSING_FIELD_VALUE','MISSING_HELP_CATEGORY_DEFAULT','MISSING_OR_WRONG_NOTION_PROPERTY','NUMBER_OUT_OF_RANGE','PROFILE_NOT_FOUND','SCALAR_RELATION_MULTIPLE_TARGETS','UNKNOWN_NOTION_OPTION','UNMAPPED_SQL_OWNER','UNSUPPORTED_DATE_RANGE','UNSUPPORTED_RICH_TEXT','UNSUPPORTED_RICH_TEXT_COLOR','UNSUPPORTED_TEXT_FORMAT','UNSUPPORTED_TEXT_LINK','WRONG_HELP_DOMAIN','UNEXPECTED_V4_READ_QUERY','UNEXPECTED_V4_READ_ID','D1_TABLE_NOT_READ'
]);
function normalizationCode(e){
  const prefix=typeof e?.message==='string'?e.message.split(':',1)[0]:'';
  if(normalizationCodes.has(prefix))return prefix;
  if(e instanceof SyntaxError)return 'JSON_SYNTAX_ERROR';
  return 'UNCLASSIFIED_NORMALIZATION_ERROR';
}
function normalizationSource(m,admin,ctx,stage){
  if(stage==='D1_READ')return stage;
  try{canonicalAdmin(m.v4,admin,ctx);}catch{return 'D1_NORMALIZATION';}
  return 'NOTION_NORMALIZATION';
}
const titleOf=page=>{try{return text(Object.values(page.properties).find(p=>p.type==='title').title);}catch{return null;}};
// Reuse the production read-only D1 reader against the already scanned rows. No SQL or network writes.
function snapshotDb(tables,profileId){
  return {prepare(sql){
    const match=/^SELECT \* FROM "([a-z_]+)" WHERE "([a-z_]+)"=\?$/.exec(sql);
    if(!match||OWNERS[match[1]]!==match[2])fail('UNEXPECTED_V4_READ_QUERY');
    return {bind(id){if(id!==profileId)fail('UNEXPECTED_V4_READ_ID');return {table:match[1]};}};
  },async batch(statements){return statements.map(({table})=>{
    const t=tables.get(table);if(!t||t.error)fail(t?.error??'D1_TABLE_NOT_READ');
    return {results:t.data.get(profileId)??[]};
  });}};
}
function classify(m,admin,p,ctx,priorMatch){
  return equivalentProfileValue(m.v4,admin,p,ctx)?(priorMatch?'matchedDirect':'matchedNormalized'):'different';
}
const stats=()=>({expectedValues:0,compared:0,matched:0,matchedDirect:0,matchedNormalized:0,different:0,normalizationErrors:0,unverifiable:0,agreementPercent:null});
const sumStats=(agendas,kind)=>{const s=stats();for(const a of agendas)if(a[kind])for(const k of ['expectedValues','compared','matched','matchedDirect','matchedNormalized','different','normalizationErrors','unverifiable'])s[k]+=a[kind][k];return finalize(s);};
const reasonCounts=rows=>{const counts={};for(const r of rows)for(const reason of r.reasons??[r.reason??'UNKNOWN'])counts[reason]=(counts[reason]??0)+1;return counts;};
function finalize(s){
  if(s.compared)s.agreementPercent=(s.unverifiable||s.normalizationErrors)&&s.matched===s.compared?null:Math.floor(s.matched/s.compared*1000000)/10000;
  return s;
}
function entry(a,p,m){return {agenda:a.agenda,id:p.id,name:titleOf(p.page),notionPageId:p.page.id,fieldId:m.adminFieldId,fieldName:m.name,notionPropertyId:m.notionPropertyId,d1Table:m.f.sql.table,d1Column:m.f.sql.column};}

function selfTest(){
  const c=contract();
  assert.equal(Object.values(c).reduce((n,a)=>n+a.fields.length,0),472);
  const svc=c.directory.fields.find(m=>m.f.sql.table==='service_profile_option_choices');
  const energy=c.breeds.fields.find(m=>m.adminFieldId==='breeds.energy');
  const image=c.breeds.fields.find(m=>m.adminFieldId==='breeds.imageUrl');
  const sex=c.adoptions.fields.find(m=>m.adminFieldId==='adoptions.sex');
  const age=c.adoptions.fields.find(m=>m.adminFieldId==='adoptions.approximateAgeMonths');
  assert.equal(classify(energy,0,{number:null},{},false),'matchedNormalized');
  assert.equal(classify(energy,3,{number:3},{},true),'matchedDirect');
  assert.equal(classify(energy,3,{number:null},{},false),'different');
  assert.equal(classify(image,'/media/test.jpg',{url:'https://psipedia.sk/media/test.jpg'},{},false),'matchedNormalized');
  assert.equal(classify(sex,'UNKNOWN',{select:null},{},false),'matchedNormalized');
  assert.equal(classify(age,0,{number:null},{},false),'different');
  assert.throws(()=>classify(image,'not a URL',{url:null},{},false));
  assert.equal(classify(svc,null,{select:null},{},true),'matchedDirect');
  assert.equal(normalizationCode(Error('UNSUPPORTED_TEXT_LINK')),'UNSUPPORTED_TEXT_LINK');
  assert.equal(normalizationCode(Error('INVALID_SELECT:private-data')),'INVALID_SELECT');
  assert.equal(normalizationCode(Error('SECRET_CONTACT_VALUE')),'UNCLASSIFIED_NORMALIZATION_ERROR');
  assert.equal(normalizationCode(new SyntaxError('private JSON')),'JSON_SYNTAX_ERROR');
  const contact=c.directory.fields.find(m=>m.adminFieldId==='directory.publicEmail');
  const alt=c.directory.fields.find(m=>m.adminFieldId==='directory.imageAlt');
  for(const [m,value,p] of [
    [contact,'test@example.invalid',{rich_text:[{text:{content:'test@example.invalid',link:{url:'mailto:test@example.invalid'}}}] }],
    [alt,'Test',{rich_text:[{text:{content:'Test'},annotations:{bold:true}}]}]
  ])assert.equal(classify(m,value,p,{},true),'matchedDirect');
  assert.equal(equivalent(svc,null,'no'),false);assert.equal(equivalent(svc,null,null),true);
  assert.throws(()=>rawD1(svc.f,new Map([[svc.f.sql.table,{data:new Map([[1,[{option_id:svc.f.sql.rowKey.option_id,choice:null}]]])}]]),1));
  assert.equal(equivalent({actualType:'number',f:{sql:{}}},0,null),false);
  assert.equal(equivalent({actualType:'checkbox',f:{sql:{}}},0,null),false);
  assert.equal(equivalent({actualType:'select',f:{sql:{}}},'UNKNOWN',null),false);
  assert.equal(equivalent({actualType:'rich_text',f:{sql:{}}},'foo ','foo'),false);
  assert.equal(equivalent({actualType:'rich_text',f:{sql:{}}},['a','b'],['b','a']),false);
  assert.equal(equivalent({actualType:'multi_select',f:{sql:{}}},['a','b'],['b','a']),true);
  assert.equal(dateValue('2026-12-01T10:00:00+01:00',true),'2026-12-01T09:00:00.000Z');
  assert.throws(()=>dateValue('2026-12-01T10:00:00',true));
  const a=c.directory,p=(id,v)=>({id,properties:{identity:{id:a.identityPropertyId,type:'rich_text',rich_text:[{plain_text:v}]}}});
  const result=reconcile(a,[p('a','1'),p('b','1'),p('c','2'),p('d',''),p('e','4')],[1,2,3]);
  assert.equal(result.pairs.length,1);assert.equal(result.issues.duplicates.length,1);
  assert.deepEqual(result.issues.d1Only,[3]);assert.equal(result.issues.notionOnly.length,1);assert.equal(result.issues.missing.length,1);
  assert.throws(()=>ident('x;DELETE'));
  console.log('Read-only audit contract and comparison self-tests passed');
}

async function run(strict=false){
  const out='notion-profile-audit-report';mkdirSync(out,{recursive:true});
  const report={status:'INCOMPLETE',readOnly:true,startedAt:new Date().toISOString(),commit:process.env.GITHUB_SHA??null,
    scope:'Active queryable Notion pages and positive canonical D1 IDs. Independent live reads; not a cross-system atomic snapshot. No writes. No articles.',
    ...(strict?{migrationStrict:true,strictMappedParity:false}:{}),
    agendas:[],differences:[],unverifiable:[],exceptionDifferences:[],exceptionUnverifiable:[],normalizationErrors:[],unmappedExceptions:[],errors:[]};
  const save=()=>{
    report.finishedAt=new Date().toISOString();
    // Detailed JSON is written after the safe aggregates are computed.
    const summary=['# Notion ↔ D1 — read-only audit','','Stav: '+report.status,'','| Agenda | D1 | Notion | Spárované | Porovnané | Zhodné | Rozdielne | Neoveriteľné | Zhoda | Výnimky: rozdielne / neoveriteľné |','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...report.agendas.map(a=>'| '+[a.agenda,a.d1Records??'?',a.notionRecords??'?',a.paired??'?',a.content.compared,a.content.matched,a.content.different,a.content.unverifiable,a.content.agreementPercent===null?'N/A':a.content.agreementPercent+' %',a.exceptions.different+' / '+a.exceptions.unverifiable].join(' | ')+' |'),
      '', 'Rozdiely vo výnimkách nie sú započítané do obsahového importu. Historické nespárované profily sú evidované samostatne. Neporovnateľné a nemapované výnimky nie sú potvrdená zhoda.',
      'Žiadny zápis do D1 ani Notionu. Úplný report vrátane hodnôt je v artefakte; nezverejňovať mimo oprávnených osôb. Čítania nie sú jeden atómový snapshot.','', 'Chyby čítania: '+report.errors.length];
    if(report.totals){
      const t=report.totals;
      summary.push('', '## Celkové výsledky', '', '| Rozsah | Očakávané hodnoty | Porovnané | Zhodné | Rozdielne | Neoveriteľné | Zhoda |', '|---|---:|---:|---:|---:|---:|---:|',
        ...[['Obsah',t.content],['Mapované výnimky',t.exceptions],['V3 (podmnožina obsahu)',t.serviceV3]].map(([k,s])=>'| '+[k,s.expectedValues,s.compared,s.matched,s.different,s.unverifiable,s.agreementPercent===null?'N/A':s.agreementPercent+' %'].join(' | ')+' |'), '', 'Nemapované výnimky (jednostranné alebo bez preukázaného mapovania): '+t.unmappedExceptions,
        '', '## Identity', '', '| Agenda | Iba D1 | Iba Notion (platné ID) | Bez ID | Neplatné ID | Nekanonické ID | Duplicitné ID |', '|---|---:|---:|---:|---:|---:|---:|',
        ...report.agendas.map(a=>'| '+[a.agenda,...['d1Only','notionOnly','missing','invalid','noncanonical','duplicates'].map(k=>a.identities?.[k]?.length??'?')].join(' | ')+' |'), '', 'Dôvody neoveriteľných obsahových hodnôt: '+JSON.stringify(report.unverifiableReasons??{}), '', 'Dôvody neoveriteľných mapovaných výnimiek: '+JSON.stringify(report.exceptionUnverifiableReasons??{}));
    }
    if(strict)summary.push('', '## Prísna kontrola migrácie', '', 'Iba overené aktívne páry; položky výlučne v D1 sa nemažú. Neúplný rozsah nepreukazuje zhodu.', '',
      '| Agenda | Bez registra | Konflikt registra | Odstránené v zdroji | Odstránené v D1 | Polia mimo kategórie |', '|---|---:|---:|---:|---:|---:|',
      ...report.agendas.map(a=>'| '+[a.agenda,...['noRegistry','registryConflicts','tombstonedSources','tombstonedD1'].map(k=>a.identities?.[k]?.length??'?'),a.notApplicable??'?'].join(' | ')+' |'));
    summary.push('', '## Klasifikácia podľa V4', '', 'Priama zhoda = pôvodný audit aj V4 súhlasia (pôvodný audit už dekóduje typy); normalizovaná zhoda = V4 súhlasí, pôvodný audit nie. Chyby normalizácie a chyby čítania sú samostatné.', '', '| Agenda | Rozsah | Priama zhoda | Po normalizácii V4 | Skutočný rozdiel | Chyba normalizácie | Neoveriteľné čítanie |', '|---|---|---:|---:|---:|---:|---:|',
      ...[...report.agendas,...(report.totals?[{agenda:'SPOLU',...report.totals}]:[])].flatMap(a=>['content','exceptions'].map(k=>'| '+[a.agenda,k,a[k].matchedDirect,a[k].matchedNormalized,a[k].different,a[k].normalizationErrors,a[k].unverifiable].join(' | ')+' |')));
    const normalizationByCode={};
    for(const e of report.normalizationErrors){
      const key=e.source+':'+e.reason;
      normalizationByCode[key]=(normalizationByCode[key]??0)+1;
    }
    report.normalizationByCode=normalizationByCode;
    // Only allowlisted codes and counters reach the unencrypted output.
    summary.push('', '## Príčiny chýb normalizácie', '', '| Zdroj | Kód | Počet |', '|---|---|---:|',
      ...Object.entries(normalizationByCode).sort((a,b)=>b[1]-a[1]).map(([k,n])=>'| '+k.replace(':',' | ')+' | '+n+' |'));
    console.log('AUDIT_NORMALIZATION_CODES '+JSON.stringify(normalizationByCode));
    const summaryOnly=summary.join('\n')+'\n';
    const safeEntry=e=>({agenda:e.agenda,id:e.id,fieldId:e.fieldId,fieldName:e.fieldName});
    const safeRows=[...report.differences,...report.exceptionDifferences];
    summary.push('', '## Skutočné rozdiely (bez hodnôt)', '', '| Agenda | Psipedia ID | Pole |', '|---|---:|---|', ...safeRows.map(e=>'| '+[e.agenda,e.id,e.fieldName.replaceAll('|','\\|')].join(' | ')+' |'));
    summary.push('', '## Chyby normalizácie (bez hodnôt)', '', '| Agenda | Psipedia ID | Pole | Zdroj | Kód |', '|---|---:|---|---|---|', ...report.normalizationErrors.map(e=>'| '+[e.agenda,e.id,e.fieldName.replaceAll('|','\\|'),e.source,e.reason].join(' | ')+' |'));
    if(process.env.GITHUB_EVENT_NAME!=='push') for(const e of safeRows)console.log('AUDIT_DIFFERENCE '+JSON.stringify(safeEntry(e)));
    if(process.env.GITHUB_EVENT_NAME!=='push') for(const e of report.normalizationErrors)console.log('AUDIT_NORMALIZATION_ERROR '+JSON.stringify({...safeEntry(e),source:e.source,code:e.reason}));
    writeFileSync(out+'/report.json',JSON.stringify(report,null,2)+'\n');
    const md=process.env.GITHUB_EVENT_NAME==='push'?summaryOnly:summary.join('\n')+'\n';
    writeFileSync(out+'/summary.md',md);
    if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summaryOnly);
  };
  try{
    assertMigrationAuditTrigger(strict?'profiles':'legacy-profiles');
    const config=read('config/cloudflare-resources.json');
    if(config.d1?.database_name!=='psipedia-sk-db'||!uuid(config.d1.database_id)||!config.account_id)fail('INVALID_D1_CONFIG');
    const tokens=[...new Set([process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
    if(!tokens.length||!process.env.CLOUDFLARE_API_TOKEN)fail('MISSING_EXISTING_SECRETS');
    const a=contract(),api=reader(config,tokens,process.env.CLOUDFLARE_API_TOKEN),relationIndex=new Map(),loaded=[];
    const registry=strict?await scanMigrationIdentity(api):null;
    // Load both identity sides first; relation exceptions can resolve IDs across agendas.
    for(const agenda of Object.values(a)){
      const s={agenda:agenda.agenda,d1Records:null,notionRecords:null,paired:null,mappedFields:agenda.fields.length,content:stats(),exceptions:stats(),serviceV3:stats(),unmappedExceptionValues:0,identities:null,technicalExceptions:agenda.technical};
      report.agendas.push(s);
      const [n,d]=await Promise.allSettled([scanNotion(agenda,api),scanIds(agenda,api)]);
      if(n.status==='fulfilled')s.notionRecords=n.value.length;else report.errors.push({agenda:s.agenda,source:'notion',reason:errorCode(n.reason)});
      if(d.status==='fulfilled')s.d1Records=d.value.length;else report.errors.push({agenda:s.agenda,source:'D1 identities',reason:errorCode(d.reason)});
      if(n.status!=='fulfilled'||d.status!=='fulfilled'){s.coverage='UNKNOWN_PAIRS';continue;}
      const r=strict?reconcileStrict(agenda,n.value,d.value,registry):reconcile(agenda,n.value,d.value);s.paired=r.pairs.length;s.identities=r.issues;
      if(strict)s.notApplicable=0;
      for(const [pageId,id] of r.pageIndex)relationIndex.set(pageId,{agenda:s.agenda,id});
      loaded.push({agenda,s,...r,ids:d.value});
    }
    for(const {agenda:a,s,pairs,ids} of loaded){
      const tables=new Map();
      for(const [table,cols] of tableSpecs(a)){
        try{tables.set(table,{data:await scanTable(api,table,cols)});}
        catch(e){const error=errorCode(e);tables.set(table,{error});report.errors.push({agenda:s.agenda,table,reason:error});}
      }
      const root=tables.get(a.d1Table);
      if(root?.data&&(ids.some(id=>!root.data.has(id))||[...root.data.keys()].some(id=>id>0&&!ids.includes(id))))report.errors.push({agenda:s.agenda,reason:'D1_ROOT_CHANGED_DURING_READ'});
      const propMap=page=>new Map(Object.values(page.properties).map(p=>[norm(p.id),p]));
      for(const pair of pairs){
        const props=propMap(pair.page),db=snapshotDb(tables,pair.id);
        const inScope=strict&&a.agenda==='directory'?directoryApplicability(a,props):null;
        const ctx={helpCategory:root?.data?.get(pair.id)?.[0]?.category,defaultHelpActionLabel,pageToId:(agenda,pageId)=>{const target=relationIndex.get(pageId);return target?.agenda===agenda?target.id:undefined;}};
        for(const m of a.fields){
          const scoped=Boolean(m.f.category||m.f.categories||m.f.optionId);
          if(strict&&a.agenda==='directory'&&scoped&&inScope&&!inScope(m.f)){s.notApplicable++;continue;}
          const stat=m.exception?s.exceptions:s.content;
          const bad=m.exception?report.exceptionUnverifiable:report.unverifiable;
          const dif=m.exception?report.exceptionDifferences:report.differences;
          stat.expectedValues++;
          const v3=m.f.sql.table==='service_profile_option_choices'?s.serviceV3:null;
          if(v3)v3.expectedValues++;
          const e=entry(a,pair,m);
          let dr,nr,p,admin,priorMatch=false;const reasons=[];
          if(strict&&a.agenda==='directory'&&scoped&&!inScope)reasons.push('NOTION_DIRECTORY_SCOPE_NOT_READ');
          // Keep the earlier audit's comparator only as a baseline for classification;
          // it does not determine the V4 result or suppress codec errors.
          try{p=await fullProperty(api,pair.page,props.get(norm(m.notionPropertyId)));}catch(x){reasons.push('Notion:'+errorCode(x));}
          if(!p||(strict&&(p.type!==m.actualType||!own(p,p.type))))reasons.push('NOTION_PROPERTY_NOT_READ');
          const needed=[a.d1Table,m.f.sql.table,...(m.adminFieldId==='directory.focus'&&ctx.helpCategory==='kynologicke-kluby'?['directory_profile_public_facts']:[])];
          for(const table of new Set(needed))if(!tables.has(table)||tables.get(table).error)reasons.push('D1_TABLE_NOT_READ');
          if(reasons.length){
            stat.unverifiable++;if(v3)v3.unverifiable++;bad.push({...e,reasons});continue;
          }
          try{dr=rawD1(m.f,tables,pair.id);nr=rawNotion(p);priorMatch=equivalent(m,d1Value(m,dr),notionValue(m,p,relationIndex));}catch{/* V4 is authoritative; old baseline may reject an otherwise valid field. */}
          let result,stage='D1_READ';
          try{
            const snapshot=await readProfileValues(db,a.agenda,pair.id,[m.v4]);
            admin=snapshot.values[m.adminFieldId];
            stage='COMPARE';
            result=classify(m,admin,p,ctx,priorMatch);
          }catch(x){
            stat.normalizationErrors++;if(v3)v3.normalizationErrors++;
            report.normalizationErrors.push({...e,reason:normalizationCode(x),source:normalizationSource(m,admin,ctx,stage),d1:dr??null,notion:nr??null,admin:admin??null,notionProperty:p});continue;
          }
          stat.compared++;if(v3)v3.compared++;
          stat[result]++;if(v3)v3[result]++;
          if(result!=='different'){stat.matched++;if(v3)v3.matched++;continue;}
          dif.push({...e,d1:dr??null,notion:nr??null,admin,notionProperty:p,priorMatch});
        }
        // Unmapped exceptions are intentionally not guessed or counted as content discrepancies.
        for(const {f,candidates} of a.unmapped){
          s.unmappedExceptionValues++;
          let value=null,reason='NO_CANONICAL_NOTION_MAPPING',d1Read=false;
          try{value=rawD1(f,tables,pair.id);d1Read=true;}catch(x){reason+=';D1:'+errorCode(x);}
          const notions=candidates.map(p=>{
            const id=p.notionApiPropertyId;let value=null,read=false;
            try{value=rawNotion(props.get(norm(id)));read=true;}catch{}
            return {propertyId:id,name:p.name,value,read};
          });
          report.unmappedExceptions.push({agenda:a.agenda,id:pair.id,name:titleOf(pair.page),notionPageId:pair.page.id,fieldId:f.id,fieldName:f.adminLabel,d1:value,d1Read,notionCandidates:notions,reason});
        }
        // Preserve the actual Notion values for legacy/technical exception properties that have no canonical mapping.
        for(const p of a.notionOnly){
          s.unmappedExceptionValues++;
          let value=null,notionRead=false;try{value=rawNotion(props.get(norm(p.notionApiPropertyId)));notionRead=true;}catch{}
          report.unmappedExceptions.push({agenda:a.agenda,id:pair.id,name:titleOf(pair.page),notionPageId:pair.page.id,fieldId:null,fieldName:p.name,notionPropertyId:p.notionApiPropertyId,d1:null,d1Read:false,notion:value,notionRead,reason:'NO_CANONICAL_D1_MAPPING'});
        }
        for(const f of a.technicalValues){
          s.unmappedExceptionValues++;
          let value=null,d1Read=false,reason='NO_CANONICAL_NOTION_MAPPING';
          try{value=rawD1({sql:{table:f.table,column:f.column}},tables,pair.id);d1Read=true;}catch(x){reason+=';D1:'+errorCode(x);}
          report.unmappedExceptions.push({agenda:a.agenda,id:pair.id,name:titleOf(pair.page),notionPageId:pair.page.id,fieldId:a.agenda+'.technical.'+f.key,fieldName:f.key,d1:value,d1Read,notion:null,notionRead:false,reason});
        }
      }
      finalize(s.content);finalize(s.exceptions);finalize(s.serviceV3);
      s.coverage=(s.content.unverifiable||s.exceptions.unverifiable||s.content.normalizationErrors||s.exceptions.normalizationErrors)?'INCOMPLETE':'COMPARED';
      console.log('AUDIT_COUNTS '+JSON.stringify({agenda:s.agenda,d1:s.d1Records,notion:s.notionRecords,paired:s.paired,content:s.content,exceptions:s.exceptions}));
    }
    if(strict){
      try{if((await scanMigrationIdentity(api)).serialized!==registry.serialized)report.errors.push({reason:'D1_REGISTRY_CHANGED_DURING_READ'});}
      catch(e){report.errors.push({reason:errorCode(e)});}
    }
    report.totals={content:sumStats(report.agendas,'content'),exceptions:sumStats(report.agendas,'exceptions'),serviceV3:sumStats(report.agendas,'serviceV3'),unmappedExceptions:report.unmappedExceptions.length};
    report.unverifiableReasons=reasonCounts(report.unverifiable);
    report.exceptionUnverifiableReasons=reasonCounts(report.exceptionUnverifiable);
    const identityAmbiguity=report.agendas.some(a=>a.identities?.duplicates.length||a.identities?.invalid.length||a.identities?.noncanonical.length);
    const incomplete=report.errors.length||loaded.length!==8||identityAmbiguity||(strict&&strictCoverageIncomplete(report.agendas))||report.totals.content.unverifiable||report.totals.exceptions.unverifiable||report.totals.content.normalizationErrors||report.totals.exceptions.normalizationErrors||!report.totals.content.compared||report.agendas.some(a=>!a.paired);
    if(incomplete){
      report.status='INCOMPLETE';
      if(report.totals.content.agreementPercent===100)report.totals.content.agreementPercent=null;
      process.exitCode=1;
    }else report.status=report.totals.content.different||report.totals.exceptions.different?'MAPPED_DIFFERENCES':'MAPPED_CONTENT_MATCH';
    if(strict){
      for(const row of [...report.agendas,report.totals])for(const field of ['content','exceptions','serviceV3'])
        if(incomplete&&row[field]?.agreementPercent===100)row[field].agreementPercent=null;
      report.strictMappedParity=!incomplete&&report.status==='MAPPED_CONTENT_MATCH';
    }
    console.log('AUDIT_V4_TOTALS '+JSON.stringify(report.totals));
    // Even mapped content agreement does not imply exception agreement or identical databases.
    report.completeAllValues=report.status==='MAPPED_CONTENT_MATCH'&&!report.totals.exceptions.different&&!report.totals.exceptions.unverifiable&&!report.unmappedExceptions.length&&report.agendas.every(a=>Object.values(a.identities).every(v=>!v.length));
  }catch(e){report.errors.push({reason:errorCode(e)});process.exitCode=1;}
  finally{save();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv[2]==='--self-test')selfTest();else run(process.argv[2]==='--strict-migration'||process.env.NOTION_PROFILE_AUDIT_STRICT_MIGRATION==='true').catch(()=>{console.error('AUDIT_REPORT_WRITE_FAILED');process.exitCode=1;});
}

// Reuse the read-only reader and mapping contract in the explicitly scoped one-time tool.
export { contract, read, norm, uuid, reader, request, scanNotion, scanIds, reconcile, reconcileStrict, scanMigrationIdentity, migrationIdentityIndex, directoryApplicability, strictCoverageIncomplete, tableSpecs, scanTable, rawD1, d1Value, fullProperty, rawNotion, errorCode, sleep };
