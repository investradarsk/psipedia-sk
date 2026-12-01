import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("retained review markers no longer trigger event and Help sweeps",()=>{
  const worker=read("worker/index.ts");
  assert.doesNotMatch(worker,/runNotionEventsHelpSyncSweep|runNotionEventSyncSweep|mirrorAdminReviewFlagToNotion/);
  assert.equal(existsSync(new URL("../lib/notion-admin-review-field.ts",import.meta.url)),false);
});

test("local review preserves approved partner ownership independently of Notion",()=>{
  const review=read("lib/admin-notion-review-lock.ts");
  const store=read("lib/admin-entity-review-store.ts");
  assert.match(review,/pc\.status='APPROVED'/);
  assert.match(review,/pm\.revoked_at IS NULL/);
  assert.match(store,/partnerReviewOwnerSql\(entityType,"\?2"\)/);
  assert.doesNotMatch(store,/mirrorAdminReviewFlagToNotion|notionRequest/);
});
