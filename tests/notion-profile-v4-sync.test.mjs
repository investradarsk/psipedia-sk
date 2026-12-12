import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {buildProfileContract,encodeNotion,notionToAdmin as notionToAdminForTest} from '../lib/notion-profile-v4-values.mjs';
import {pushProfile,pullProfile,propertyId,v4InboundCallDetails,v4InboundDiagnosticCause} from '../lib/notion-profile-v4-sync.mjs';
import {createV4Runtime} from '../lib/notion-profile-v4-ports.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../docs/'+p,import.meta.url),'utf8'));
const catalog=read('notion-profile-field-catalog-v4.json'),mapping=read('notion-profile-v4-step-4-mapping.json'),snapshot=read('notion-profile-sync-v4-step-3-schema-snapshot.json');
const contract=buildProfileContract(catalog,mapping,snapshot);
const field=id=>contract.find(m=>m.adminFieldId===id);
const names={directory:['directory.name','directory.excerpt'],breeds:['breeds.name','breeds.intro'],events:['events.title','events.excerpt'],adoptions:['adoptions.name','adoptions.shortDescription'],'lost-found':['lost-found.dogName','lost-found.shortDescription'],organizations:['organizations.name','organizations.shortDescription'],'other-help':['other-help.title','other-help.excerpt'],eshops:['eshops.name','eshops.description']};
function fixture(fields,initial){
 const admin={...initial},remote={},writes=[],patches=[],page={id:'test'};
 for(const m of fields)remote[m.notionPropertyId]=encodeNotion(m,admin[m.adminFieldId]);
 const port={
  readProperty:async(_page,m)=>structuredClone(remote[m.notionPropertyId]),
  patchPage:async(_page,p)=>{patches.push(Object.keys(p));Object.assign(remote,structuredClone(p));},
  writeFields:async delta=>{writes.push(delta.map(x=>x.mapping.adminFieldId));for(const x of delta)admin[x.mapping.adminFieldId]=x.value;},
 };
 return {admin,writes,patches,remote,edit:(m,v)=>{remote[m.notionPropertyId]=encodeNotion(m,v);},
 push:()=>pushProfile({fields,adminValues:admin,page,port}),pull:()=>pullProfile({fields,adminValues:admin,page,port})};
}
for(const [agenda,ids] of Object.entries(names))test(agenda+' whole profile both directions; equal echo is a no-op',async()=>{
 const [a,b]=ids.map(field),f=fixture([a,b],{[ids[0]]:'Pôvodný',[ids[1]]:'Text'});
 f.admin[ids[0]]='Admin';assert.equal((await f.push()).written,2);
 assert.deepEqual(f.patches[0],[a.notionPropertyId,b.notionPropertyId]);
 assert.equal((await f.pull()).written,0);
 f.edit(a,'Notion');f.edit(b,'');assert.equal((await f.pull()).written,2);
 assert.deepEqual(f.writes[0],ids);assert.equal(f.admin[ids[1]],'');
 assert.equal((await f.push()).written,0);assert.equal((await f.pull()).written,0);
});
test('whole profile is validated before any Admin save',async()=>{
 const a=field('directory.name'),b=field('directory.excerpt'),f=fixture([a,b],{[a.adminFieldId]:'Old',[b.adminFieldId]:'Text'});
 f.edit(b,'Changed');f.remote[a.notionPropertyId]={title:[]};
 await assert.rejects(f.pull());assert.equal(f.writes.length,0);
});
test('lost-and-found date-only last seen can be repaired from an exact Admin instant',async()=>{
 const lastSeen=field('lost-found.lastSeenDateTime'),eventDate=field('lost-found.eventDate');
 const fields=[eventDate,lastSeen],f=fixture(fields,{[eventDate.adminFieldId]:'2026-11-29',[lastSeen.adminFieldId]:null});
 f.edit(eventDate,'2026-12-01');
 const invalid={date:{start:'2026-11-30',end:null,time_zone:null}};
 f.remote[lastSeen.notionPropertyId]=invalid;
 // Notion must not invent a time or commit a partial profile.
 await assert.rejects(f.pull(),/INVALID_DATETIME/);
 assert.equal(f.writes.length,0);
 assert.equal(f.admin[eventDate.adminFieldId],'2026-11-29');
 // Missing Admin timestamp is not authorization to erase a date.
 await assert.rejects(f.push(),/INVALID_DATETIME/);
 assert.equal(f.patches.length,0);
 assert.deepEqual(f.remote[lastSeen.notionPropertyId],invalid);
 f.admin[eventDate.adminFieldId]='2026-12-01';
 f.admin[lastSeen.adminFieldId]='2026-11-30T15:15:00+01:00';
 assert.equal((await f.push()).written,2);
 assert.deepEqual(f.remote[eventDate.notionPropertyId],{date:{start:'2026-12-01'}});
 assert.deepEqual(f.remote[lastSeen.notionPropertyId],{date:{start:'2026-11-30T14:15:00.000Z'}});
 assert.equal((await f.push()).written,0);
 assert.equal((await f.pull()).written,0);
 // A valid zoned Notion edit and a deliberate clear still round-trip.
 f.edit(lastSeen,'2026-12-01T04:30:00+01:00');
 assert.equal((await f.pull()).written,2);
 assert.equal(f.admin[lastSeen.adminFieldId],'2026-12-01T03:30:00.000Z');
 f.admin[lastSeen.adminFieldId]=null;
 assert.equal((await f.push()).written,2);
 assert.deepEqual(f.remote[lastSeen.notionPropertyId],{date:null});
});
function sqlitePort(){
 const sqlite=new DatabaseSync(':memory:');
 const db={prepare(sql){const stmt=sqlite.prepare(sql);const make=args=>({
  all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args)??null,
  run:async()=>stmt.run(...args),exec:()=>/^\s*SELECT/i.test(sql)?{results:stmt.all(...args)}:{results:[],meta:stmt.run(...args)}
 });return {...make([]),bind:(...args)=>make(args)};},async batch(stmts){sqlite.exec('BEGIN');try{const results=stmts.map(s=>s.exec());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {sqlite,db};
}
test('runtime uses persisted service mapping, Notion API schema patch and never duplicates a column',async()=>{
 const {sqlite,db}=sqlitePort();
 sqlite.exec(readFileSync(new URL('../drizzle/0188_notion_profile_v4_service_columns.sql',import.meta.url),'utf8'));
 const base=contract.filter(m=>m.field.optionId),properties=Object.fromEntries(base.map(m=>[m.name,{id:m.notionPropertyId,type:'select',select:{options:m.options.map(o=>({id:o.id,name:o.name}))}}]));
 let definitions=base.map(m=>({id:m.field.optionId,label:m.name,categories:m.field.categories??['veterinari'],status:'ACTIVE'}));
 const newId='svc.admin.new',newColumn='new-column-id';let creates=0,renames=0;
 const request=async(_path,method,body)=>{
  if(method==='PATCH'){
   const [key,p]=Object.entries(body.properties)[0];
   if(p.select){assert.ok(!properties[key]);properties[key]={id:newColumn,type:'select',select:{options:p.select.options.map((o,i)=>({...o,id:'option-'+i}))}};creates++;}
   else{const name=Object.keys(properties).find(k=>propertyId(properties[k].id)===propertyId(key));assert.ok(name);properties[p.name]=properties[name];delete properties[name];renames++;}
  }
  return {properties};
 };
 const runtime=()=>createV4Runtime({db,request,catalog,mapping,snapshot,loadDefinitions:async()=>definitions,defaultHelpActionLabel:()=>''});
 assert.equal((await runtime().syncCatalog()).plan.filter(x=>x.action==='keep').length,163);
 definitions.push({id:newId,label:'Nová služba',categories:['veterinari'],status:'ACTIVE'});await runtime().syncCatalog();
 assert.equal(creates,1);
 assert.equal(sqlite.prepare('SELECT property_id FROM notion_profile_v4_service_columns WHERE service_id=?').get(newId).property_id,newColumn);
 definitions=definitions.map(d=>d.id===newId?{...d,label:'Premenovaná služba'}:d);await runtime().syncCatalog();assert.equal(renames,1);
 definitions=definitions.map(d=>d.id===newId?{...d,status:'RETIRED'}:d);await runtime().syncCatalog();
 assert.equal((await runtime().fieldsFor('directory')).fields.some(m=>m.field.optionId===newId),false);
 definitions=definitions.map(d=>d.id===newId?{...d,status:'ACTIVE',categories:['treneri']}:d);await runtime().syncCatalog();
 assert.equal((await runtime().fieldsFor('directory')).fields.find(m=>m.field.optionId===newId).notionPropertyId,newColumn);
 assert.equal(creates,1);assert.equal(renames,1);sqlite.close();
});

test('retry pulls the newest complete source profile, not the failed attempt payload',async()=>{
 const a=field('directory.name'),b=field('directory.excerpt');
 const f=fixture([a,b],{[a.adminFieldId]:'Old',[b.adminFieldId]:'Old text'});
 f.edit(a,'First attempt');
 f.edit(b,'First text');
 const failPort={
  readProperty:async(_page,m)=>structuredClone(f.remote[m.notionPropertyId]),
  writeFields:async()=>{throw Error('TEMPORARY_D1_FAILURE');}
 };
 await assert.rejects(pullProfile({fields:[a,b],page:{id:'test'},port:failPort,adminValues:f.admin}),/TEMPORARY_D1_FAILURE/);
 assert.equal(f.admin[a.adminFieldId],'Old');
 f.edit(a,'Newer source');f.edit(b,'Newer text');
 assert.equal((await f.pull()).written,2);
 assert.equal(f.admin[a.adminFieldId],'Newer source');
 assert.equal(f.admin[b.adminFieldId],'Newer text');
 assert.equal((await f.pull()).written,0);
 assert.equal(f.writes.length,1);
});
test('retry pushes the latest Admin values, then an equal replay does not patch',async()=>{
 const a=field('directory.name'),b=field('directory.excerpt');
 const f=fixture([a,b],{[a.adminFieldId]:'Old',[b.adminFieldId]:'Old text'});
 f.admin[a.adminFieldId]='First attempt';
 const failPort={
  readProperty:async(_page,m)=>structuredClone(f.remote[m.notionPropertyId]),
  patchPage:async()=>{throw Error('TEMPORARY_NOTION_FAILURE');}
 };
 await assert.rejects(pushProfile({fields:[a,b],page:{id:'test'},port:failPort,adminValues:f.admin}),/TEMPORARY_NOTION_FAILURE/);
 f.admin[a.adminFieldId]='Newer Admin';f.admin[b.adminFieldId]='Newer text';
 assert.equal((await f.push()).written,2);
 assert.equal(notionToAdminForTest(a,f.remote[a.notionPropertyId]),'Newer Admin');
 assert.equal(notionToAdminForTest(b,f.remote[b.notionPropertyId]),'Newer text');
 assert.equal((await f.push()).written,0);
 assert.equal(f.patches.length,1);
});

test('Admin-created lost-and-found page receives a derived title without changing later pushes',async()=>{
 const source=snapshot.agendas.find(a=>a.agenda==='lost-found');
 const dogName=field('lost-found.dogName');
 const titleId=source.properties.find(p=>p.mappingDisposition==='required_derived_title').notionApiPropertyId;
 const pageId='00000000-0000-0000-0000-000000000033';
 const reportId=14;
 for(const [name,type,title] of [['QA Tami','LOST','QA Tami'],[null,'FOUND','Nájdený pes'],[null,'LOST','Stratený pes']]){
  const row={id:reportId,dog_name:name,type};
  let remote,linkedPage,postCount=0;
  const patches=[];
  const toProperties=props=>Object.fromEntries(Object.entries(props).map(([id,value])=>[id,{id,type:Object.keys(value)[0],...value}]));
  const db={
   prepare(sql){assert.match(sql,/SELECT \* FROM "lost_found_dog_reports" WHERE "id"=\?/);return {bind(id){assert.equal(id,reportId);return row;}};},
   async batch(rows){return rows.map(r=>({results:[{...r}]}));},
  };
  const identityRegistry={
   async byProfile(){return linkedPage;},
   async link(agenda,id,page){assert.deepEqual([agenda,id,page],['lost-found',reportId,pageId]);linkedPage={notion_page_id:page};},
  };
  const request=async(path,method,body)=>{
   if(path==='/data_sources/'+source.dataSourceId+'/query'){
    assert.equal(method,'POST');assert.deepEqual(body.filter,{property:source.identityPropertyId,rich_text:{equals:String(reportId)}});
    return {results:remote?[structuredClone(remote)]:[],has_more:false};
   }
   if(path==='/pages'&&method==='POST'){
    postCount++;
    assert.deepEqual(body.parent,{type:'data_source_id',data_source_id:source.dataSourceId});
    assert.deepEqual(body.properties[titleId],{title:[{text:{content:title}}]});
    assert.deepEqual(body.properties[dogName.notionPropertyId],encodeNotion(dogName,name));
    remote={id:pageId,parent:body.parent,properties:toProperties(body.properties)};
   }else{
    assert.equal(path,'/pages/'+pageId);
    if(method==='PATCH'){
     patches.push(body.properties);
     Object.assign(remote.properties,toProperties(body.properties));
    }else{
     assert.ok(!method||method==='GET');
    }
   }
   return structuredClone(remote);
  };
  const runtime=createV4Runtime({db,request,identityRegistry,catalog,mapping,snapshot,loadDefinitions:async()=>[]});
  assert.equal((await runtime.pushAdmin('lost-found',reportId,true)).written,0);
  assert.equal(postCount,1);
  assert.deepEqual(patches,[]);
  row.dog_name='Nové meno';
  const mapped=mapping.canonicalMappings.filter(m=>m.agenda==='lost-found').map(m=>m.notionPropertyId);
  assert.equal((await runtime.pushAdmin('lost-found',reportId,true)).written,mapped.length);
  assert.equal(patches.length,1);
  assert.deepEqual(Object.keys(patches[0]).sort(),mapped.sort());
  assert.deepEqual(patches[0][dogName.notionPropertyId],encodeNotion(dogName,row.dog_name));
  assert.ok(!Object.hasOwn(patches[0],titleId));
  assert.equal(postCount,1);
  assert.deepEqual(remote.properties[titleId].title,[{text:{content:title}}]);
 }
});

test('V4 deletion resolves exact identities in all eight agendas and rejects ambiguous or foreign pages',async()=>{
 const pageId='00000000-0000-0000-0000-000000000003';
 for(const source of snapshot.agendas){
  const agenda=source.agenda==='help'?'other-help':source.agenda;
  const page={id:pageId,parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{identity:{id:source.identityPropertyId,type:'rich_text',rich_text:[{plain_text:'14'}]}}};
  let result={results:[page],has_more:false};
  const runtime=createV4Runtime({db:{},request:async(path,method,body)=>{
   assert.equal(path,'/data_sources/'+source.dataSourceId+'/query');assert.equal(method,'POST');
   assert.deepEqual(body.filter,{property:source.identityPropertyId,rich_text:{equals:'14'}});
   return result;
  },catalog,mapping,snapshot,loadDefinitions:async()=>[]});
  assert.deepEqual(await runtime.findNotionTarget(agenda,14),{pageId,sourceId:source.dataSourceId,v4:true});
  result={results:[],has_more:false};assert.equal(await runtime.findNotionTarget(agenda,14),null);
  result={results:[page,page],has_more:false};await assert.rejects(runtime.findNotionTarget(agenda,14),/NOTION_IDENTITY_NOT_UNIQUE_OR_MISSING/);
  result={results:[{...page,parent:{type:'data_source_id',data_source_id:'00000000-0000-0000-0000-000000000099'}}],has_more:false};
  await assert.rejects(runtime.findNotionTarget(agenda,14),/NOTION_PAGE_SOURCE_MISMATCH/);
 }
});

test('stable identity registry has exactly three columns and refuses conflicting links',async()=>{
 const {createIdentityRegistry,planIdentityLinks}=await import('../lib/notion-profile-v4-identity.mjs');
 const {sqlite,db}=sqlitePort();
 sqlite.exec(readFileSync(new URL('../drizzle/0189_notion_profile_v4_identity_links.sql',import.meta.url),'utf8'));
 assert.deepEqual(sqlite.prepare('PRAGMA table_info(notion_profile_v4_identity_links)').all().map(r=>r.name),['agenda','profile_id','notion_page_id']);
 const p='00000000-0000-0000-0000-000000000003',q='00000000-0000-0000-0000-000000000004';
 const registry=createIdentityRegistry(db);
 await registry.link('directory',14,p);await registry.link('directory',14,p);
 assert.equal((await registry.byPage(p)).profile_id,14);
 await assert.rejects(registry.link('directory',14,q),/V4_IDENTITY_LINK_CONFLICT/);
 await assert.rejects(registry.link('events',14,p),/V4_IDENTITY_LINK_CONFLICT/);
 const plan=planIdentityLinks('directory',[{pageId:p,value:'14'},{pageId:q,value:''}],[14,15]);
 assert.equal(plan.links.length,1);assert.equal(plan.blank,1);assert.equal(plan.unpairedAdmin,1);
 assert.throws(()=>planIdentityLinks('directory',[{pageId:p,value:'14'},{pageId:q,value:'14'}],[14]),/DUPLICATE/);
 sqlite.close();
});

test('inbound diagnostics distinguish field decode and Admin write without swallowing errors',async()=>{
 const perex=field('directory.excerpt'),remote=encodeNotion(perex,'Návrh'),events=[];
 const mark=(phase,key)=>events.push([phase,key]);
 const page={id:'fixture'},adminValues={'directory.excerpt':''};
 const fail=new Error('D1_ERROR: too many SQL variables at offset 19: SQLITE_ERROR');
 const port={readProperty:async()=>({rich_text:null}),writeFields:async()=>{throw fail;}};
 await assert.rejects(pullProfile({fields:[perex],page,adminValues,port,mark}),/INVALID_RICH_TEXT/);
 assert.deepEqual(events.at(-1),['decode_property','directory.excerpt']);
 port.readProperty=async()=>remote;
 await assert.rejects(pullProfile({fields:[perex],page,adminValues,port,mark}),e=>e===fail);
 assert.deepEqual(events.at(-1),['admin_write',undefined]);
 assert.equal(v4InboundDiagnosticCause(fail),'D1_SQL_PARAMETER_LIMIT');
 assert.equal(v4InboundDiagnosticCause(new Error('Notion API 429: private provider body')),'NOTION_HTTP_429');
 assert.equal(v4InboundDiagnosticCause(new Error('V4_PROPERTY_MISSING:private property detail')),'V4_PROPERTY_MISSING');
 assert.equal(v4InboundDiagnosticCause(new Error('BREED_DRAFT_REQUIRED_RATINGS:private detail')),'BREED_DRAFT_REQUIRED_RATINGS');
 assert.equal(v4InboundDiagnosticCause(new Error('private data or credentials')),'UNCLASSIFIED_ERROR');
});

test('inbound TypeError diagnostics disclose only fixed method names and source coordinates',()=>{
 const e=new TypeError("payload.priceNote?.trim is not a function. PRIVATE");
 e.stack=e.message+"\n    at privateData (/secret/worker.js:42:19)";
 assert.deepEqual(v4InboundCallDetails(e),{call:"trim",location:"worker.js:42:19"});
 const hidden=new TypeError("privateProfileName is not a function");
 hidden.stack="TypeError: "+hidden.message+"\n    at fromProvider (https://private.example/profile:12:34)";
 assert.deepEqual(v4InboundCallDetails(hidden),{});
});

test('verified Directory choice receipt applies its current value without restoring an unrelated Admin clear',async()=>{
 const source=snapshot.agendas.find(a=>a.agenda==='directory');
 const pageId='00000000-0000-0000-0000-000000000033';
 const [touched,cleared]=contract.filter(m=>m.field.optionId&&m.field.categories?.includes('veterinari'));
 const category=field('directory.category'),additional=field('directory.additionalCategories');
 const prop=(m,v)=>({id:m.notionPropertyId,type:m.actualType,...encodeNotion(m,v)});
 const page={id:pageId,parent:{type:'data_source_id',data_source_id:source.dataSourceId},properties:{
  identity:{id:source.identityPropertyId,type:'rich_text',rich_text:[{plain_text:'14'}]},
  category:prop(category,'veterinari'),additional:prop(additional,[]),
  choice:prop(touched,'no'),unrelated:prop(cleared,'yes'),
 }};
 const stale={...page,properties:{...page.properties,choice:prop(touched,'yes')}};
 const rows={directory_profiles:[{id:14,category:'veterinari'}],service_profile_option_choices:[]};
 const writes=[];
 let persist = true;
 const db={prepare(sql){return {all:async()=>({results:[]}),bind:id=>({sql,id})};},batch:async statements=>
  statements.map(({sql,id})=>({results:rows[/FROM "([^"]+)"/.exec(sql)[1]]?.filter(r=>(r.id??r.profile_id)===id)??[]}))};
 const runtime=createV4Runtime({db,catalog,mapping,snapshot,defaultHelpActionLabel:()=>'',loadDefinitions:async()=>
  [touched,cleared].map(m=>({id:m.field.optionId,categories:['veterinari']})),
  request:async(path,method)=>{
   assert.equal(path,'/data_sources/'+source.dataSourceId+'/query');assert.equal(method,'POST');
   return {results:[page],has_more:false};
  },
  writeAdminFields:async(agenda,id,updates)=>{
   assert.equal(agenda,'directory');assert.equal(id,14);
   writes.push(updates.map(x=>[x.mapping.adminFieldId,x.value]));
   if (!persist) return;
   for(const {mapping,value} of updates){
    const optionId=mapping.field.optionId;
    rows.service_profile_option_choices=rows.service_profile_option_choices.filter(r=>r.option_id!==optionId);
    if(value!==null)rows.service_profile_option_choices.push({profile_id:14,option_id:optionId,choice:value});
   }
  }
 });
 const event={type:'page.properties_updated',authors:[{type:'person'}]};
 for(const spelling of [touched.notionPropertyId,propertyId(touched.notionPropertyId)]){
  rows.service_profile_option_choices=[];
  assert.deepEqual(await runtime.pullNotion(stale,event,undefined,[spelling]),{written:1});
  assert.deepEqual(writes.at(-1),[[touched.adminFieldId,'no']]);
 }
 page.properties.choice=prop(touched,null);
 assert.deepEqual(await runtime.pullNotion(stale,event,undefined,[touched.notionPropertyId]),{written:1});
 assert.deepEqual(writes.at(-1),[[touched.adminFieldId,null]]);
 assert.deepEqual(rows.service_profile_option_choices,[]);
 assert.deepEqual(await runtime.pullNotion(stale,event,undefined,[touched.notionPropertyId]),{written:0});
 // Without proven scope the existing full path validates unrelated mapped fields
 // before writing, so this intentionally incomplete fixture must fail.
 await assert.rejects(runtime.pullNotion(stale,event),/V4_PROPERTY_MISSING:directory\./);
 assert.equal(writes.length,3);
 persist = false;
 page.properties.choice = prop(touched, "yes");
 await assert.rejects(
   runtime.pullNotion(stale, event, undefined, [touched.notionPropertyId]),
   { message: "V4_ADMIN_VALUE_NOT_CONFIRMED:" + touched.adminFieldId },
 );
});

test('inbound readback rejects a silent writer no-op, then confirms the actual persisted change',async()=>{
 const m=field('directory.excerpt'),key=m.adminFieldId;
 const page={id:'fixture'},adminValues={[key]:'Old'};
 const remote=encodeNotion(m,'New'),trace=[];
 let actual='Old',writes=0,reads=0,commit=false;
 const port={
  readProperty:async()=>remote,
  writeFields:async updates=>{writes++;if(commit)actual=updates[0].value;}
 };
 const pull=()=>pullProfile({fields:[m],page,port,adminValues,mark:(phase,key)=>trace.push([phase,key]),
  readAdminAfterWrite:async mappings=>{reads++;assert.deepEqual(mappings,[m]);return {[key]:actual};}});
 await assert.rejects(pull(),/V4_ADMIN_VALUE_NOT_CONFIRMED:directory.excerpt/);
 assert.equal(actual,'Old');
 assert.deepEqual(trace.at(-1),['verify_admin_property',key]);
 commit=true;
 assert.deepEqual(await pull(),{written:1});
 assert.equal(actual,'New');
 adminValues[key]=actual;
 assert.deepEqual(await pull(),{written:0});
 assert.deepEqual([writes,reads],[2,2]);
 assert.equal(v4InboundDiagnosticCause(new Error('V4_ADMIN_VALUE_NOT_CONFIRMED:directory.excerpt')),'V4_ADMIN_VALUE_NOT_CONFIRMED');
});

test("valid event times repair malformed destination text in either direction", async () => {
  for (const id of ["events.startTime", "events.endTime"]) {
    const m = field(id);
    const f = fixture([m], { [id]: "06:00" });
    f.remote[m.notionPropertyId] = { rich_text: [{ plain_text: "6 hod." }] };
    await assert.rejects(f.pull(), /INVALID_TIME/);
    assert.equal((await f.push()).written, 1);
    assert.equal((await f.push()).written, 0);
    f.admin[id] = "25:00";
    await assert.rejects(f.push(), /INVALID_TIME/);
    assert.equal((await f.pull()).written, 1);
    assert.equal(f.admin[id], "06:00");
    assert.equal((await f.pull()).written, 0);
  }
});

test("a gallery-only receipt verifies the persisted URLs and an explicit clear", async () => {
  const source = snapshot.agendas.find((a) => a.agenda === "breeds");
  const gallery = field("breeds.gallery");
  const urls = ["https://psipedia.sk/media/breeds/test.jpg"];
  const row = { id: 14, gallery_json: "[]" };
  const page = {
    id: "00000000-0000-0000-0000-000000000033",
    parent: { type: "data_source_id", data_source_id: source.dataSourceId },
    properties: {
      identity: { id: source.identityPropertyId, type: "rich_text", rich_text: [{ plain_text: "14" }] },
      gallery: { id: gallery.notionPropertyId, type: "rich_text", ...encodeNotion(gallery, urls) },
    },
  };
  let persist = false;
  const runtime = createV4Runtime({
    catalog,
    mapping,
    snapshot,
    db: {
      prepare: (sql) => ({ bind: () => sql }),
      batch: async (statements) =>
        statements.map((sql) => ({ results: sql.includes('"managed_breeds"') ? [row] : [] })),
    },
    request: async () => ({ results: [page], has_more: false }),
    writeAdminFields: async (agenda, id, updates) => {
      assert.equal(agenda, "breeds");
      assert.equal(id, row.id);
      assert.deepEqual(updates.map((u) => u.mapping.adminFieldId), ["breeds.gallery"]);
      if (persist) row.gallery_json = JSON.stringify(updates[0].value);
    },
  });
  const pull = () =>
    runtime.pullNotion(page, {
      type: "page.properties_updated",
      completeProperties: true,
      data: { updated_properties: [gallery.notionPropertyId] },
    });
  await assert.rejects(pull(), /V4_ADMIN_VALUE_NOT_CONFIRMED:breeds.gallery/);
  persist = true;
  assert.deepEqual(await pull(), { written: 1 });
  assert.deepEqual(JSON.parse(row.gallery_json), urls);
  Object.assign(page.properties.gallery, encodeNotion(gallery, []));
  persist = false;
  await assert.rejects(pull(), /V4_ADMIN_VALUE_NOT_CONFIRMED:breeds.gallery/);
  persist = true;
  assert.deepEqual(await pull(), { written: 1 });
  assert.equal(row.gallery_json, "[]");
  assert.deepEqual(await pull(), { written: 0 });
});
