// One-time Admin -> Notion reconciliation; no SQL writes, no V4 runtime.
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { contract, read, norm, uuid, reader, request, scanNotion, scanIds, reconcile, tableSpecs, scanTable, rawD1, d1Value, fullProperty, rawNotion, errorCode, sleep } from './notion-profile-readonly-content-audit.mjs';

const FIELDS = new Set([
  'directory.imageUrl','directory.gallery','directory.seo.ogImage','directory.relations.breedIds','directory.relations.clubIds',
  'breeds.imageUrl','events.imageUrl','events.seo.ogImage',
  'adoptions.mainImage','adoptions.gallery','adoptions.breedId','adoptions.organizationId',
  'lost-found.mainImage','lost-found.gallery','lost-found.breedId','lost-found.breedUnknown',
  'organizations.imageUrl','other-help.imageUrl','other-help.seo.ogImage'
]);
const RELATIONS = {
  'directory.relations.breedIds':'breeds','directory.relations.clubIds':'directory',
  'adoptions.breedId':'breeds','adoptions.organizationId':'organizations','lost-found.breedId':'breeds'
};
const STATUS = {
  directory:{draft:'Koncept',published:'Publikované',archived:'Archív'},
  eshops:{draft:'Koncept',published:'Publikované',archived:'Archív'},
  'other-help':{draft:'draft',published:'published'},
  'lost-found':Object.fromEntries(['DRAFT','PENDING','ACTIVE','RESOLVED','EXPIRED','REJECTED','ARCHIVED'].map(v=>[v,v]))
};
const origin='https://psipedia.sk/';
const fail=code=>{throw Error(code);};
const blank=v=>v===null||v==='';
function absolute(v){
  if(blank(v))return null;
  if(typeof v!=='string'||!v.trim())fail('INVALID_IMAGE_URL');
  let u;try{u=new URL(v.trim(),origin);}catch{fail('INVALID_IMAGE_URL');}
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)fail('INVALID_IMAGE_URL');
  if(u.href.length>2000)fail('URL_TOO_LONG');
  return u.href;
}
function rich(s){
  const a=Array.from(s),out=[];
  // Notion limits each text item to 2000 UTF-16 code units; 100 items per array.
  let chunk='';
  for(const ch of a){if(chunk.length+ch.length>2000){out.push({type:'text',text:{content:chunk}});chunk='';}chunk+=ch;}
  if(chunk)out.push({type:'text',text:{content:chunk}});
  if(out.length>100)fail('RICH_TEXT_TOO_LONG');
  return out;
}
function scopedContract(){
  const agendas=contract(),catalog=read('docs/notion-profile-field-catalog-v4.json');
  const found=new Set();
  for(const a of Object.values(agendas)){
    a.fields=a.fields.filter(m=>FIELDS.has(m.adminFieldId));
    for(const m of a.fields){
      found.add(m.adminFieldId);
      const expected=RELATIONS[m.adminFieldId]?'relation':m.adminFieldId.endsWith('.gallery')?'rich_text':m.adminFieldId.endsWith('.breedUnknown')?'checkbox':'url';
      if(m.actualType!==expected)fail('TARGET_MAPPING_TYPE_CHANGED');
    }
    if(Object.hasOwn(STATUS,a.agenda)){
      const id=a.agenda+'.status';
      const f=catalog.fields.find(x=>x.id===id);
      const candidates=a.old.properties.filter(p=>p.name==='Psipedia stav'&&p.legacyOrWorkflowAdminFieldIds?.includes(id)&&p.notionApiPropertyId);
      if(!f?.productionSchemaVerified||f.sql.table!==a.d1Table||f.sql.column!=='status'||candidates.length!==1)fail('STATUS_MAPPING_UNVERIFIED');
      const p=candidates[0],expected=['directory','eshops'].includes(a.agenda)?'select':'rich_text';
      if(p.notionApiType!==expected)fail('STATUS_MAPPING_TYPE_CHANGED');
      a.fields.push({adminFieldId:id,actualType:expected,notionPropertyId:p.notionApiPropertyId,options:p.options,f,status:true});
    }
    if(new Set(a.fields.map(m=>norm(m.notionPropertyId))).size!==a.fields.length)fail('DUPLICATE_TARGET_PROPERTY');
    a.unmapped=[];a.technicalValues=[];
  }
  if(found.size!==FIELDS.size||Object.values(agendas).reduce((n,a)=>n+a.fields.length,0)!==23)fail('TARGET_MAPPING_COUNT_CHANGED');
  return agendas;
}
const prop=(page,id)=>Object.values(page.properties??{}).find(p=>norm(p.id)===norm(id));
function desired(a,m,raw,targets){
  const v=d1Value(m,raw);
  if(m.status){
    const labels=STATUS[a.agenda];
    if(!Object.hasOwn(labels,v))fail('UNMAPPED_PUBLICATION_STATUS');
    const label=labels[v];
    if(m.actualType==='select'){
      const option=m.options?.find(o=>o.name===label);
      if(!option?.notionApiOptionId)fail('MISSING_STATUS_OPTION');
      return option.notionApiOptionId;
    }
    return label;
  }
  if(m.actualType==='url')return absolute(v);
  if(m.actualType==='rich_text'){
    if(v!==null&&!Array.isArray(v))fail('INVALID_GALLERY');
    return (v??[]).map(x=>{const url=absolute(x);if(!url)fail('EMPTY_GALLERY_ITEM');return url;}).join('\n');
  }
  if(m.actualType==='checkbox'){
    if(v!==0&&v!==1)fail('INVALID_CHECKBOX');
    return v===1;
  }
  if(m.actualType==='relation'){
    const ids=Array.isArray(v)?v:v===null?[]:[v];
    const pages=ids.map(id=>{
      if(!Number.isSafeInteger(id)||id<=0)fail('INVALID_RELATION_ID');
      const target=targets.get(RELATIONS[m.adminFieldId])?.get(id);
      if(!target)fail('MISSING_UNIQUE_RELATION_TARGET');
      return target;
    });
    if(pages.length>100||new Set(pages).size!==pages.length)fail('INVALID_RELATION_LIST');
    return pages.sort();
  }
  fail('UNSUPPORTED_TARGET_TYPE');
}
function current(m,p){
  if(!p||p.type!==m.actualType)fail('LIVE_PROPERTY_TYPE_CHANGED');
  if(m.actualType==='relation'){
    if(p.has_more)fail('TRUNCATED_RELATION');
    return rawNotion(p).sort();
  }
  if(m.actualType==='select')return p.select?.id??null;
  const v=rawNotion(p);
  if(m.actualType==='url')return blank(v)?null:v;
  return v;
}
function payload(m,value){
  switch(m.actualType){
    case 'url':return {url:value};
    case 'rich_text':return {rich_text:rich(value)};
    case 'checkbox':return {checkbox:value};
    case 'relation':return {relation:value.map(id=>({id}))};
    case 'select':return {select:{id:value}};
    default:fail('UNSUPPORTED_TARGET_TYPE');
  }
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function selfTest(){
  const a=scopedContract();
  assert.equal(FIELDS.size,19);
  assert.equal(absolute('/media/a.webp'),'https://psipedia.sk/media/a.webp');
  assert.equal(absolute('https://example.com/a.jpg'),'https://example.com/a.jpg');
  assert.equal(absolute(''),null);
  assert.throws(()=>absolute('javascript:alert(1)'));
  assert.throws(()=>absolute('https://user:pass@example.com/a'));
  const gal=a.adoptions.fields.find(m=>m.adminFieldId==='adoptions.gallery');
  assert.equal(desired(a.adoptions,gal,'["/media/b.webp","/media/a.webp"]',new Map()),'https://psipedia.sk/media/b.webp\nhttps://psipedia.sk/media/a.webp');
  assert.deepEqual(payload(gal,''),{rich_text:[]});
  assert.equal(rich('a'.repeat(2001)).length,2);
  const rel=a.adoptions.fields.find(m=>m.adminFieldId==='adoptions.organizationId');
  assert.throws(()=>desired(a.adoptions,rel,7,new Map()));
  assert.deepEqual(desired(a.adoptions,rel,7,new Map([['organizations',new Map([[7,'page-7']])]])),['page-7']);
  assert.deepEqual(desired(a.adoptions,rel,null,new Map()),[]);
  const status=a.directory.fields.find(m=>m.status);
  assert.equal(desired(a.directory,status,'published',new Map()),status.options.find(o=>o.name==='Publikované').notionApiOptionId);
  assert.throws(()=>desired(a.directory,status,'ACTIVE',new Map()));
  assert(!a.adoptions.fields.some(m=>m.status));
  assert(!Object.values(a).flatMap(a=>a.fields).some(m=>/alt|source|logo/i.test(m.adminFieldId)));
  console.log('One-time reconciliation mapping and payload tests passed');
}
async function run(){
  if(process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_REPOSITORY!=='investradarsk/psipedia-sk')fail('MANUAL_MAIN_ONLY');
  const config=read('config/cloudflare-resources.json');
  if(config.d1?.database_name!=='psipedia-sk-db'||!uuid(config.d1.database_id)||!config.account_id)fail('INVALID_D1_CONFIG');
  const tokens=[...new Set([process.env.NOTION_SCHEMA_TOKEN,process.env.NOTION_SCHEMA_FALLBACK_TOKEN].filter(Boolean))];
  if(!tokens.length||!process.env.CLOUDFLARE_API_TOKEN)fail('MISSING_EXISTING_SECRETS');
  const agendas=scopedContract(),api=reader(config,tokens,process.env.CLOUDFLARE_API_TOKEN);
  const counts={},loaded=[],targets=new Map(),errors=[];
  const issue=(a,id,field,e)=>{errors.push({agenda:a,id,field,error:errorCode(e)});console.error(JSON.stringify(errors.at(-1)));};
  // Separate strictly scoped Notion requests. D1 access is only through the audit SELECT reader.
  async function notion(method,path,body){
    if(method==='PATCH'&&!/^\/pages\/[0-9a-f-]{36}$/i.test(path))fail('INVALID_WRITE_PATH');
    if(method==='GET'&&!/^\/(?:pages|data_sources)\/[0-9a-f-]{36}$/i.test(path))fail('INVALID_READ_PATH');
    await sleep(350);
    let response;
    for(const token of tokens){
      response=await request('https://api.notion.com/v1'+path,token,method,body,true);
      if(response.ok||![401,403,404].includes(response.status))break;
    }
    if(!response?.ok)fail('NOTION_'+method+'_HTTP_'+(response?.status??'UNKNOWN'));
    return response.json();
  }
  try{
    // Preflight every target schema and every identity before the first write.
    for(const a of Object.values(agendas)){
      const schema=await notion('GET','/data_sources/'+a.dataSourceId);
      if(schema.id!==a.dataSourceId)fail('DATA_SOURCE_ID_CHANGED');
      const identity=prop(schema,a.identityPropertyId);
      if(identity?.type!=='rich_text')fail('IDENTITY_TYPE_CHANGED');
      for(const m of a.fields){
        const p=prop(schema,m.notionPropertyId);
        if(!p||p.type!==m.actualType)fail('LIVE_TARGET_SCHEMA_CHANGED');
        if(m.actualType==='relation'&&p.relation?.data_source_id!==agendas[RELATIONS[m.adminFieldId]].dataSourceId)fail('RELATION_TARGET_SCHEMA_CHANGED');
        if(m.actualType==='select'){
          for(const label of Object.values(STATUS[a.agenda])){
            const old=m.options.find(o=>o.name===label);
            if(!old||!p.select.options.some(o=>o.name===label&&o.id===old.notionApiOptionId))fail('LIVE_STATUS_OPTION_CHANGED');
          }
        }
      }
      const pages=await scanNotion(a,api),ids=await scanIds(a,api);
      const r=reconcile(a,pages,ids);
      const invalidIds=new Set(r.issues.noncanonical.map(x=>x.id));
      const pairs=r.pairs.filter(p=>!invalidIds.has(p.id));
      counts[a.agenda]={paired:pairs.length,unpairedD1:r.issues.d1Only.length,unpairedNotion:r.issues.notionOnly.length+r.issues.missing.length,ambiguous:r.issues.duplicates.length+r.issues.invalid.length+r.issues.noncanonical.length,compared:0,unchanged:0,verifiedWrites:0,failed:0};
      for(const id of invalidIds)issue(a.agenda,id,'identity',Error('NONCANONICAL_IDENTITY'));
      for(const x of r.issues.duplicates)issue(a.agenda,x.id,'identity',Error('DUPLICATE_IDENTITY'));
      for(const x of r.issues.invalid)issue(a.agenda,null,'identity',Error('INVALID_IDENTITY'));
      targets.set(a.agenda,new Map(pairs.map(p=>[p.id,p.page.id])));
      const tables=new Map(),specs=tableSpecs(a);
      if(!specs.has(a.d1Table))specs.set(a.d1Table,new Set(['id']));
      for(const [table,cols] of specs)tables.set(table,{data:await scanTable(api,table,cols)});
      const root=tables.get(a.d1Table).data;
      if(ids.some(id=>!root.has(id))||[...root.keys()].some(id=>id>0&&!ids.includes(id)))fail('D1_ROOT_CHANGED_DURING_READ');
      loaded.push({a,pairs,tables});
    }
    for(const {a,pairs,tables} of loaded){
      const s=counts[a.agenda];
      for(const {id,page} of pairs){
        const changes=[];
        for(const m of a.fields){
          try{
            const value=desired(a,m,rawD1(m.f,tables,id),targets);
            const p=await fullProperty(api,page,prop(page,m.notionPropertyId));
            const before=current(m,p);
            s.compared++;
            if(equal(before,value)){s.unchanged++;continue;}
            changes.push({m,value,body:payload(m,value)});
          }catch(e){s.failed++;issue(a.agenda,id,m.adminFieldId,e);}
        }
        if(!changes.length)continue;
        // Re-read page before writing: identity may not move, archived pages must not be changed.
        let pending=changes;
        try{
          const fresh=await notion('GET','/pages/'+page.id);
          if(fresh.archived||fresh.in_trash||fresh.parent?.data_source_id!==a.dataSourceId||rawNotion(prop(fresh,a.identityPropertyId))!==String(id))fail('PAGE_IDENTITY_CHANGED');
          pending=[];
          for(const x of changes){
            const p=await fullProperty(api,fresh,prop(fresh,x.m.notionPropertyId));
            if(equal(current(x.m,p),x.value))s.unchanged++;
            else pending.push(x);
          }
          if(!pending.length)continue;
          await notion('PATCH','/pages/'+page.id,{properties:Object.fromEntries(pending.map(x=>[x.m.notionPropertyId,x.body]))});
          const after=await notion('GET','/pages/'+page.id);
          if(after.archived||after.in_trash||after.parent?.data_source_id!==a.dataSourceId||rawNotion(prop(after,a.identityPropertyId))!==String(id))fail('VERIFY_IDENTITY_CHANGED');
          for(const x of pending){
            try{
              const p=await fullProperty(api,after,prop(after,x.m.notionPropertyId));
              if(!equal(current(x.m,p),x.value))fail('VERIFY_MISMATCH');
              s.verifiedWrites++;
            }catch(e){s.failed++;issue(a.agenda,id,x.m.adminFieldId,e);}
          }
        }catch(e){
          // A failed/ambiguous request is not counted as a verified write.
          for(const x of pending.length?pending:changes){s.failed++;issue(a.agenda,id,x.m.adminFieldId,e);}
        }
      }
      console.log(a.agenda,JSON.stringify(s));
    }
  }catch(e){issue('preflight-or-run',null,null,e);}
  finally{
    const rows=Object.entries(counts),total=key=>rows.reduce((n,[,s])=>n+s[key],0);
    const md=['# Jednorazové zosúladenie Admin → Notion','',
      '| Agenda | Páry | Porovnané | Zhodné / preskočené | Zapísané a overené | Chyby polí | Iba D1 | Iba Notion / bez ID | Nejednoznačné identity |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...rows.map(([a,s])=>'| '+[a,s.paired,s.compared,s.unchanged,s.verifiedWrites,s.failed,s.unpairedD1,s.unpairedNotion,s.ambiguous].join(' | ')+' |'),
      '', 'Overené zápisy: '+total('verifiedWrites'), 'Preskočené zhodné hodnoty: '+total('unchanged'),
      'Chyby celkom (vrátane identít a preflightu): '+errors.length,
      '', 'D1 iba SELECT. Žiadne nové profily, polia ani migrácie. ALT, zdroje, logá, redakčné a adopčné stavy nedotknuté.',
      'Nespárované profily neboli upravené. Overenie zápisu je voči načítanému snapshotu D1; počas behu neupravovať dotknuté profily.'].join('\n')+'\n';
    console.log(md);
    if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);
    if(errors.length||loaded.length!==8)process.exitCode=1;
  }
}
if(process.argv[2]==='--self-test')selfTest();
else run().catch(e=>{console.error(errorCode(e));process.exitCode=1;});
