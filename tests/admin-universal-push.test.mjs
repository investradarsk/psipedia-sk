import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("0071 is additive and creates the universal event plus delivery model",()=>{
  const migration=read("drizzle/0071_admin_universal_notifications.sql");
  assert.match(migration,/CREATE TABLE `admin_notification_runtime`/);
  assert.match(migration,/rollout_started_at/);
  assert.match(migration,/CREATE TABLE `admin_notification_events`/);
  assert.match(migration,/admin_notification_events_dedupe_unique/);
  assert.match(migration,/CREATE TABLE `admin_push_event_deliveries`/);
  assert.match(migration,/admin_push_event_deliveries_event_subscription_unique/);
  assert.doesNotMatch(migration,/DROP TABLE|ALTER TABLE/);
});

test("universal delivery preserves subscription boundary, per-device dedupe and deterministic admin self-suppression",()=>{
  const push=read("lib/admin-push.ts");
  assert.match(push,/e\.created_at >= \?/);
  assert.match(push,/d\.event_id = e\.id AND d\.subscription_id = \?/);
  assert.match(push,/e\.actor_type = 'ADMIN' AND e\.actor_ref = \?/);
  assert.match(push,/e\.actor_type <> 'ADMIN'/);
  assert.match(push,/hashPii\(normalizeEmail\(email\), key\)/);
  assert.match(push,/ON CONFLICT\(event_id, subscription_id\) DO NOTHING/);
  assert.match(push,/LIMIT 50/);
  assert.match(push,/MAX_ATTEMPTS = 3/);
  assert.match(push,/result\.expired/);
  assert.match(push,/admin_push_event_deliveries[\s\S]+status = 'dead'/);
  assert.match(push,/DELETE FROM admin_notification_events/);
  assert.match(push,/source_type='AUTOMATION_ACTION'/);
  assert.match(push,/event_type='automation_draft_created'/);
  assert.match(push,/LOWER\(p\.status\)='draft'/);
});

test("payloads stay short, admin-only and free of raw submission PII",()=>{
  const events=read("lib/admin-notifications.ts");
  assert.match(events,/normalizeAdminNotificationPath\(input\.targetUrl\)/);
  assert.match(events,/title: clean\(input\.title, 60/);
  assert.match(events,/body: clean\(input\.body, 160/);
  assert.match(events,/tag: clean\(input\.tag, 80/);
  assert.doesNotMatch(events,/request_message|request_note|reviewer.*email|contact_phone|contact_email/);
});

test("Partner registration alerts cover magic-link, password and Google creation without ordinary login alerts",()=>{
  const notifications=read("lib/admin-notifications.ts");
  assert.match(notifications,/enqueuePartnerAccountRegistrationAdminNotification/);
  assert.match(notifications,/partner_account_registered/);
  assert.match(notifications,/\/admin\/partners\/accounts\//);

  const auth=read("lib/partner-auth.ts");
  const created=auth.slice(auth.indexOf("if (created.created)"),auth.indexOf("// Public response remains identical"));
  assert.match(created,/enqueuePartnerAccountRegistrationAdminNotification/);
  const login=auth.slice(auth.indexOf('if (!existing && mode === "LOGIN")'),auth.indexOf("let account = existing"));
  assert.doesNotMatch(login,/enqueuePartnerAccountRegistrationAdminNotification/);

  const password=read("lib/partner-password-auth.ts");
  const passwordRegister=password.slice(password.indexOf("export async function registerPartnerWithPassword"),password.indexOf("export async function loginPartnerWithPassword"));
  assert.match(passwordRegister,/if\(created\)[\s\S]+enqueuePartnerAccountRegistrationAdminNotification/);

  const google=read("lib/partner-google-auth.ts");
  const googleCreate=google.slice(google.indexOf("const accountId=crypto.randomUUID()"),google.indexOf("export async function getPendingGoogleLink"));
  assert.match(googleCreate,/createActiveGooglePartnerAccount[\s\S]+enqueuePartnerAccountRegistrationAdminNotification/);
});

test("Partner actionable creation events have universal admin push coverage",()=>{
  const claims=read("lib/partner-claims.ts");
  assert.match(claims,/partner_claim_submitted/);
  assert.match(claims,/partner_verification_requested/);
  assert.match(claims,/\/admin\/partners\/claims\//);
  assert.match(claims,/\/admin\/partners\/verifications\//);

  const changes=read("lib/partner-profile-changes.ts");
  assert.match(changes,/partner_profile_change_submitted/);
  assert.match(changes,/\/admin\/partners\/changes\//);

  const profiles=read("lib/partner-new-profile.ts");
  assert.match(profiles,/partner_new_profile_submitted/);
  assert.match(profiles,/\/admin\/partners\/submissions\//);

  const events=read("lib/partner-events.ts");
  assert.match(events,/partner_event_submitted/);
  assert.match(events,/partner_event_change_submitted/);
  assert.match(events,/\/admin\/partners\/events\//);

  const commercial=read("lib/partner-commercial.ts");
  assert.match(commercial,/partner_commercial_lead_created/);
  assert.match(commercial,/\/admin\/partners\/commercial\//);
});

test("Partner commercial agreement lifecycle has universal push coverage with admin self-suppression identity",()=>{
  const source=read("lib/partner-commercial-agreements.ts");
  assert.match(source,/adminNotificationAdminActorRef/);
  assert.match(source,/partner_commercial_agreement_created/);
  assert.match(source,/partner_commercial_agreement_updated/);
  assert.match(source,/partner_commercial_payment_paid/);
  assert.match(source,/partner_commercial_payment_waived/);
  assert.match(source,/partner_commercial_agreement_activated/);
  assert.match(source,/partner_commercial_entitlement_paused/);
  assert.match(source,/partner_commercial_agreement_cancelled/);
  assert.match(source,/partner_commercial_agreement_expired/);
  assert.match(source,/actorType:"SYSTEM"/);
  assert.match(source,/\/admin\/partners\/commercial\/agreements\//);
  assert.match(source,/partner_commercial_admin_push_enqueue/);
});

test("public, review, automation and geo actionable events have push coverage",()=>{
  const inquiry=read("lib/directory-inquiry-notifications.ts");
  assert.match(inquiry,/directory_inquiry_submitted/);
  assert.match(inquiry,/notificationType === "new"/);

  const editorial=read("lib/admin-notifications.ts");
  assert.doesNotMatch(editorial,/directory_profile_change_submitted/);
  assert.match(editorial,/news_tip_submitted/);
  assert.match(editorial,/negative_article_feedback_submitted/);
  assert.match(editorial,/Boolean\(row\.helpful\)/);

  const reviews=read("lib/profile-review-submission.ts");
  assert.match(reviews,/profile_review_submitted/);
  assert.match(reviews,/PENDING_REVIEW/);

  const automation=read("lib/data-automation-runner.ts");
  const automationEvents=read("lib/admin-notifications.ts");
  const push=read("lib/admin-push.ts");
  assert.match(automationEvents,/enqueueAutomationActionAdminNotification/);
  assert.doesNotMatch(automationEvents,/eventType: "automation_source_issue"/);
  assert.match(automationEvents,/eventType: "automation_draft_created"/);
  assert.match(automationEvents,/sourceType: "AUTOMATION_ACTION"/);
  assert.doesNotMatch(automation,/enqueuePersistentAutomationSourceIssueAdminNotification/);
  assert.doesNotMatch(automation,/enqueueAutomationFindingAdminNotification|enqueueEditorialNotification/);
  assert.match(push, /e\.source_type <> 'AUTOMATION_ACTION' OR e\.event_type = 'automation_draft_created'/);
  assert.match(push, /row\.event_type === "automation_source_issue"/);

  const geo=read("lib/geo-store.ts");
  assert.match(geo,/\["NEEDS_REVIEW", "STALE", "FAILED"\]/);
  assert.match(geo,/adminNotificationAdminActorRef\(input\.actorRef\)/);
  assert.match(geo,/current\.geocodeStatus !== point\.geocodeStatus \|\| current\.lastErrorCode !== point\.lastErrorCode/);
  assert.match(geo,/point\.lastErrorAt \?\? now/);
  assert.match(geo,/dedupeKey: `geo\/\$\{input\.point\.id\}\/\$\{input\.activationKey\}/);
});

test("remaining Attention sources use the rollout watermark instead of replaying historical backlog",()=>{
  const events=read("lib/admin-notifications.ts");
  const push=read("lib/admin-push.ts");
  assert.match(events,/admin_notification_runtime/);
  assert.match(events,/created_at >= \?/);
  assert.match(events,/activationIso < rolloutStartedAt/);
  assert.match(events,/ADOPTION_STALE_DAYS/);
  assert.match(events,/partner_commercial_agreements/);
  assert.match(events,/status='ACTIVE' AND end_at>\? AND end_at<=\?/);
  assert.match(events,/partner_commercial_agreement_expiring/);
  assert.match(events,/submitterType === "ADMIN"/);
  assert.match(events,/candidate\.startsWith\("admin:"\) && candidate\.includes\("@"\)/);
  assert.match(events,/adminNotificationAdminActorRef\(candidate\.slice\("admin:"\.length\)\)/);
  assert.match(events,/adminNotificationAdminActorRef\(candidate\)/);
  assert.match(push,/enqueueUncoveredAttentionAdminNotifications/);
});

test("live intake mirrors push while retry and reminder sweeps cannot replay historical submissions",()=>{
  const editorial=read("lib/editorial-notifications.ts");
  const inquiry=read("lib/directory-inquiry-notifications.ts");
  assert.match(editorial,/if \(options\.mirrorAdminPush\) await mirrorAdminPushEvent/);
  assert.match(inquiry,/notificationType === "new" && options\.mirrorAdminPush/);

  for(const path of [
    "app/api/article-feedback/route.ts",
    "app/api/news-tips/route.ts",
  ]){
    assert.match(read(path),/mirrorAdminPush: true/);
  }
  // Retired anonymous profile proposals must never create push events.
  const retired = read("app/api/directory/profile-change-requests/route.ts");
  assert.match(retired, /status: 410/);
  assert.doesNotMatch(retired, /mirrorAdminPush|processEditorialNotification|createDirectoryProfileChangeRequest/);
  assert.match(read("app/api/directory/inquiries/route.ts"),/mirrorAdminPush: saved\.created/);

  const worker=read("worker/index.ts");
  assert.doesNotMatch(worker,/mirrorAdminPush/);
  assert.doesNotMatch(editorial.slice(editorial.indexOf("export async function runEditorialNotificationSweep")),/mirrorAdminPush:\s*true/);
  assert.doesNotMatch(inquiry.slice(inquiry.indexOf("export async function runDirectoryInquiryReminderSweep")),/mirrorAdminPush:\s*true/);
});

test("canonical submissions remain independent from the optional push schema",()=>{
  for(const path of [
    "lib/profile-review-submission.ts",
    "lib/partner-profile-changes.ts",
    "lib/partner-new-profile.ts",
    "lib/partner-events.ts",
  ]){
    const source=read(path);
    assert.doesNotMatch(source,/adminNotificationEventStatement/);
    assert.match(source,/enqueueAdminNotificationEvent/);
    assert.match(source,/catch \(error\)/);
  }
});

test("legacy push remains drain-only and universal push does not create a parallel email channel",()=>{
  const push=read("lib/admin-push.ts");
  const events=read("lib/admin-notifications.ts");
  const migration=read("drizzle/0071_admin_universal_notifications.sql");
  assert.match(push,/const remaining = Math\.max\(0, MAX_DELIVERIES_PER_SWEEP - eventRows\.results\.length\)/);
  assert.match(push,/FROM admin_push_deliveries d/);
  assert.doesNotMatch(events,/sendEmail|Resend|notify.*Email|editorial_email/i);
  assert.doesNotMatch(migration,/email_outbox|recipient_email/);
});

test("five-minute admin push and isolated per-minute Facebook publishing preserve hourly work and due checks",()=>{
  const wrangler=read("wrangler.jsonc");
  const worker=read("worker/index.ts");
  const pushCron="*/5 * * * *";
  const facebookCron="* * * * *";
  // Match the actual cron array, not an outdated exact-one-trigger string.
  // The set and length must match exactly: no missing, duplicate or extra triggers.
  const cronArray=wrangler.match(/"crons"\s*:\s*(\[[^\]]*\])/);
  assert.ok(cronArray,"wrangler must declare its Cron Triggers");
  const configuredCrons=JSON.parse(cronArray[1]);
  assert.deepEqual(
    [...configuredCrons].sort(),
    [pushCron,facebookCron].sort(),
    "only the existing five-minute and per-minute triggers are allowed",
  );
  assert.ok(worker.includes(`ADMIN_PUSH_CRON = "${pushCron}"`));
  // The one-minute Facebook publisher must return before the five-minute and
  // hourly work so frequent publishing never triggers unrelated sweeps.
  // Search only inside the scheduled dispatcher. A separate hourly-policy
  // helper intentionally checks the same cron string before this function,
  // but it must not be mistaken for the executable per-minute branch.
  const scheduledStart=worker.indexOf("async scheduled(controller:");
  assert.ok(scheduledStart>0,"Worker must expose the scheduled dispatcher");
  const minuteStart=worker.indexOf(`if (controller.cron === "${facebookCron}") {`,scheduledStart);
  const fiveMinuteStart=worker.indexOf(`if (controller.cron === "${pushCron}" &&`,minuteStart);
  assert.ok(minuteStart>scheduledStart && fiveMinuteStart>minuteStart,"per-minute dispatch must precede five-minute work");
  const minuteBranch=worker.slice(minuteStart,fiveMinuteStart);
  assert.match(minuteBranch,/runFacebookImagePublishSweep/);
  assert.match(minuteBranch,/return;/);
  assert.doesNotMatch(minuteBranch,/runScheduledAdminPush|runDataAutomationSweep|runNotionArticleSyncSweep/);
  assert.match(worker,/if \(controller\.cron !== ADMIN_PUSH_CRON\) return true;/);
  assert.match(worker,/scheduledTime/);
  assert.match(worker,/getUTCMinutes\(\) === 0/);
  const fastBranch=worker.slice(worker.indexOf("if (!isFullHourlyScheduledSweep(controller))"),worker.indexOf("const [summary, editorial"));
  assert.match(fastBranch,/runScheduledAdminPush\(env\)/);
  // The direct Gemini queue runs before the fast path; profile sync is retired.
  assert.doesNotMatch(fastBranch,/observeScheduledAutomation/);
  assert.doesNotMatch(fastBranch,/runNotionDirectoryBootstrapSweep/);
  assert.doesNotMatch(fastBranch,/runNotionEshopBootstrapSweep/);
  assert.doesNotMatch(fastBranch,/runGeminiManualBackgroundSweep/);
  assert.match(worker,/await sweepExternalGemini\(/);
  assert.match(fastBranch,/return;/);
  assert.doesNotMatch(fastBranch,/runNotionDirectoryBootstrapSweep/);
  assert.doesNotMatch(
    fastBranch,
    /runNotion(?:Article|Breed|Event|Directory)SyncSweep|runEditorialNotificationSweep|runPartnerNotificationSweep/,
  );
  assert.match(worker,/const adminPush = await runScheduledAdminPush\(env\)/);
});

test("settings retain existing alerts and now allow real per-device automation preferences",()=>{
  const settings=read("components/admin-pwa-settings.tsx");
  assert.match(settings,/nových podaniach, Partner aktivitách a závažných problémoch automatizácií/);
  assert.match(settings,/Čo má pípať na tomto zariadení/);
  assert.match(settings,/action: "categories"/);
  assert.match(settings,/action: "test"/);
  const push=read("lib/admin-push.ts");
  assert.match(push,/parseStoredPushCategories/);
  assert.match(push,/category_disabled/);
});
