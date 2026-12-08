import test from 'node:test';
import assert from 'node:assert/strict';
import {contract,migrationIdentityIndex} from '../scripts/notion-profile-readonly-content-audit.mjs';
import {buildProfileMigrationSnapshot,safeProfileMigrationSummary} from '../scripts/notion-profile-migration-snapshot.mjs';

const c=contract();
const uuid=n=>'874c58f1-a3b6-4fc7-99bb-'+String(n).padStart(12,'0');
const fields=(a,...ids)=>ids.map(id=>a.fields.find(m=>m.adminFieldId===id));
function fixture(a,id,n,mappings,notion,admin,linked=true) {
  const identity={id:a.identityPropertyId,type:'rich_text',rich_text:[{plain_text:String(id)}]};
  const props=[identity,...notion].map((p,i)=>[i,p]);
  const page={id:uuid(n),last_edited_time:'2026-12-08T19:00:00Z',properties:Object.fromEntries(props)};
  return {data:{agenda:{...a,fields:mappings},notionPages:[page],adminIds:[id],adminValuesById:new Map([[id,admin]])},
    link:linked?{agenda:a.agenda,profile_id:id,notion_page_id:page.id}:null};
}
const prop=(m,v)=>({id:m.notionPropertyId,type:m.actualType,[m.actualType]:v});
const build=(...fixtures)=>buildProfileMigrationSnapshot(fixtures.map(x=>x.data),migrationIdentityIndex(fixtures.map(x=>x.link).filter(Boolean),[]));

test('explicit null reaches desired value, missing Notion and D1 remain unreadable',()=>{
  const keys=['weightMinKg','weightMaxKg','heightMinCm','heightMaxCm'].map(x=>'breeds.controlled.'+x);
  const m=fields(c.breeds,...keys);
  const s=build(fixture(c.breeds,1,1,m,[prop(m[0],null),prop(m[2],17),prop(m[3],null)],
    {[keys[0]]:3,[keys[1]]:null,[keys[3]]:null})).snapshots[0];
  assert.deepEqual(s.rows[0].fields,[
    {fieldId:keys[0],state:'different',before:3,desired:null},
    {fieldId:keys[1],state:'unreadable',reason:'NOTION_PROPERTY_NOT_READ'},
    {fieldId:keys[2],state:'unreadable',reason:'D1_VALUE_NOT_READ'},
    {fieldId:keys[3],state:'matched',before:null,desired:null},
  ]);
  assert.equal(s.coverageComplete,false);
  assert.deepEqual(s.totals,{compared:2,matched:1,different:1,unreadable:2,notApplicable:0});
});

test('missing registry carries no values and summary has counts only',()=>{
  const m=fields(c.breeds,'breeds.controlled.heightMinCm');
  const absent=fixture(c.breeds,99,9,m,[prop(m[0],123)],{[m[0].adminFieldId]:42},false);
  const x=build(absent), s=safeProfileMigrationSummary(x)[0];
  assert.equal(s.verifiedPairs,0);
  assert.equal(s.identityCounts.noRegistry,1);
  assert.equal(s.coverageComplete,false);
  assert.doesNotMatch(JSON.stringify(s),/123|874c58|rows|desired|before/);
});

test('relations resolve only to registry-verified active targets across supplied agendas',()=>{
  const m=fields(c.adoptions,'adoptions.breedId');
  const a=fixture(c.adoptions,2,2,m,[prop(m[0],[{id:uuid(1)}])],{[m[0].adminFieldId]:null});
  const b=fixture(c.breeds,7,1,[],[],{});
  assert.equal(build(a).snapshots[0].rows[0].fields[0].reason,'PROFILE_VALUE_UNRESOLVED');
  assert.equal(build(a,b).snapshots[0].rows[0].fields[0].desired,7);
  assert.equal(build(a,b).snapshots[0].totals.different,1);
});

test('strict directory scope uses active primary and additional Notion categories, not unknown fields',()=>{
  const [cat,add]=fields(c.directory,'directory.category','directory.additionalCategories');
  const a=cat.v4.options[0],b=add.v4.options.find(o=>o.value!==a.value);
  const excluded=c.directory.fields.find(x=>x.f.category===b.value);
  const opt=c.directory.fields.find(x=>x.f.optionId&&x.f.categories.includes(b.value)&&!x.f.categories.includes(a.value));
  assert.ok(excluded&&opt);
  const all=[cat,add,excluded,opt];
  const loaded=fixture(c.directory,5,5,all,[prop(cat,{id:a.id,name:a.name}),prop(add,[{id:b.id,name:b.name}])],{});
  const fs=build(loaded).snapshots[0].rows[0].fields;
  assert.equal(fs[2].state,'notApplicable');
  assert.equal(fs[3].reason,'NOTION_PROPERTY_NOT_READ');
  const unknown=fixture(c.directory,5,5,all,[prop(cat,{id:a.id,name:a.name})],{});
  assert.equal(build(unknown).snapshots[0].rows[0].fields[2].reason,'NOTION_CATEGORY_SCOPE_UNRESOLVED');
});
