import test from "node:test";
import assert from "node:assert/strict";
import {classifyBreedSlot} from "../scripts/notion-breed-structured-verify-once.mjs";
const op={profileId:2930,from:"2026-12-08T23:40:00.000Z",to:"2026-12-08T23:40:45.000Z",fields:["a","b"]};
const before={id:2930,updated_by:"notion-v4@psipedia.sk",updated_at:"2026-12-08T23:40:08.000Z"};
const plan={targetRevision:before.updated_at,sourceRevision:"2026-12-08T23:39:42.000Z",unchanged:["a","b"]};
const input={op,before,after:before,plan};
test("verifies precise worker stamp plus both linked values",()=>assert.deepEqual(classifyBreedSlot(input),{state:"slot_write_and_values_verified",verified:2}));
test("ordinary actor, out-of-slot and exact deadline do not imply this write",()=>{
 for(const r of [{...before,updated_by:"editor"},{...before,updated_at:op.to}])
  assert.equal(classifyBreedSlot({...input,before:r,after:r}).verified,0);
});
test("concurrent change and missing or newer Notion evidence fail closed",()=>{
 assert.equal(classifyBreedSlot({...input,after:{...before,updated_at:op.to}}).verified,0);
 for(const p of [null,{...plan,sourceRevision:op.to},{...plan,unchanged:["a","a"]},{...plan,targetRevision:op.to}])
  assert.equal(classifyBreedSlot({...input,plan:p}).verified,0);
});
