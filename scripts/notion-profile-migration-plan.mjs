import { createHash } from 'node:crypto';

// Snapshot adapters must enumerate ALL active Notion pages, D1 parents and registry
// rows (including inactive/tombstoned parents) in the selected agenda. This pure
// planner never decodes provider properties, queries databases or performs writes.
export const agendas = Object.freeze([
  'directory', 'breeds', 'events', 'adoptions', 'lost-found', 'organizations', 'other-help', 'eshops',
]);
const agendaSet = new Set(agendas);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const own = (o,k) => Object.hasOwn(o,k);
const okId = id => Number.isSafeInteger(id) && id > 0;
const okRevision = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const object = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const requireThat = (ok, message) => { if (!ok) throw Error(message); };
const key = (agenda, id) => JSON.stringify([agenda,id]);
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;

function canonical(value, depth = 0) {
  requireThat(depth <= 24, 'VALUE_DEPTH_EXCEEDED');
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))) return value;
  if (Array.isArray(value)) {
    requireThat(Object.keys(value).length === value.length, 'NON_CANONICAL_ARRAY');
    return value.map(v => canonical(v,depth+1));
  }
  requireThat(object(value), 'NON_CANONICAL_VALUE');
  return Object.fromEntries(Object.keys(value).sort(compare).map(k => [k,canonical(value[k],depth+1)]));
}
const serialize = value => JSON.stringify(canonical(value));
const digest = value => createHash('sha256').update(serialize(value)).digest('hex');
const byRow = (a,b) => compare(a.agenda,b.agenda) || compare(a.pageId ?? '',b.pageId ?? '') ||
  compare(a.profileId ?? 0,b.profileId ?? 0) || compare(serialize(a),serialize(b));
const sorted = rows => [...rows].sort(byRow);
const add = (map,k,v) => { if (!map.has(k)) map.set(k,[]); map.get(k).push(v); };

function fieldCell(c, spec) {
  if (!object(c) || c.kind !== 'known' || c.type !== spec.type || !own(c,'value'))
    return {reason:'FIELD_UNREAD_OR_WRONG_TYPE'};
  const v = canonical(c.value);
  if (v === null) return {value:v};
  if (spec.type === 'text' && typeof v === 'string' ||
      spec.type === 'number' && typeof v === 'number' ||
      spec.type === 'boolean' && typeof v === 'boolean' ||
      spec.type === 'object' && object(v) ||
      spec.type === 'list' && Array.isArray(v) ||
      spec.type === 'gallery' && Array.isArray(v)) return {value:v};
  if (spec.type === 'relation') {
    const refs = spec.multiple ? v : [v];
    if (Array.isArray(refs) && refs.every(r => object(r) && Object.keys(r).length===2 &&
        agendaSet.has(r.agenda) && uuid.test(r.pageId))) return {value:v,refs};
  }
  return {reason:'FIELD_VALUE_WRONG_TYPE'};
}

export function planProfileMigration({
  fields, source, target, registry, snapshots, limit = 10, proofCompleteness,
}) {
  requireThat(proofCompleteness === 'all-active-source-all-d1-roots-and-registry', 'SNAPSHOT_INCOMPLETE');
  requireThat(Number.isSafeInteger(limit) && limit >= 1 && limit <= 50, 'INVALID_LIMIT');
  requireThat(object(fields) && object(snapshots) && Object.keys(fields).length === agendas.length &&
    Object.keys(snapshots).length === agendas.length, 'MISSING_AGENDA_CONTRACT');
  for (const a of agendas) {
    requireThat(okRevision(snapshots[a]) && Array.isArray(fields[a]) && fields[a].length > 0,
      'MISSING_AGENDA_CONTRACT');
    requireThat(fields[a].every(f=>object(f) && typeof f.id==='string' && f.id.length>0 &&
      ['text','number','boolean','object','list','gallery','relation'].includes(f.type) &&
      typeof f.group==='string' && ['content','publication'].includes(f.group)) &&
      new Set(fields[a].map(f=>f.id)).size===fields[a].length,'INVALID_FIELD_CONTRACT');
  }
  requireThat(Array.isArray(source) && Array.isArray(target) && Array.isArray(registry),'INVALID_SNAPSHOT');
  const pages = new Map(), claims = new Map(), roots = new Map(), linksByPage = new Map(), linksByProfile = new Map();
  for (const n of source) {
    requireThat(object(n) && agendaSet.has(n.agenda) && uuid.test(n.pageId) && okRevision(n.revision) &&
      object(n.values) && ['known','absent','unknown'].includes(n.identity?.kind) &&
      (n.identity.kind!=='known' || okId(n.identity.profileId)), 'INVALID_NOTION_SNAPSHOT');
    add(pages,n.pageId,n);
    if (n.identity.kind === 'known') add(claims,key(n.agenda,n.identity.profileId),n);
  }
  for (const d of target) {
    requireThat(object(d) && agendaSet.has(d.agenda) && okId(d.profileId) && okRevision(d.revision) &&
      typeof d.tombstoned === 'boolean' && object(d.values),'INVALID_D1_SNAPSHOT');
    add(roots,key(d.agenda,d.profileId),d);
  }
  for (const r of registry) {
    requireThat(object(r) && agendaSet.has(r.agenda) && okId(r.profileId) && uuid.test(r.pageId),
      'INVALID_REGISTRY_SNAPSHOT');
    add(linksByPage,r.pageId,r);
    add(linksByProfile,key(r.agenda,r.profileId),r);
  }
  const pairs = new Map(), held = [], operations = [], accounted = new Set();
  const hold = (n,reason,fieldId) => held.push({agenda:n.agenda,pageId:n.pageId,reason,...(fieldId?{fieldId}:{})});
  for (const n of sorted(source)) {
    const link = linksByPage.get(n.pageId) ?? [];
    if (pages.get(n.pageId).length !== 1) { hold(n,'DUPLICATE_NOTION_PAGE'); continue; }
    if (n.identity.kind === 'unknown') { hold(n,'NOTION_IDENTITY_UNREAD'); continue; }
    if (n.identity.kind === 'absent') {
      if (link.length) hold(n,'BLANK_NOTION_ID_WITH_EXISTING_REGISTRY');
      continue;
    }
    const p = key(n.agenda,n.identity.profileId);
    if (claims.get(p).length !== 1) { hold(n,'DUPLICATE_DECLARED_ID'); continue; }
    const links = linksByProfile.get(p) ?? [], ds = roots.get(p) ?? [];
    if (link.length!==1 || links.length!==1 || link[0]!==links[0]) {hold(n,'IDENTITY_REGISTRY_NOT_EXACT'); continue;}
    if (ds.length!==1 || ds[0].tombstoned) {hold(n,'D1_ROOT_MISSING_DUPLICATE_OR_TOMBSTONED'); continue;}
    accounted.add(p);
    pairs.set(n.pageId,ds[0]);
  }
  let comparedFields = 0, differences = 0;
  for (const n of sorted(source)) {
    const d = pairs.get(n.pageId);
    const candidateCreate = n.identity.kind === 'absent' && !linksByPage.has(n.pageId) &&
      pages.get(n.pageId).length === 1;
    if (!d && !candidateCreate) continue;
    // Creation is a separate intent only; adapter has to certify no possible
    // existing unlinked/legacy match. Production writer must recheck and claim
    // this stable external page owner atomically before allocating a D1 ID.
    if (!d && n.createProof !== 'no-existing-candidate-verified') {
      hold(n,'CREATE_IDENTITY_NOT_PROVEN'); continue;
    }
    const changes = [], relations = [], publication = [];
    let blocked = false;
    for (const spec of [...fields[n.agenda]].sort((a,b)=>compare(a.id,b.id))) {
      const raw = own(n.values,spec.id) ? n.values[spec.id] : undefined;
      // Applicability itself is an adapter-proven state, not an empty property.
      if (raw?.kind === 'not-applicable') {
        if (d && d.values[spec.id]?.kind !== 'not-applicable') {
          hold(n,'APPLICABILITY_MISMATCH',spec.id); blocked = true;
        }
        continue;
      }
      const next = fieldCell(raw,spec);
      const old = d ? fieldCell(own(d.values,spec.id)?d.values[spec.id]:undefined,spec) : null;
      if (next.reason || old?.reason) {
        hold(n,next.reason ?? old.reason,spec.id); blocked = true; continue;
      }
      const dependency = (next.refs??[]).some(ref=>pairs.get(ref.pageId)?.agenda!==ref.agenda);
      if (dependency) {
        hold(n,'RELATION_TARGET_UNVERIFIED',spec.id); blocked = true; continue;
      }
      if (d) comparedFields++;
      if (d && serialize(old.value) === serialize(next.value)) continue;
      if (d) differences++;
      const field = {id:spec.id,value:next.value,...(d?{before:old.value}:{})};
      (spec.group==='publication'?publication:spec.type==='relation'?relations:changes).push(field);
    }
    if (blocked || !(changes.length || relations.length || publication.length)) continue;
    operations.push({agenda:n.agenda,pageId:n.pageId,sourceRevision:n.revision,
      ...(d?{intent:'update',profileId:d.profileId,targetRevision:d.revision}:
        {intent:'create',ownerKey:`notion-profile:${n.agenda}:${n.pageId}`,createPolicy:'claim-before-create'}),
      changes,relations,publication});
  }
  // Existing roots are informational only; no deletion intent is representable.
  const unpairedTargets = sorted(target.filter(d=>!accounted.has(key(d.agenda,d.profileId))))
    .map(d=>({agenda:d.agenda,profileId:d.profileId,tombstoned:d.tombstoned}));
  const selected = operations.slice(0,limit);
  const scopes = Object.fromEntries(agendas.map(a=>[a,[...fields[a]].sort((x,y)=>compare(x.id,y.id))]));
  const snapshotDigest = digest({snapshots,source:sorted(source),target:sorted(target),registry:sorted(registry),fields:scopes});
  const approvalDigest = digest({version:1,snapshotDigest,limit,selected});
  return {approvalDigest,snapshotDigest,selected,unpairedTargets,held,
    counts:{paired:pairs.size,comparedFields,differences,eligible:operations.length,selected:selected.length}};
}
