import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { notionSyncHealth } from "../lib/notion-sync-health.ts";


test("catalog states never confuse blocked, quarantined and successful claims", () => {
  assert.equal(notionSyncHealth("service-catalog", { state: "BLOCKED" }).state, "BLOCKED");
  assert.equal(notionSyncHealth("service-catalog", { state: "DISABLED" }).state, "DISABLED");
  assert.equal(notionSyncHealth("service-catalog", { state: "QUARANTINED", reason: "RETRY" }).state, "CONFLICT");
  assert.deepEqual(
    notionSyncHealth("service-catalog", { state: "VERIFIED", optionId: "private-test-id" }),
    { event: "notion_sync_health", area: "service-catalog", state: "SYNCED", checked: 0, created: 0, updated: 1, conflicts: 0, failed: 0 },
  );
  assert.equal(notionSyncHealth("service-catalog", { state: "PAGE_READY" }).created, 1);
  assert.equal(notionSyncHealth("service-catalog", { state: "UNKNOWN" }).state, "ERROR");
  assert.deepEqual(notionSyncHealth("service-catalog", {
    state:"SYNCED",created:2,updated:3,verified:5,conflicts:0
  }), {event:"notion_sync_health",area:"service-catalog",state:"SYNCED",
    checked:5,created:2,updated:3,conflicts:0,failed:0});
  assert.equal(notionSyncHealth("service-catalog", {
    state:"REVIEW",created:1,conflicts:1
  }).state,"PARTIAL");
});


test("Facebook images report counts without post bodies or page identifiers", () => {
  const result = notionSyncHealth("facebook-images", {
    enabled: true, scanned: 12, created: 1, updated: 0, writtenBack: 2,
    conflicts: 0, failed: 0, invalid: 0,
    caption: "PRIVATE_TEXT", imageUrl: "SIGNED_URL",
  });
  assert.equal(result.state, "SYNCED");
  assert.equal(result.updated, 2);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_TEXT|SIGNED_URL/);
  assert.equal(notionSyncHealth("facebook-images", {
    enabled: true, scanned: 1, invalid: 1,
  }).state, "ERROR");
});


