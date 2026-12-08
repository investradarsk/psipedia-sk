import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contract, directoryApplicability, migrationIdentityIndex, reconcile, reconcileStrict,
  scanMigrationIdentity, strictCoverageIncomplete,
} from '../scripts/notion-profile-readonly-content-audit.mjs';

const agenda=contract().directory;
const uuid=n=>'874c58f1-a3b6-4fc7-99bb-'+String(n).padStart(12,'0');
const page=(n,id)=>({id:uuid(n),properties:{identity:{id:agenda.identityPropertyId,type:'rich_text',rich_text:id===null?[]:[{plain_text:id}]}}});
const link=(id,n,kind='directory')=>({agenda:kind,profile_id:id,notion_page_id:uuid(n).toUpperCase()});
const tomb=(id,n,targets=[])=>({kind:'directory',record_id:id,notion_page_id:n===null?null:uuid(n),notion_targets_json:JSON.stringify(targets.map(x=>({pageId:uuid(x)})))});

test('legacy matching retained; strict requires agreement of both registry keys',()=>{
  const pages=[page(1,'1'),page(2,'2'),page(3,'3'),page(4,'4'),page(5,'5'),page(6,'06')];
  const ids=[1,2,3,4,6,9,10];
  const registry=migrationIdentityIndex([link(1,1),link(3,30),link(9,4),link(6,6),link(5,5,'breeds')],[]);
  assert.equal(reconcile(agenda,pages,ids).pairs.length,5,'legacy keeps bare numeric pairing');
  const r=reconcileStrict(agenda,pages,ids,registry);
  assert.deepEqual(r.pairs.map(x=>x.id),[1]);
  assert.deepEqual(r.issues.noRegistry.map(x=>x.id),[2]);
  assert.deepEqual(r.issues.registryConflicts.map(x=>x.id),[3,4,5]);
  assert.deepEqual(r.issues.notionOnly.map(x=>x.id),[5]);
  assert.deepEqual(r.issues.noncanonical.map(x=>x.id),[6]);
  assert.deepEqual(r.issues.d1Only,[10]);
  assert.deepEqual([...r.pageIndex],[[uuid(1),1]]);
  assert.equal(strictCoverageIncomplete([{coverage:'COMPARED',paired:1,notionRecords:6,identities:r.issues}]),true);
});

test('tombstoned targets, missing ids and duplicated Notion ids are not pairs',()=>{
  const r=reconcileStrict(agenda,[page(1,'1'),page(2,'2'),page(22,'2'),page(3,null),page(4,'4'),page(5,'5')],[1,2,4,5,7],
    migrationIdentityIndex([link(1,1),link(2,2),link(4,4),link(5,5)],[tomb(1,null),tomb(7,null,[4])]));
  assert.deepEqual(r.pairs.map(x=>x.id),[5]);
  assert.deepEqual(r.issues.tombstonedSources.map(x=>x.id),[1,4]);
  assert.deepEqual(r.issues.tombstonedD1,[1,4,7]);
  assert.equal(r.issues.duplicates.length,1);
  assert.equal(r.issues.missing.length,1);
  assert.deepEqual(r.issues.d1Only,[]);
});

test('strict complete source pairing may retain records only in D1, without calling it a match for those rows',()=>{
  const r=reconcileStrict(agenda,[page(1,'1')],[1,2],migrationIdentityIndex([link(1,1)],[]));
  assert.deepEqual(r.issues.d1Only,[2]);
  assert.equal(strictCoverageIncomplete([{coverage:'COMPARED',paired:1,notionRecords:1,identities:r.issues}]),false);
  assert.equal(strictCoverageIncomplete([{coverage:'UNKNOWN_PAIRS',paired:null,notionRecords:1}]),true);
});

test('malformed or ambiguous registry/tombstone rows fail closed',()=>{
  assert.throws(()=>migrationIdentityIndex([link(1,1),link(2,1)],[]),/DUPLICATE_REGISTRY_ROW/);
  assert.throws(()=>migrationIdentityIndex([link(1,1),link(1,2)],[]),/DUPLICATE_REGISTRY_ROW/);
  assert.throws(()=>migrationIdentityIndex([],[{...tomb(1,1),notion_targets_json:'[{}]'}]),/INVALID_TOMBSTONE_TARGETS/);
  assert.throws(()=>reconcileStrict(agenda,[page(1,'1'),page(1,'2')],[1,2],migrationIdentityIndex([],[])),/INVALID_STRICT_PAGE_IDENTITY/);
});

test('metadata scanner accepts fixed SELECTs only and independently pages both tables',async()=>{
  const calls=[];
  const data=Array.from({length:501},(_,n)=>link(n+1,n+1));
  const result=await scanMigrationIdentity({select:async(sql,[offset])=>{
    calls.push([sql,offset]);
    assert.match(sql,/^SELECT /);
    if(sql.includes('identity_links'))return data.slice(offset,offset+500);
    if(sql.includes('admin_record_tombstones'))return [tomb(550,null)];
    throw Error('unexpected query');
  }});
  assert.equal(result.byOwner.size,501);
  assert.equal(result.tombstoneOwners.has('directory:550'),true);
  assert.deepEqual(calls.map(x=>x[1]),[0,500,0]);
});

test('directory options include additional categories while other scoped fields only use the primary category',()=>{
  const category=agenda.fields.find(f=>f.adminFieldId==='directory.category');
  const additional=agenda.fields.find(f=>f.adminFieldId==='directory.additionalCategories');
  const a=category.v4.options[0], b=additional.v4.options.find(o=>o.value!==a.value);
  const props=new Map([
    [decodeURIComponent(category.notionPropertyId),{type:'select',select:{id:a.id,name:a.name}}],
    [decodeURIComponent(additional.notionPropertyId),{type:'multi_select',multi_select:[{id:b.id,name:b.name}]}],
  ]);
  const applies=directoryApplicability(agenda,props);
  assert.equal(applies({categories:[b.value],optionId:'choice'}),true);
  assert.equal(applies({categories:[b.value]}),false);
  assert.equal(applies({category:a.value}),true);
  assert.equal(applies({category:b.value}),false);
  assert.equal(applies({}),true);
  props.delete(decodeURIComponent(additional.notionPropertyId));
  assert.equal(directoryApplicability(agenda,props),null,'unknown is not an empty additional category list');
});
