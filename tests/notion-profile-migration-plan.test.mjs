import test from 'node:test';
import assert from 'node:assert/strict';
import { agendas,planProfileMigration } from '../scripts/notion-profile-migration-plan.mjs';
const a='directory', b='events';
const p='00000000-0000-0000-0000-000000000001', q='00000000-0000-0000-0000-000000000002', z='00000000-0000-0000-0000-000000000003';
const cell=(value,type='text')=>({kind:'known',type,value});
const root=(agenda,profileId,values,extra={})=>({agenda,profileId,revision:'d0',tombstoned:false,values,...extra});
const notion=(agenda,pageId,profileId,values,extra={})=>({agenda,pageId,revision:'n0',
  identity:profileId?{kind:'known',profileId}:{kind:'absent'},values,...extra});
function fixture(){
  return {
    proofCompleteness:'all-active-source-all-d1-roots-and-registry',
    fields:Object.fromEntries(agendas.map(k=>[k,[{id:'name',type:'text',group:'content'}]])),
    snapshots:Object.fromEntries(agendas.map(k=>[k,'snapshot-1'])),
    source:[notion(a,p,42,{name:cell('New')})],target:[root(a,42,{name:cell('Old')})],
    registry:[{agenda:a,pageId:p,profileId:42}],
  };
}
test('exact verified identity, explicit null updates, D1-only informational',()=>{
  const x=fixture();x.source[0].values.name=cell(null);x.target.push(root(a,43,{}, {tombstoned:true}));
  const r=planProfileMigration(x);assert.deepEqual(r.selected[0].changes,[{id:'name',value:null,before:'Old'}]);
  assert.deepEqual(r.unpairedTargets,[{agenda:a,profileId:43,tombstoned:true}]);
  assert.equal(r.counts.paired,1);assert.equal(r.counts.differences,1);
});
test('unread, missing and applicability mismatch never clear field',()=>{
  for(const raw of [undefined,{kind:'unread'},{kind:'not-applicable'},{kind:'known',type:'number',value:null}]){
    const x=fixture();if(raw)x.source[0].values.name=raw;else delete x.source[0].values.name;
    const r=planProfileMigration(x);assert.equal(r.selected.length,0);assert.equal(r.held.length,1);
  }
  const x=fixture();x.source[0].values.name={kind:'not-applicable'};x.target[0].values.name={kind:'not-applicable'};
  const r=planProfileMigration(x);assert.equal(r.selected.length,0);assert.equal(r.held.length,0);
});
test('existing declared identity must have exact unique registry and live root',()=>{
  for(const alter of [
    x=>x.registry=[],
    x=>x.registry[0].pageId=z,
    x=>x.registry.push({...x.registry[0]}),
    x=>x.target[0].tombstoned=true,
    x=>x.source.push(notion(a,q,42,{name:cell('New')})),
    x=>x.source[0].identity={kind:'unknown'},
  ]){
    const x=fixture();alter(x);const r=planProfileMigration(x);
    assert.equal(r.selected.length,0);assert.ok(r.held.length);assert.equal(r.counts.paired,0);
  }
});
test('pre-verified create intent uses stable owner; blank with link blocks',()=>{
  const x=fixture();x.source.push(notion(a,q,null,{name:cell('New')}));
  assert.equal(planProfileMigration(x).held[0].reason,'CREATE_IDENTITY_NOT_PROVEN');
  x.source[1].createProof='no-existing-candidate-verified';
  let r=planProfileMigration(x);
  assert.equal(r.selected[1].intent,'create');
  assert.equal(r.selected[1].ownerKey,'notion-profile:directory:'+q);
  assert.equal(Object.hasOwn(r.selected[1],'profileId'),false);
  x.registry.push({agenda:a,pageId:q,profileId:99});
  r=planProfileMigration(x);assert.equal(r.held[0].reason,'BLANK_NOTION_ID_WITH_EXISTING_REGISTRY');
});
test('ordered galleries preserved, publication separated, verified relation required',()=>{
  const x=fixture(); x.fields[a].push(
    {id:'photos',type:'gallery',group:'content'},
    {id:'status',type:'text',group:'publication'},
    {id:'event',type:'relation',group:'content'},
  );
  Object.assign(x.source[0].values,{photos:cell(['z','a'],'gallery'),status:cell('Published'),event:cell({agenda:b,pageId:q},'relation')});
  Object.assign(x.target[0].values,{photos:cell(['a','z'],'gallery'),status:cell('Draft'),event:cell(null,'relation')});
  assert.equal(planProfileMigration(x).held[0].reason,'RELATION_TARGET_UNVERIFIED');
  x.source.push(notion(b,q,80,{name:cell('Same')}));x.target.push(root(b,80,{name:cell('Same')}));
  x.registry.push({agenda:b,pageId:q,profileId:80});
  const r=planProfileMigration(x), op=r.selected[0];
  assert.deepEqual(op.changes.find(f=>f.id==='photos').value,['z','a']);
  assert.deepEqual(op.relations[0].value,{agenda:b,pageId:q});
  assert.deepEqual(op.publication,[{id:'status',value:'Published',before:'Draft'}]);
});
test('determinism, bounded batch, snapshot and revisions lock approval',()=>{
  const x=fixture();x.source.push(notion(a,q,43,{name:cell('Another')}));
  x.target.push(root(a,43,{name:cell('Old')}));x.registry.push({agenda:a,pageId:q,profileId:43});x.limit=1;
  const r=planProfileMigration(x);
  assert.equal(r.selected.length,1);assert.equal(r.counts.eligible,2);
  x.source.reverse();x.target.reverse();x.registry.reverse();
  assert.equal(planProfileMigration(x).approvalDigest,r.approvalDigest);
  x.source[0].revision='n1';assert.notEqual(planProfileMigration(x).approvalDigest,r.approvalDigest);
  x.source[0].revision='n0';x.snapshots[a]='snapshot-2';
  assert.notEqual(planProfileMigration(x).approvalDigest,r.approvalDigest);
  x.limit=51;assert.throws(()=>planProfileMigration(x),/INVALID_LIMIT/);
});
test('requires every agenda, explicit enumeration provenance and normalized types',()=>{
  let x=fixture();delete x.fields.eshops;
  assert.throws(()=>planProfileMigration(x),/MISSING_AGENDA_CONTRACT/);
  x=fixture();delete x.proofCompleteness;
  assert.throws(()=>planProfileMigration(x),/SNAPSHOT_INCOMPLETE/);
  x=fixture();x.source[0].values.name=cell(undefined);
  assert.throws(()=>planProfileMigration(x),/NON_CANONICAL_VALUE/);
});
