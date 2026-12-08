import test from 'node:test';
import assert from 'node:assert/strict';
import { agendas } from '../scripts/notion-profile-migration-plan.mjs';
import { previewProfileMigrationExecution, executeProfileMigration, requiredBoundary } from '../scripts/notion-profile-migration-execution.mjs';

const agenda='directory', id='directory.test';
const page = n => '00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const map = f => Object.fromEntries(agendas.map(a=>[a,f(a)]));
const cell = value => ({kind:'known',type:'text',value});
function sample(values=['first',null]){
  return {
    proofCompleteness:'all-active-source-all-d1-roots-and-registry',fields:map(()=>[{id,type:'text',group:'content'}]),
    snapshots:map(()=> 'both-read'),source:values.map((v,i)=>({agenda,pageId:page(i+1),revision:'n0',
      identity:{kind:'known',profileId:i+1},values:{[id]:cell(v)}})),
    target:values.map((_,i)=>({agenda,profileId:i+1,revision:'d0',tombstoned:false,values:{[id]:cell('old')}})),
    registry:values.map((_,i)=>({agenda,profileId:i+1,pageId:page(i+1)})),
  };
}

function fixture(values=['first',null]){
  const snap=sample(values);
  const allow=map(a=>a===agenda?[id]:[]);
  const approvedDigest=previewProfileMigrationExecution(snap,allow).approvalDigest;
  const calls=[],writes = new Map(), currentRevision=new Map();
  const projection = (selector,mode) => ({...selector,
    identityProof:'unique-exact-registry-and-live-root',targetIdle:true,sourceRevision:'n0',
    targetRevision:currentRevision.get(selector.profileId)??'d0',
    values:{[id]:cell(mode==='before'?'old':writes.get(selector.profileId))}});
  const inputs = {
    approvedDigest,allowedFields:allow,boundary:requiredBoundary,
    readSnapshot:async()=>structuredClone(snap),
    readBefore:async x=>{calls.push(['before',x.profileId]);return projection(x,'before');},
    writeIfUnchanged:async x=>{
      calls.push(['write',x.profileId]);assert.equal(x.expectedTargetRevision,'d0');
      assert.deepEqual(x.changes.map(c=>[c.id,c.before]),[[id,'old']]);
      assert.equal(x.expectedIdentityProof,'unique-exact-registry-and-live-root');
      assert.equal(x.requireNoActiveSync,true);
      writes.set(x.profileId,x.changes[0].value);currentRevision.set(x.profileId,'d1');return {status:'applied'};
    },
    readBack:async x=>{calls.push(['readback',x.profileId]);return projection(x,'after');},
  };
  return {snap,approvedDigest,allow,calls,writes,projection,inputs};
}

test('rechecks each record and independently verifies real content including a cleared field',async()=>{
  const f=fixture();
  const r=await executeProfileMigration(f.inputs);
  assert.deepEqual(r,{state:'complete',code:null,selected:2,verified:2,verifiedFields:2,uncertain:null});
  assert.deepEqual(f.calls,[['before',1],['write',1],['readback',1],['before',2],['write',2],['readback',2]]);
  assert.equal(f.writes.get(2),null);assert.ok(!JSON.stringify(r).includes('first'));
});
test('stale full approval or changed allowlist performs no reads or writes for records',async()=>{
  for (const change of [f=>f.snap.source[0].revision='n1',f=>f.inputs.allowedFields.events=['events.other']]){
    const f=fixture();change(f);
    assert.equal((await executeProfileMigration(f.inputs)).code,'LIVE_PLAN_CHANGED');
    assert.deepEqual(f.calls,[]);
  }
});
test('before guard blocks changed identity, revisions, field value or unread null',async()=>{
  for (const mutate of [
    x=>x.identityProof='missing',x=>x.targetIdle=false,x=>x.targetRevision='d1',x=>x.sourceRevision='n1',
    x=>x.values[id]=cell(null),x=>delete x.values[id],
  ]){
    const f=fixture();const original=f.inputs.readBefore;
    f.inputs.readBefore=async x=>{const row=await original(x);mutate(row);return row;};
    assert.equal((await executeProfileMigration(f.inputs)).code,'PREWRITE_STATE_CHANGED');
    assert.deepEqual(f.calls,[['before',1]]);
  }
});
test('lost response may have applied; reports uncertain and does not retry or continue',async()=>{
  const f=fixture();const own=f.inputs.writeIfUnchanged;
  f.inputs.writeIfUnchanged=async x=>{await own(x);throw Error('private data');};
  const r=await executeProfileMigration(f.inputs);
  assert.equal(r.code,'WRITE_RESULT_UNCERTAIN');assert.equal(r.verified,0);
  assert.deepEqual(r.uncertain,{agenda,profileId:1});
  assert.deepEqual(f.calls,[['before',1],['write',1]]);
});
test('does not count receipt as success when independent read mismatches or is unavailable',async()=>{
  for (const [mode,code] of [['wrong','POSTWRITE_VERIFICATION_MISMATCH'],['error','POSTWRITE_VERIFICATION_UNAVAILABLE']]){
    const f=fixture();
    f.inputs.readBack=async x=>{if(mode==='error')throw Error('cannot fetch');return f.projection(x,'before');};
    const r=await executeProfileMigration(f.inputs);
    assert.equal(r.code,code);assert.equal(r.verified,0);assert.equal(r.uncertain.profileId,1);
    assert.deepEqual(f.calls,[['before',1],['write',1]]);
  }
  const f=fixture([null]);
  f.inputs.readBack=async x=>({...f.projection(x,'after'),values:{[id]:cell(NaN)}});
  assert.equal((await executeProfileMigration(f.inputs)).verified,0);
});
test('definite atomic no-write stops without claiming uncertain or success',async()=>{
  const f=fixture();f.inputs.writeIfUnchanged=async()=>({status:'rejected-no-write'});
  const r=await executeProfileMigration(f.inputs);
  assert.equal(r.code,'ATOMIC_GUARD_REJECTED');assert.equal(r.uncertain,null);
  assert.deepEqual(f.calls,[['before',1]]);
});
test('preview rejects unsupported create, publication and non-allowlisted plans',()=>{
  let f=fixture(['first']);f.snap.fields[agenda][0].group='publication';
  assert.throws(()=>previewProfileMigrationExecution(f.snap,f.allow),/UNSUPPORTED_BATCH_INTENT/);
  f=fixture(['first']);f.snap.source[0].identity={kind:'absent'};f.snap.registry=[];
  f.snap.source[0].createProof='no-existing-candidate-verified';
  assert.throws(()=>previewProfileMigrationExecution(f.snap,f.allow),/UNSUPPORTED_BATCH_INTENT/);
  f=fixture(['first']);f.allow[agenda]=[];
  assert.throws(()=>previewProfileMigrationExecution(f.snap,f.allow),/UNAPPROVED_FIELD/);
});
test('missing boundary or non-independent read functions are denied before all work',async()=>{
  for (const alter of [f=>delete f.inputs.boundary,f=>f.inputs.readBack=f.inputs.readBefore]){
    const f=fixture();alter(f);assert.equal((await executeProfileMigration(f.inputs)).code,'EXECUTION_GUARDS_REQUIRED');
    assert.deepEqual(f.calls,[]);
  }
});
test('a later uncertain outcome reports earlier verified writes only',async()=>{
  const f=fixture();
  const original=f.inputs.writeIfUnchanged;
  f.inputs.writeIfUnchanged=async x=>{
    if(x.profileId===1)return original(x);
    f.calls.push(['write',x.profileId]);return {status:'no-confirmation'};
  };
  const r=await executeProfileMigration(f.inputs);
  assert.deepEqual(r,{state:'aborted',code:'WRITE_RESULT_UNCERTAIN',selected:2,verified:1,verifiedFields:1,
    uncertain:{agenda,profileId:2}});
  assert.deepEqual(f.calls,[['before',1],['write',1],['readback',1],['before',2],['write',2]]);
});
