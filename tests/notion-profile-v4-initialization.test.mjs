import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {prepareObservations,observationSql} from '../scripts/notion-profile-v4-prepare-observations.mjs';
import {buildProfileContract,encodeNotion} from '../lib/notion-profile-v4-values.mjs';
import {fingerprint,pullProfileFields,propertyId} from '../lib/notion-profile-v4-sync.mjs';
const read=p=>JSON.parse(readFileSync(new URL('../docs/'+p,import.meta.url),'utf8'));
const f=buildProfileContract(read('notion-profile-field-catalog-v4.json'),read('notion-profile-v4-step-4-mapping.json'),read('notion-profile-sync-v4-step-3-schema-snapshot.json')).find(m=>m.adminFieldId==='directory.name');
test('initial observation stores Notion baseline rather than D1 discrepancy, without remote writes',async()=>{
 const source='00000000-0000-0000-0000-000000000001',id='00000000-0000-0000-0000-000000000002';
 const a={agenda:'directory',dataSourceId:source,identityPropertyId:'identity',d1Table:'directory_profiles'};
 let p={id:f.notionPropertyId,type:f.actualType,...encodeNotion(f,'Notion before activation')};
 const page={object:'page',id,parent:{data_source_id:source},properties:{identity:{id:'identity',type:'rich_text',rich_text:[{plain_text:'1',type:'text'}]},name:p}};
 const api={notion:async(path,body)=>{assert.equal(path,'/data_sources/'+source+'/query');return {results:[page],has_more:false};},select:async(sql,args)=>{assert.match(sql,/^SELECT id FROM/);return [{id:1}];}};
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE notion_profile_v4_observed(page_id TEXT,property_id TEXT,value_hash TEXT,PRIMARY KEY(page_id,property_id))');
  const r=await prepareObservations({agendas:{directory:a},fields:[f],api,emit:row=>db.exec(observationSql(row))});
  assert.deepEqual(r,{pages:1,count:1,errors:[]});
  assert.equal(db.prepare('SELECT value_hash FROM notion_profile_v4_observed').get().value_hash,await fingerprint(f,p,{}));
  let admin='Different D1 value',writes=0;
  const port={readProperty:async()=>p,loadObserved:async()=>Object.fromEntries(db.prepare('SELECT property_id,value_hash FROM notion_profile_v4_observed').all().map(r=>[r.property_id,r.value_hash])),saveObserved:async(pageId,property,hash)=>db.exec(observationSql({pageId,property,hash})),writeFields:async delta=>{writes++;admin=delta[0].value;}};
  const pull=()=>pullProfileFields({fields:[f],page,port,ctx:{},adminValues:{[f.adminFieldId]:admin},changedPropertyIds:[]});
  assert.equal((await pull()).written,0);assert.equal(writes,0);
  p={id:f.notionPropertyId,type:f.actualType,...encodeNotion(f,'Actual later edit')};
  assert.equal((await pull()).written,1);assert.equal(admin,'Actual later edit');assert.equal((await pull()).written,0);
  assert.throws(()=>observationSql({pageId:'bad',property:'x',hash:'a'.repeat(64)}),/INVALID_OBSERVATION/);
 }finally{db.close();}
});
