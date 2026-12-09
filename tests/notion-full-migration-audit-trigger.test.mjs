import { test } from 'node:test';
import assert from 'node:assert/strict';
import {assertMigrationAuditTrigger as trigger} from '../scripts/notion-full-migration-audit-trigger.mjs';
const main={GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'investradarsk/psipedia-sk'};
const push={...main,GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1'};
const before=Date.parse('2026-12-09T10:00:00Z');
const after=Date.parse('2026-12-09T14:00:00Z');
test('manual main remains available and rejects other refs',()=>{
 const env={...main,GITHUB_EVENT_NAME:'workflow_dispatch'};
 assert.doesNotThrow(()=>trigger('legacy-profiles',env));
 assert.doesNotThrow(()=>trigger('article_inventory',env));
 assert.throws(()=>trigger('profiles',{...env,GITHUB_REF:'refs/heads/dot/audit'}),/MANUAL_MAIN_ONLY/);
 assert.throws(()=>trigger('profiles',{...env,GITHUB_REPOSITORY:'fork/psipedia-sk'}),/MANUAL_MAIN_ONLY/);
});
test('exact opt-in push authorizes only the strict profile readback',()=>{
 assert.doesNotThrow(()=>trigger('profiles',{...push,PSIPEDIA_MIGRATION_AUDIT_SCOPE:'profiles'},before));
 assert.throws(()=>trigger('article_full_text',{...push,PSIPEDIA_MIGRATION_AUDIT_SCOPE:'article_full_text'},before),/MIGRATION_AUDIT_TRIGGER_REJECTED/);
});
test('reject tampered marker, repeat, expiry and scope confusion',()=>{
 const env={...push,PSIPEDIA_MIGRATION_AUDIT_SCOPE:'profiles'};
 for(const [scope,x,now,read] of [
  ['profiles',env,before,()=>Buffer.from('modified')],
  ['profiles',{...env,GITHUB_RUN_ATTEMPT:'2'},before],
  ['profiles',env,after],
  ['legacy-profiles',env,before],
  ['article_full_text',env,before],
  ['profiles',{...env,GITHUB_EVENT_NAME:'pull_request'},before]
 ])assert.throws(()=>trigger(scope,x,now,read),/MIGRATION_AUDIT_TRIGGER_REJECTED/);
});
