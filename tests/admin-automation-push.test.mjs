import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ADMIN_PUSH_CATEGORIES,
  ADMIN_PUSH_EVENT_KEYS,
  DEFAULT_ADMIN_PUSH_EVENT_KEYS,
  isAdminPushEventAllowed,
  adminPushEventKey,
  legacyAdminPushEventKey,
  adminPushCategoryForEvent,
  parsePushCategories,
  parseStoredPushCategories,
  isAutomaticPushActor,
  completedAutomationRunStatus,
} from "../lib/admin-automation-push-policy.ts";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("adoption moderation is classified ahead of generic profile proposals", () => {
  assert.equal(
    adminPushEventKey("moderation_submission_actionable", "MODERATION_SUBMISSION", "adoption_dog"),
    "ADOPTION_REQUEST",
  );
  assert.equal(
    adminPushEventKey("moderation_submission_actionable", "MODERATION_SUBMISSION", "ADOPTION_DOG"),
    "ADOPTION_REQUEST",
  );
  assert.equal(
    adminPushEventKey(
      "moderation_submission_actionable",
      "MODERATION_SUBMISSION",
      "lost_found_case",
    ),
    "PROFILE_PROPOSAL",
  );
  const proposalOnly = ["PROFILE_PROPOSAL", "EVENTS_CONFIGURED"];
  const adoptionOnly = ["ADOPTION_REQUEST", "EVENTS_CONFIGURED"];
  assert.equal(
    isAdminPushEventAllowed(
      proposalOnly,
      "moderation_submission_actionable",
      "MODERATION_SUBMISSION",
      "adoption_dog",
    ),
    false,
  );
  assert.equal(
    isAdminPushEventAllowed(
      adoptionOnly,
      "moderation_submission_actionable",
      "MODERATION_SUBMISSION",
      "adoption_dog",
    ),
    true,
  );
  assert.equal(
    adminPushEventKey("adoption_inquiry_submitted", "ADOPTION_REQUEST"),
    "ADOPTION_REQUEST",
  );
  assert.equal(adminPushEventKey("unrecognized_event"), null);
});

test("legacy editorial delivery uses one shared category mapping", () => {
  for (const [resource, key] of [
    ["directory_profile_change_request", "SYSTEM_ACTIVITY"], // retired historic type, no new proposals
    ["news_tip", "COMMUNITY_TIP"],
    ["article_feedback", "COMMUNITY_TIP"],
    ["directory_inquiry", "COMMUNITY_TIP"],
    ["profile_review", "PROFILE_REVIEW"],
    ["adoption_request", "ADOPTION_REQUEST"],
    ["unrecognized_legacy_resource", "SYSTEM_ACTIVITY"],
  ]) {
    assert.equal(legacyAdminPushEventKey(resource), key, resource);
  }
  assert.match(read("lib/admin-push.ts"), /legacyAdminPushEventKey\(notification\.resource_type\)/);
});

test("manual admin run does not qualify for automation push", () => {
  assert.equal(isAutomaticPushActor("ADMIN", false), false);
  assert.equal(isAutomaticPushActor("ADMIN", true), false);
  assert.equal(isAutomaticPushActor("AUTOMATION", false), false);
});
test("system writes are not assumed to be automation", () => {
  for (const actor of ["SYSTEM", "PUBLIC", "PARTNER"]) {
    assert.equal(isAutomaticPushActor(actor, true), false);
  }
  assert.equal(isAutomaticPushActor("AUTOMATION", true), true);
});
test("successful zero-difference run yields NO_CHANGE, not a fake failure or success", () => {
  assert.equal(
    completedAutomationRunStatus({ status: "SUCCESS", created: 0, updated: 0 }),
    "NO_CHANGE",
  );
  assert.equal(
    completedAutomationRunStatus({ status: "SUCCESS", created: 0, updated: 0, draftCreated: 0 }),
    "NO_CHANGE",
  );
});
test("undocumented result counts never imply NO_CHANGE", () => {
  assert.equal(completedAutomationRunStatus({ status: "SUCCESS" }), "SUCCESS");
  assert.equal(
    completedAutomationRunStatus({ status: "SUCCESS", created: 1, updated: 0 }),
    "SUCCESS",
  );
});
test("partial and failed runs retain their failure semantics", () => {
  assert.equal(completedAutomationRunStatus({ status: "PARTIAL", created: 0 }), "PARTIAL_SUCCESS");
  assert.equal(
    completedAutomationRunStatus({ status: "FAILED", created: 0, updated: 0 }),
    "FAILED",
  );
});
test("explicit categories affect the actual server delivery policy", () => {
  assert.equal(adminPushCategoryForEvent("automation_run_started", "data"), "RUN_STARTED");
  assert.equal(adminPushCategoryForEvent("automation_run_success", "data"), "RUN_RESULTS");
  assert.equal(adminPushCategoryForEvent("automation_run_no_change", "data"), "RUN_RESULTS");
  assert.equal(adminPushCategoryForEvent("automation_run_failed", "data"), "ERRORS");
  assert.equal(adminPushCategoryForEvent("automation_run_partial_success", "data"), "ERRORS");
  assert.equal(adminPushCategoryForEvent("automation_run_no_change", "notion"), "IMPORT_SYNC");
  assert.equal(adminPushCategoryForEvent("automation_article_published", "editorial"), "PUBLISH");
  assert.equal(adminPushCategoryForEvent("public_article_feedback", "public"), null);
});
test("category preferences reject unknown fields and dedupe duplicates", () => {
  assert.deepEqual(parsePushCategories(["RUN_STARTED", "RUN_STARTED"]), ["RUN_STARTED"]);
  assert.deepEqual(parsePushCategories([]), []);
  assert.throws(() => parsePushCategories(["NOPE"]));
  assert.throws(() => parsePushCategories({ RUN_STARTED: true }));
});
test("stored category defaults are safe", () => {
  const fallback = parseStoredPushCategories("broken");
  assert.deepEqual(
    fallback.filter((x) => ADMIN_PUSH_EVENT_KEYS.includes(x)),
    DEFAULT_ADMIN_PUSH_EVENT_KEYS,
  );
  assert.deepEqual(parseStoredPushCategories("[]"), DEFAULT_ADMIN_PUSH_EVENT_KEYS);
  assert.deepEqual(parseStoredPushCategories('["EVENTS_CONFIGURED"]'), ["EVENTS_CONFIGURED"]);
  assert.ok(ADMIN_PUSH_CATEGORIES.includes("FACEBOOK_PUBLISHED"));
});
test("actual event emission is conditional on trusted actor provenance", () => {
  const events = read("lib/admin-automation-events.ts");
  assert.match(events, /isAutomaticPushActor\(input.actor, input.scheduled\)/);
  assert.match(events, /sourceType: "AUTOMATION_RUN"/);
  assert.match(events, /dedupeKey: `automation-run\/\$\{input.system\}/);
  assert.match(events, /safelyRecordAdminAutomationRunEvent/);
});
test("data runner emits STARTED and persisted final status, manual run passes ADMIN", () => {
  const src = read("lib/data-automation-runner.ts");
  assert.match(src, /await beginAutomationRun[\s\S]+status: "STARTED"/);
  assert.match(src, /await finishAutomationRun[\s\S]+completedAutomationRunStatus/);
  assert.match(src, /runSource\(source, options, "ADMIN"\)/);
});
test("scheduled discovery emits only for claimed advanced schedule", () => {
  const src = read("lib/data-automation-discovery-runner.ts");
  assert.match(src, /schedulePolicy === "ADVANCE_SCHEDULE"/);
  assert.match(src, /status: "STARTED"/);
  assert.match(src, /completedAutomationRunStatus/);
  assert.match(src, /PRESERVE_SCHEDULE/);
});
test("Gemini records manual and scheduled run events after persistence", () => {
  const src = read("lib/gemini-external-agent.ts");
  assert.match(src, /automation_run_success/);
  assert.match(src, /automation_run_failed/);
  assert.ok(
    src.indexOf("const written = await input.db.batch") <
      src.indexOf("await enqueueAutomationActionAdminNotification"),
  );
});
test("Notion observer uses deterministic scheduledTime, no blind NO_CHANGE", () => {
  const src = read("lib/admin-scheduled-observer.ts");
  assert.match(src, /Number.isSafeInteger\(input.scheduledTime\)/);
  assert.match(src, /status: "STARTED"/);
  assert.match(src, /status: "FAILED"/);
  assert.match(src, /counts.created === undefined && counts.updated === undefined/);
  const worker = read("worker/index.ts");
  assert.match(worker, /observeScheduledAutomation/);
  assert.doesNotMatch(worker, /notionEventsHelpEnabled/);
});
test("push queue is bounded and category suppression persists as terminal delivery", () => {
  const src = read("lib/admin-push.ts");
  assert.match(src, /MAX_DELIVERIES_PER_SWEEP = 50/);
  assert.match(src, /ON CONFLICT\(event_id, subscription_id\) DO NOTHING/);
  assert.match(src, /muted \? "dead" : "pending"/);
  assert.match(src, /category_disabled/);
});
test("test push is user-requested, subscription-scoped and rate-limited", () => {
  const src = read("lib/admin-push.ts");
  assert.match(src, /export async function enqueueAdminPushTest/);
  assert.match(src, /event_type = 'admin_push_test'/);
  assert.match(src, /60_000/);
  assert.match(src, /e.event_type <> 'admin_push_test' OR e.resource_ref = \?/);
});
test("subscription endpoints require admin and same-origin JSON", () => {
  const src = read("app/api/admin/push/subscription/route.ts");
  assert.match(src, /getAdminApiUser/);
  assert.match(src, /validJsonRequest/);
  assert.match(src, /action === "test"/);
  assert.match(src, /action === "categories"/);
  assert.match(src, /getAdminPushDeviceReport/);
});
test("history is admin-only, bounded and supports read receipts", () => {
  const page = read("app/admin/operations/automaticke-udalosti/page.tsx");
  const route = read("app/api/admin/push/history/route.ts");
  assert.match(page, /requireAdminPageUser/);
  assert.match(page, /LIMIT 41/);
  assert.match(page, /e.id < \?/);
  assert.match(page, /admin_notification_read_receipts/);
  assert.match(route, /getAdminApiUser/);
  assert.match(route, /source_type = 'AUTOMATION_RUN'/);
});
test("schema changes are narrowly additive and do not auto-migrate prod", () => {
  const sql = read("drizzle/0116_admin_automation_push.sql");
  assert.match(sql, /ADD COLUMN categories_json/);
  assert.match(sql, /CREATE TABLE admin_notification_read_receipts/);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM|TRUNCATE/i);
});
test("iPhone permission and notificationclick continue to use gated admin scope", () => {
  const settings = read("components/admin-pwa-settings.tsx");
  const sw = read("public/sw.js");
  assert.match(settings, /isIos\(\) && !isStandalone\(\)/);
  assert.match(settings, /await Notification.requestPermission\(\)/);
  assert.match(settings, /onClick=\{enableNotifications\}/);
  assert.match(sw, /safeAdminPath/);
  assert.match(sw, /self.clients.openWindow\(target\)/);
});

test("event-level push settings handle independent device switches and never ping on unknown events", () => {
  const saved = parseStoredPushCategories("broken");
  assert.equal(
    isAdminPushEventAllowed(saved, "gemini_profile_created", "GEMINI_CREATED", "DIRECTORY"),
    true,
  );
  assert.equal(isAdminPushEventAllowed(saved, "gemini_run_failed", "GEMINI_RUN", "gemini"), false);
  assert.equal(isAdminPushEventAllowed(saved, "facebook_image_published", "FACEBOOK_IMAGE"), true);
  assert.equal(isAdminPushEventAllowed(saved, "facebook_image_failed", "FACEBOOK_IMAGE"), false);
  assert.equal(
    isAdminPushEventAllowed(saved, "partner_account_registered", "PARTNER_ACCOUNT_REGISTRATION"),
    true,
  );
  assert.equal(isAdminPushEventAllowed(saved, "quality_missing_found", "QUALITY_MISSING"), false);
  assert.equal(isAdminPushEventAllowed(saved, "not_recognized"), false);
  assert.equal(isAdminPushEventAllowed(["EVENTS_CONFIGURED"], "partner_account_registered"), false);
  assert.equal(isAdminPushEventAllowed(["EVENTS_CONFIGURED"], "admin_push_test"), true);
});

test("Notion run receipts stay in operational history, not workspace alerts or phone push", () => {
  // Even explicitly enabled system categories must not ping for hourly Notion checks.
  const allSystemCategories = ["SYSTEM_FAILURE", "SYSTEM_ACTIVITY", "EVENTS_CONFIGURED"];
  for (const event of [
    "automation_run_started",
    "automation_run_success",
    "automation_run_no_change",
    "automation_run_partial_success",
    "automation_run_failed",
    "automation_run_skipped",
    "automation_run_cancelled",
  ]) {
    assert.equal(adminPushEventKey(event, "AUTOMATION_RUN", "notion"), null, event);
    assert.equal(
      isAdminPushEventAllowed(allSystemCategories, event, "AUTOMATION_RUN", "notion"),
      false,
      event,
    );
  }

  // Real requests and other system problems keep their prior policies.
  assert.equal(
    adminPushEventKey("automation_run_failed", "AUTOMATION_RUN", "data"),
    "SYSTEM_FAILURE",
  );
  assert.equal(
    isAdminPushEventAllowed(allSystemCategories, "automation_run_failed", "AUTOMATION_RUN", "data"),
    true,
  );
  assert.equal(
    adminPushEventKey(
      "automation_draft_created",
      "AUTOMATION_ACTION",
      "automation_draft_veterinari",
    ),
    "GEMINI_PROFILE",
  );
  assert.equal(
    adminPushEventKey("facebook_image_imported", "FACEBOOK_IMAGE", "notion"),
    "FACEBOOK_IMPORTED",
  );

  // Filter old persisted rows, not just new records. Receipts are still written
  // and available for operational Notion status and manual history inspection.
  const hiddenReceipt = "AND NOT (e.source_type='AUTOMATION_RUN' AND e.resource_type='notion')";
  assert.ok(read("lib/admin-workspace-feed.ts").includes(hiddenReceipt));
  const push = read("lib/admin-push.ts");
  assert.ok(push.includes(hiddenReceipt));
  assert.match(
    push,
    /isAdminPushEventAllowed\(\s*parseStoredPushCategories\(row.categories_json\),\s*row.event_type,\s*row.source_type,\s*row.resource_type,?\s*\)/,
  );
  assert.match(read("lib/admin-automation-events.ts"), /sourceType: "AUTOMATION_RUN"/);
  assert.match(read("lib/notion-sync-run-receipts.ts"), /FROM admin_notification_events/);
  assert.match(
    read("app/admin/operations/automaticke-udalosti/page.tsx"),
    /e.source_type = 'AUTOMATION_RUN'/,
  );
});

test("approved Partner edits notify Admin via existing profile-proposal channel", () => {
  for (const eventType of [
    "partner_profile_direct_edit",
    "partner_event_direct_edit",
    "partner_help_direct_edit",
  ]) {
    assert.equal(adminPushEventKey(eventType, "PARTNER_PUBLIC_EDIT"), "PROFILE_PROPOSAL");
    assert.equal(
      isAdminPushEventAllowed(["PROFILE_PROPOSAL"], eventType, "PARTNER_PUBLIC_EDIT"),
      true,
    );
    assert.equal(isAdminPushEventAllowed([], eventType, "PARTNER_PUBLIC_EDIT"), false);
  }
  assert.equal(
    adminPushEventKey("partner_lifecycle_requested", "PARTNER_LIFECYCLE"),
    "PARTNER_REQUEST",
  );
  assert.equal(
    isAdminPushEventAllowed(
      ["PARTNER_REQUEST"],
      "partner_lifecycle_requested",
      "PARTNER_LIFECYCLE",
    ),
    true,
  );
});
