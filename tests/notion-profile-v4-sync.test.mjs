import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {buildProfileContract,encodeNotion} from '../lib/notion-profile-v4-values.mjs';
import {pushProfileFields,pullProfileFields,seedObservedProfile,propertyId} from '../lib/notion-profile-v4-sync.mjs';
import {roots,readProfileValues} from '../lib/notion-profile-v4-d1.mjs';
import {createV4Runtime} from '../lib/notion-profile-v4-ports.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../docs/'+p,import.meta.url),'utf8'));
const catalog=read('notion-profile-field-catalog-v4.json'),mapping=read('notion-profile-v4-step-4-mapping.json'),snapshot=read('notion-profile-sync-v4-step-3-schema-snapshot.json');
const contract=buildProfileContract(catalog,mapping,snapshot);
const field=id=>{const m=contract.find(m=>m.adminFieldId===id);assert.ok(m,id);return m;};
const names={directory:'directory.name',breeds:'breeds.name',events:'events.title',adoptions:'adoptions.name','lost-found':'lost-found.dogName',organizations:'organizations.name','other-help':'other-help.title',eshops:'eshops.name'};
const relationCtx={idToPage:(_a,id)=>'00000000-0000-0000-0000-'+String(id).padStart(12,'0'),pageToId:(_a,id)=>Number(id.slice(-12))};
function fixture(fields,initial,ctx={}){
 const admin={...initial},remote={},observed={},writes=[],patches=[];
 const page={id:'00000000-0000-0000-0000-000000000001'};
 for(const m of fields)remote[m.notionPropertyId]=encodeNotion(m,admin[m.adminFieldId],ctx);
 const port={
  readProperty:async(_page,m)=>structuredClone(remote[m.notionPropertyId]),
  patchPage:async(_page,p)=>{patches.push(Object.keys(p));Object.assign(remote,structuredClone(p));},
  writeFields:async delta=>{writes.push(delta.map(x=>x.mapping.adminFieldId));for(const x of delta)admin[x.mapping.adminFieldId]=x.value;},
  loadObserved:async()=>({...observed}),
  saveObserved:async(_page,id,hash)=>{observed[propertyId(id)]=hash;},
 };
 const edit=(m,v)=>{remote[m.notionPropertyId]=encodeNotion(m,v,ctx);};
 const push=async (delta,scope=null)=>{const before={...admin};Object.assign(admin,delta);return pushProfileFields({fields,before,after:{...admin},page,port,ctx,scope});};
 const pull=async ids=>pullProfileFields({fields,page,changedPropertyIds:ids,port,ctx,adminValues:{...admin}});
 return {admin,remote,observed,writes,patches,edit,push,pull,seed:()=>seedObservedProfile({fields,page,port,ctx})};
}
for(const [agenda,id] of Object.entries(names)){
 test(agenda+' single field in both directions, repeated event is a no-op',async()=>{
  const m=field(id),f=fixture([m],{[id]:'Pôvodný'});
  await f.seed();
  assert.equal((await f.push({[id]:'Z Adminu'})).written,1);
  assert.equal((await f.pull([m.notionPropertyId])).written,0);
  f.edit(m,'Z Notionu');
  assert.equal((await f.pull([m.notionPropertyId])).written,1);
  assert.equal(f.admin[id],'Z Notionu');
  assert.equal((await f.pull([m.notionPropertyId])).written,0);
  assert.equal(f.writes.length,1);assert.equal(f.patches.length,1);
 });
}
test('multiple fields and simultaneous different-field edits, untouched drift and missing IDs',async()=>{
 const a=field('directory.name'),b=field('directory.publicPhone'),c=field('directory.publicEmail'),d=field('directory.excerpt');
 const f=fixture([a,b,c,d],{[a.adminFieldId]:'Názov',[b.adminFieldId]:'0900',[c.adminFieldId]:'old@example.test',[d.adminFieldId]:'Pôvodný'});
 // The systems already disagree on a field before synchronization starts.
 f.edit(c,'existing-difference@example.test');await f.seed();
 f.edit(b,'0911');
 await f.push({[a.adminFieldId]:'Nový názov',[d.adminFieldId]:'Nový text'});
 assert.deepEqual(f.patches[0].sort(),[a.notionPropertyId,d.notionPropertyId].sort());
 assert.equal((await f.pull([])).written,1);
 assert.deepEqual(f.writes[0],[b.adminFieldId]);
 assert.equal(f.admin[c.adminFieldId],'old@example.test');
 assert.equal(f.admin[a.adminFieldId],'Nový názov');
 assert.equal(f.admin[d.adminFieldId],'Nový text');
 // An explicit edit clears optional text. An existing unrelated difference remains.
 f.edit(b,'');f.edit(d,'Z Notionu');
 assert.equal((await f.pull([b.notionPropertyId,d.notionPropertyId])).written,2);
 assert.equal(f.admin[b.adminFieldId],'');assert.equal(f.admin[d.adminFieldId],'Z Notionu');
 assert.equal((await f.pull([b.notionPropertyId,d.notionPropertyId])).written,0);
});
test('missing IDs without an observation do not infer a change from D1',async()=>{
 const m=field('directory.publicPhone'),f=fixture([m],{[m.adminFieldId]:'0900'});
 f.edit(m,'0911');
 const r=await f.pull([]);
 assert.equal(r.written,0);assert.equal(r.missingBaseline,1);assert.equal(f.admin[m.adminFieldId],'0900');
 assert.equal((await f.pull([m.notionPropertyId])).written,1);
});
test('invalid required field, enum or numeric value never overwrites valid data',async()=>{
 const a=field('directory.name'),b=field('directory.category'),f=fixture([a,b],{[a.adminFieldId]:'Platný',[b.adminFieldId]:b.options[0].value});
 f.remote[a.notionPropertyId]={title:[]};f.remote[b.notionPropertyId]={select:{id:'invalid',name:'invalid'}};
 const r=await f.pull([a.notionPropertyId,b.notionPropertyId]);
 assert.equal(r.errors.length,2);assert.equal(r.written,0);assert.equal(f.admin[a.adminFieldId],'Platný');
 const n=field('adoptions.approximateAgeMonths'),g=fixture([n],{[n.adminFieldId]:1});g.remote[n.notionPropertyId]={number:999};
 assert.equal((await g.pull([n.notionPropertyId])).errors.length,1);
 assert.equal(g.admin[n.adminFieldId],1);
});
test('ordered gallery, media URL equivalence and stable relation identities',async()=>{
 const a=field('adoptions.gallery'),b=field('adoptions.breedId'),c=field('adoptions.mainImage'),f=fixture([a,b,c],{[a.adminFieldId]:['/media/a','/media/b'],[b.adminFieldId]:1,[c.adminFieldId]:'/media/a'},relationCtx);
 await f.seed();
 assert.equal((await f.push({[c.adminFieldId]:'https://psipedia.sk/media/a'})).written,0);
 f.edit(a,['/media/b','/media/a']);f.edit(b,2);
 assert.equal((await f.pull([a.notionPropertyId,b.notionPropertyId])).written,2);
 assert.deepEqual(f.admin[a.adminFieldId],['https://psipedia.sk/media/b','https://psipedia.sk/media/a']);
 assert.equal(f.admin[b.adminFieldId],2);
});
function sqlitePort(){
 const sqlite=new DatabaseSync(':memory:');
 const db={prepare(sql){const stmt=sqlite.prepare(sql);const make=args=>({
  all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args)??null,
  run:async()=>stmt.run(...args),exec:()=>/^\s*SELECT/i.test(sql)?{results:stmt.all(...args)}:{results:[],meta:stmt.run(...args)}
 });return {...make([]),bind:(...args)=>make(args)};},async batch(stmts){sqlite.exec('BEGIN');try{const results=stmts.map(s=>s.exec());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {sqlite,db};
}
test('mapped SQL reads across eight agendas',async()=>{
 const {sqlite,db}=sqlitePort();
 for(const [agenda,id] of Object.entries(names)){
  const m=field(id),table=roots[agenda],col=m.field.sql.column;
  sqlite.exec('CREATE TABLE '+table+'(id INTEGER PRIMARY KEY,'+col+' TEXT, category TEXT);');
  sqlite.prepare('INSERT INTO '+table+' VALUES (1,?,?)').run('Staré','zbierky');
  assert.equal((await readProfileValues(db,agenda,1,[m])).values[id],'Staré');
 }
 sqlite.close();
});
test('runtime uses persisted service mapping, Notion API schema patch and never duplicates a column',async()=>{
 const {sqlite,db}=sqlitePort();
 sqlite.exec(readFileSync(new URL('../drizzle/0188_notion_profile_v4_observations.sql',import.meta.url),'utf8'));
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
