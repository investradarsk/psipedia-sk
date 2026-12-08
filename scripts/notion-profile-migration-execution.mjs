import { createHash } from 'node:crypto';
import { agendas, planProfileMigration } from './notion-profile-migration-plan.mjs';

// Adapter contract (not claimed available in production):
//   readSnapshot() independently reads all normalized source, D1 and registry inputs.
//   readBefore(intent) re-reads both revisions, exact registry + affected fields.
//   writeIfUnchanged(command) checks expected D1 revision, identity, live state and
//     before-values and no active profile sync IN THE SAME ATOMIC write.
//     It must not emit webhook/outbound writes or touch out-of-scope fields.
//   readBack(intent) independently reads actual Admin/D1 state, not writer receipts.
// Do not replace writeIfUnchanged with check-then-write calls. D1 alone cannot
// CAS Notion. Observe the source revision immediately before and after each
// write; any shift is held for review, never blindly retried.
const fail = code => { throw Error(code); };
const plain = v => v !== null && typeof v === 'object' &&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const own = (o,k) => Object.hasOwn(o,k);
const STRING = v => typeof v === 'string' && v.length > 0;
function canonical(v,depth=0) {
  if (depth>24) fail('VALUE_DEPTH_EXCEEDED');
  if (v===null || typeof v==='string' || typeof v==='boolean' ||
      (typeof v==='number' && Number.isFinite(v))) return v;
  if (Array.isArray(v)) {
    if (Object.keys(v).length!==v.length) fail('INVALID_ARRAY');
    for (let i=0;i<v.length;i++) if (!own(v,i)) fail('INVALID_ARRAY');
    return v.map(item=>canonical(item,depth+1));
  }
  if (!plain(v)) fail('INVALID_NORMALIZED_VALUE');
  return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k],depth+1)]));
}
const encode = v => JSON.stringify(canonical(v));
const digest = value => createHash('sha256').update(encode(value)).digest('hex');
const digestPattern = /^[a-f0-9]{64}$/;
export const requiredBoundary = 'atomic-admin-cas-per-profile-idle-with-sync-on';

function checkAllowlist(allowedFields) {
  if (!plain(allowedFields) || Object.keys(allowedFields).length !== agendas.length)
    fail('INVALID_UPDATE_ALLOWLIST');
  return Object.fromEntries(agendas.map(a=>{
    const ids=allowedFields[a];
    if (!Array.isArray(ids) || !ids.every(STRING) || new Set(ids).size!==ids.length)
      fail('INVALID_UPDATE_ALLOWLIST');
    return [a,[...ids].sort()];
  }));
}

export function previewProfileMigrationExecution(snapshot, allowedFields) {
  const allow = checkAllowlist(allowedFields);
  const plan = planProfileMigration(snapshot);
  const operations = plan.selected;
  if (operations.some(op=>op.intent!=='update' || op.relations.length || op.publication.length))
    fail('UNSUPPORTED_BATCH_INTENT');
  const selections = operations.map(op=>({
    agenda:op.agenda,pageId:op.pageId,profileId:op.profileId,
    sourceRevision:op.sourceRevision,targetRevision:op.targetRevision,
    changes:op.changes.map(ch=>{
      const contract = snapshot.fields[op.agenda].find(f=>f.id===ch.id);
      if (!allow[op.agenda].includes(ch.id) || contract?.group!=='content' || contract.type==='relation')
        fail('UNAPPROVED_FIELD');
      return {id:ch.id,type:contract.type,before:ch.before,value:ch.value};
    }),
  }));
  const approvalDigest = digest({version:1,profilePlan:plan.approvalDigest,allow});
  return {approvalDigest,selected:selections.length,
    selectedFields:selections.reduce((n,op)=>n+op.changes.length,0), selections};
}

function checkedRead(row, op, stage) {
  if (!plain(row) || row.identityProof!=='unique-exact-registry-and-live-root' ||
      row.agenda!==op.agenda || row.pageId!==op.pageId || row.profileId!==op.profileId ||
      !STRING(row.sourceRevision) || !STRING(row.targetRevision) || !plain(row.values))
    return false;
  if (row.sourceRevision!==op.sourceRevision ||
      (stage==='before' && (row.targetIdle!==true || row.targetRevision!==op.targetRevision)))
    return false;
  return op.changes.every(ch=>{
    const cell=own(row.values,ch.id) ? row.values[ch.id] : undefined;
    return plain(cell) && cell.kind==='known' && cell.type===ch.type && own(cell,'value') &&
      encode(cell.value)===encode(stage==='before'?ch.before:ch.value);
  });
}

export async function executeProfileMigration({
  approvedDigest, allowedFields, boundary, readSnapshot, readBefore, writeIfUnchanged, readBack,
}) {
  const result={state:'aborted',code:null,selected:0,verified:0,verifiedFields:0,uncertain:null};
  const stop=(code,op=null)=>({...result,code,uncertain:op?{agenda:op.agenda,profileId:op.profileId}:null});
  if (boundary!==requiredBoundary || typeof approvedDigest!=='string' || !digestPattern.test(approvedDigest) ||
      ![readSnapshot,readBefore,writeIfUnchanged,readBack].every(f=>typeof f==='function') ||
      readBefore===readBack || readSnapshot===readBack)
    return stop('EXECUTION_GUARDS_REQUIRED');
  let preview, allowed;
  try {
    allowed = checkAllowlist(allowedFields);
    preview = previewProfileMigrationExecution(await readSnapshot(),allowed);
  } catch {
    return stop('LIVE_PLAN_UNAVAILABLE_OR_OUT_OF_SCOPE');
  }
  if (preview.approvalDigest!==approvedDigest) return stop('LIVE_PLAN_CHANGED');
  result.selected=preview.selected;
  for (const op of preview.selections) {
    const selector={agenda:op.agenda,pageId:op.pageId,profileId:op.profileId,
      fields:op.changes.map(x=>x.id)};
    // Pass detached values to adapters; a mutating adapter must never change the
    // approved operation representation or expected post-write comparison.
    try {
      if (!checkedRead(await readBefore(structuredClone(selector)),op,'before'))
        return stop('PREWRITE_STATE_CHANGED');
    } catch { return stop('PREWRITE_READ_FAILED'); }
    let written;
    try {
      written=await writeIfUnchanged(structuredClone({
        ...selector,
        sourceRevision:op.sourceRevision,
        expectedTargetRevision:op.targetRevision,
        expectedIdentityProof:'unique-exact-registry-and-live-root',
        requireNoActiveSync:true,
        changes:op.changes,
      }));
    } catch { return stop('WRITE_RESULT_UNCERTAIN',op); }
    // Only the adapter's affirmative no-effect conflict outcome is safe to
    // classify as rejected. Any missing/unknown response can have side effects.
    if (written?.status==='rejected-no-write') return stop('ATOMIC_GUARD_REJECTED');
    if (written?.status!=='applied') return stop('WRITE_RESULT_UNCERTAIN',op);
    try {
      if (!checkedRead(await readBack(structuredClone(selector)),op,'after'))
        return stop('POSTWRITE_VERIFICATION_MISMATCH',op);
    } catch { return stop('POSTWRITE_VERIFICATION_UNAVAILABLE',op); }
    result.verified++;
    result.verifiedFields+=op.changes.length;
  }
  return {...result,state:'complete',code:null};
}
