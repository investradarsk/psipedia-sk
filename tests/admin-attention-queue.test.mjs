import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import {
  ADMIN_ATTENTION_QUERY_COUNT,
  adminAttentionQueueSourceTypes,
  filterAdminAttentionItems,
  isAdminAttentionActive,
  mapAdoptionStaleAttention,
  mapAutomationActionAttention,
  mapArticleFeedbackAttention,
  mapArticleAuthorizationAttention,
  mapDirectoryInquiryAttention,
  mapGeoLocationAttention,
  mapModerationAttention,
  mapProfileReviewAttention,
  mapNewsTipAttention,
  mapPartnerClaimAttention,
  mapPartnerVerificationAttention,
  mapPartnerCommercialAttention,
  mapPartnerCommercialAgreementAttention,
  sortAdminAttentionItems,
  summarizeAdminAttention,
} from "../lib/admin-attention-queue.ts";

const NOW = new Date("2026-09-15T12:00:00.000Z");

function manualItem(overrides = {}) {
  return {
    key: "news-tip:1",
    sourceType: "NEWS_TIP",
    sourceId: "1",
    title: "Test",
    reason: "Test",
    priority: "MEDIUM",
    status: "new",
    attentionState: "NEW",
    createdAt: "2026-09-10T12:00:00.000Z",
    relevantAt: "2026-09-10T12:00:00.000Z",
    ageDays: 5,
    targetHref: "/admin/tipy#tip-1",
    ...overrides,
  };
}

test("moderation presentation maps the existing lifecycle and ignores unsupported organization-change UI", () => {
  const quarantined = mapModerationAttention({
    id: "submission-1",
    resourceType: "LOST_FOUND_CASE",
    operation: "CREATE",
    status: "QUARANTINED",
    riskFlagsJson: '["duplicate"]',
    createdAt: "2026-09-12T12:00:00.000Z",
    updatedAt: "2026-09-13T12:00:00.000Z",
  }, NOW);
  const approved = mapModerationAttention({
    id: "submission-2",
    resourceType: "ADOPTION_DOG",
    operation: "UPDATE",
    status: "APPROVED",
    riskFlagsJson: "[]",
    createdAt: "2026-09-11T12:00:00.000Z",
    updatedAt: "2026-09-14T12:00:00.000Z",
  }, NOW);
  assert.equal(quarantined?.attentionState, "IN_PROGRESS");
  assert.equal(quarantined?.priority, "HIGH");
  assert.equal(quarantined?.targetHref, "/admin/stratene-najdene");
  assert.equal(approved?.attentionState, "RESOLVED");
  assert.equal(isAdminAttentionActive(approved), false);
  assert.equal(mapModerationAttention({
    id: "submission-3",
    resourceType: "ORGANIZATION_CHANGE",
    operation: "UPDATE",
    status: "PENDING_REVIEW",
    riskFlagsJson: "[]",
    createdAt: "2026-09-12T12:00:00.000Z",
    updatedAt: "2026-09-12T12:00:00.000Z",
  }, NOW), null);
});


test("profile review Attention uses direct detail links, deterministic priority and resolves after moderation", () => {
  const pending = mapProfileReviewAttention({
    id: "review-1", status: "PENDING_REVIEW", riskFlagsJson: "[]",
    createdAt: "2026-09-15T10:00:00.000Z", updatedAt: "2026-09-15T10:00:00.000Z",
    targetName: "Veterina Test", targetType: "DIRECTORY_PROFILE", targetCategory: "veterinari",
  }, NOW);
  const risky = mapProfileReviewAttention({ ...pending, id: "review-2", riskFlagsJson: '["EXCESSIVE_URLS"]' }, NOW);
  const visible = mapProfileReviewAttention({ ...pending, id: "review-3", status: "VISIBLE", updatedAt: "2026-09-15T11:00:00.000Z" }, NOW);
  const rejected = mapProfileReviewAttention({ ...pending, id: "review-4", status: "REJECTED", updatedAt: "2026-09-15T11:00:00.000Z" }, NOW);
  assert.equal(pending.sourceType, "PROFILE_REVIEW_MODERATION");
  assert.equal(pending.priority, "MEDIUM");
  assert.equal(pending.attentionState, "NEW");
  assert.equal(pending.targetHref, "/admin/recenzie-profilov/review-1");
  assert.equal(risky.priority, "HIGH");
  assert.equal(visible.attentionState, "RESOLVED");
  assert.equal(rejected.attentionState, "DISMISSED");
  assert.equal(isAdminAttentionActive(visible), false);
});

test("news tip lifecycle keeps reviewing active and terminal states in history", () => {
  const fresh = mapNewsTipAttention({ id: 7, title: "Nový tip", topic: "veda", status: "new", createdAt: "2026-09-14T12:00:00.000Z", updatedAt: "2026-09-14T12:00:00.000Z" }, NOW);
  const reviewing = mapNewsTipAttention({ id: 8, title: "Overujem", topic: "veda", status: "reviewing", createdAt: "2026-09-13T12:00:00.000Z", updatedAt: "2026-09-14T12:00:00.000Z" }, NOW);
  const used = mapNewsTipAttention({ id: 9, title: "Hotovo", topic: "veda", status: "used", createdAt: "2026-09-10T12:00:00.000Z", updatedAt: "2026-09-15T08:00:00.000Z" }, NOW);
  assert.equal(fresh.attentionState, "NEW");
  assert.equal(reviewing.attentionState, "IN_PROGRESS");
  assert.equal(isAdminAttentionActive(reviewing), true);
  assert.equal(used.attentionState, "RESOLVED");
  assert.equal(isAdminAttentionActive(used), false);
  assert.equal(fresh.targetHref, "/admin/tipy#tip-7");
});

test("directory inquiry keeps read items active and resolved items only in history", () => {
  const fresh = mapDirectoryInquiryAttention({ id: 9, profileName: "Veterina", profileCategory: "veterinari", status: "new", createdAt: "2026-09-15T06:00:00.000Z" }, NOW);
  const stale = mapDirectoryInquiryAttention({ id: 10, profileName: "Veterina", profileCategory: "veterinari", status: "new", createdAt: "2026-09-13T12:00:00.000Z" }, NOW);
  const read = mapDirectoryInquiryAttention({ id: 11, profileName: "Veterina", profileCategory: "veterinari", status: "read", createdAt: "2026-09-13T12:00:00.000Z", updatedAt: "2026-09-14T12:00:00.000Z" }, NOW);
  const resolved = mapDirectoryInquiryAttention({ id: 12, profileName: "Veterina", profileCategory: "veterinari", status: "resolved", createdAt: "2026-09-13T12:00:00.000Z", updatedAt: "2026-09-15T11:00:00.000Z" }, NOW);
  assert.equal(fresh.priority, "MEDIUM");
  assert.equal(stale.priority, "HIGH");
  assert.equal(read.attentionState, "IN_PROGRESS");
  assert.equal(isAdminAttentionActive(read), true);
  assert.equal(resolved.attentionState, "RESOLVED");
  assert.equal(isAdminAttentionActive(resolved), false);
  assert.equal(stale.targetHref, "/admin/dopyty#dopyt-10");
});

test("negative article feedback has an admin-safe deep link even when the public target is missing", () => {
  const active = mapArticleFeedbackAttention({
    id: 14,
    articleTitle: "Odstránený článok",
    articlePath: "/novinky/uz-neexistuje",
    status: "new",
    createdAt: "2026-09-15T10:00:00.000Z",
    updatedAt: null,
  }, NOW);
  const resolved = mapArticleFeedbackAttention({
    id: 15,
    articleTitle: "Starší podnet",
    articlePath: "/zdravie/starsi-clanok",
    status: "resolved",
    createdAt: "2026-09-10T10:00:00.000Z",
    updatedAt: "2026-09-15T11:00:00.000Z",
  }, NOW);
  assert.equal(active.sourceType, "ARTICLE_FEEDBACK");
  assert.equal(active.targetHref, "/admin/hodnotenia#hodnotenie-14");
  assert.equal(isAdminAttentionActive(active), true);
  assert.equal(isAdminAttentionActive(resolved), false);
});

test("adoption adapter reuses existing stale contracts without inventing urgency", () => {
  const stale = mapAdoptionStaleAttention({ id: 11, name: "Neo", status: "ACTIVE", lastVerifiedAt: "2026-08-11T12:00:00.000Z", createdAt: "2026-05-01T12:00:00.000Z" }, NOW);
  const veryStale = mapAdoptionStaleAttention({ id: 12, name: "Rex", status: "RESERVED", lastVerifiedAt: "2026-07-20T12:00:00.000Z", createdAt: "2026-05-01T12:00:00.000Z" }, NOW);
  const neverVerified = mapAdoptionStaleAttention({ id: 13, name: "Luna", status: "ACTIVE", lastVerifiedAt: null, createdAt: "2026-06-01T12:00:00.000Z" }, NOW);
  assert.equal(stale.priority, "MEDIUM");
  assert.equal(veryStale.priority, "HIGH");
  assert.equal(neverVerified.priority, "HIGH");
  assert.equal(stale.attentionState, "NEW");
  assert.equal(stale.targetHref, "/admin/adopcie/11");
});

test("Partner commercial Attention maps lifecycle, stable key and direct deep link", () => {
  const fresh=mapPartnerCommercialAttention({id:"lead-1",interestType:"PREMIUM_PROFILE",status:"NEW",resourceName:"Veterina",createdAt:"2026-09-15T10:00:00.000Z",updatedAt:"2026-09-15T10:00:00.000Z"},NOW);
  const contacted=mapPartnerCommercialAttention({id:"lead-2",interestType:"AD_CAMPAIGN",status:"CONTACTED",resourceName:null,createdAt:"2026-09-14T10:00:00.000Z",updatedAt:"2026-09-15T11:00:00.000Z"},NOW);
  const notNow=mapPartnerCommercialAttention({id:"lead-3",interestType:"OTHER",status:"NOT_NOW",resourceName:null,createdAt:"2026-09-14T10:00:00.000Z",updatedAt:"2026-09-15T11:00:00.000Z"},NOW);
  assert.equal(fresh.key,"partner-commercial:lead-1");
  assert.equal(fresh.priority,"LOW");
  assert.equal(fresh.attentionState,"NEW");
  assert.equal(fresh.targetHref,"/admin/partners/commercial/lead-1");
  assert.match(fresh.title,/Premium profil/);
  assert.equal(contacted.attentionState,"RESOLVED");
  assert.equal(notNow.attentionState,"DISMISSED");
});

test("Partner commercial agreement Attention isolates manual activation work", () => {
  const ready=mapPartnerCommercialAgreementAttention({id:"agreement-1",agreementType:"PROMOTED_PROFILE",status:"AGREED",paymentStatus:"PAID",endAt:"2026-10-20T12:00:00.000Z",resourceName:"Veterina",createdAt:"2026-09-14T10:00:00.000Z",updatedAt:"2026-09-15T10:00:00.000Z"},NOW);
  const waiting=mapPartnerCommercialAgreementAttention({id:"agreement-2",agreementType:"PREMIUM_PROFILE",status:"AGREED",paymentStatus:"AWAITING_PAYMENT",endAt:"2026-10-20T12:00:00.000Z",resourceName:"Hotel",createdAt:"2026-09-14T10:00:00.000Z",updatedAt:"2026-09-15T10:00:00.000Z"},NOW);
  assert.equal(ready.key,"partner-agreement:agreement-1");
  assert.equal(ready.targetHref,"/admin/partners/commercial/agreements/agreement-1");
  assert.equal(ready.priority,"HIGH");
  assert.equal(ready.attentionState,"NEW");
  assert.equal(waiting.attentionState,"RESOLVED");
});


test("geo Attention uses one source with privacy-aware severity and direct deep links", () => {
  const sensitive = mapGeoLocationAttention({
    id: 91,
    targetType: "DIRECTORY_PROFILE",
    targetId: 44,
    organizationId: null,
    label: "Citlivá stanica",
    category: "chovatelske-stanice",
    locationRole: null,
    publicVisibility: null,
    status: "NEEDS_REVIEW",
    errorCode: "PRIVACY_CLASSIFICATION_MISSING",
    manualOverride: 0,
    createdAt: "2026-09-15T09:00:00.000Z",
    updatedAt: "2026-09-15T10:00:00.000Z",
  }, NOW);
  const providerFailure = mapGeoLocationAttention({
    id: 92,
    targetType: "MANAGED_EVENT",
    targetId: 55,
    organizationId: null,
    label: "Podujatie",
    category: null,
    locationRole: null,
    publicVisibility: "EXACT_PUBLIC",
    status: "FAILED",
    errorCode: "PROVIDER_ERROR",
    manualOverride: 0,
    createdAt: "2026-09-15T09:00:00.000Z",
    updatedAt: "2026-09-15T10:00:00.000Z",
  }, NOW);
  assert.equal(sensitive.sourceType, "GEO_LOCATION_ISSUE");
  assert.equal(sensitive.priority, "HIGH");
  assert.equal(sensitive.targetHref, "/admin/adresar/44#geo");
  assert.equal(providerFailure.priority, "LOW");
  assert.equal(providerFailure.targetHref, "/admin/podujatia/55#geo");

  const unknown = mapGeoLocationAttention({ ...providerFailure, id: 93, targetType: "UNKNOWN", targetId: 0 }, NOW);
  assert.equal(unknown.targetHref, "/admin/mapy");
});

test("active items sort before history and active priority ordering remains deterministic", () => {
  const sorted = sortAdminAttentionItems([
    manualItem({ key: "resolved", attentionState: "RESOLVED", relevantAt: "2026-09-15T11:00:00.000Z" }),
    manualItem({ key: "low", priority: "LOW" }),
    manualItem({ key: "medium", priority: "MEDIUM" }),
    manualItem({ key: "high", priority: "HIGH" }),
  ]);
  assert.deepEqual(sorted.map((item) => item.key), ["high", "medium", "low", "resolved"]);
});

test("same active priority orders older relevant timestamps first", () => {
  const sorted = sortAdminAttentionItems([
    manualItem({ key: "newer", relevantAt: "2026-09-10T12:00:00.000Z" }),
    manualItem({ key: "older", relevantAt: "2026-09-01T12:00:00.000Z" }),
  ]);
  assert.deepEqual(sorted.map((item) => item.key), ["older", "newer"]);
});

test("history orders newest terminal update first", () => {
  const sorted = sortAdminAttentionItems([
    manualItem({ key: "older", attentionState: "RESOLVED", relevantAt: "2026-09-12T12:00:00.000Z" }),
    manualItem({ key: "newer", attentionState: "DISMISSED", relevantAt: "2026-09-15T10:00:00.000Z" }),
  ]);
  assert.deepEqual(sorted.map((item) => item.key), ["newer", "older"]);
});

test("source, priority and active/history filters compose", () => {
  const items = [
    manualItem({ key: "n1", sourceType: "NEWS_TIP", priority: "MEDIUM" }),
    manualItem({ key: "i1", sourceType: "DIRECTORY_INQUIRY", priority: "HIGH", attentionState: "IN_PROGRESS" }),
    manualItem({ key: "i2", sourceType: "DIRECTORY_INQUIRY", priority: "MEDIUM", attentionState: "RESOLVED" }),
  ];
  assert.deepEqual(filterAdminAttentionItems(items, { sourceType: "DIRECTORY_INQUIRY", priority: "all", view: "active" }).map((item) => item.key), ["i1"]);
  assert.deepEqual(filterAdminAttentionItems(items, { sourceType: "all", priority: "all", view: "history" }).map((item) => item.key), ["i2"]);
  assert.deepEqual(filterAdminAttentionItems(items, { sourceType: "DIRECTORY_INQUIRY", priority: "MEDIUM", view: "all" }).map((item) => item.key), ["i2"]);
});

test("zero, one and multiple-source summaries use the same deterministic active count as the active queue", () => {
  const empty = summarizeAdminAttention([]);
  assert.equal(empty.active, 0);
  assert.equal(empty.history, 0);

  const one = [manualItem()];
  assert.equal(summarizeAdminAttention(one).active, 1);
  assert.equal(filterAdminAttentionItems(one, { view: "active" }).length, 1);

  const mixed = [
    manualItem({ key: "tip", sourceType: "NEWS_TIP", attentionState: "NEW" }),
    manualItem({ key: "inquiry", sourceType: "DIRECTORY_INQUIRY", attentionState: "IN_PROGRESS" }),
    manualItem({ key: "feedback", sourceType: "ARTICLE_FEEDBACK", attentionState: "RESOLVED" }),
  ];
  const summary = summarizeAdminAttention(mixed);
  const active = filterAdminAttentionItems(mixed, { view: "active" });
  assert.equal(summary.active, 2);
  assert.equal(summary.active, active.length);
  assert.equal(summary.history, 1);
  assert.equal(summary.byState.NEW, 1);
  assert.equal(summary.byState.IN_PROGRESS, 1);
  assert.equal(summary.byState.RESOLVED, 1);
});

test("Partner claim and verification Attention lifecycles use stable keys, deep links and conflict priority", () => {
  const claim=mapPartnerClaimAttention({id:"claim-1",status:"PENDING",resourceName:"Veterina ABC",createdAt:"2026-09-15T09:00:00.000Z",updatedAt:"2026-09-15T09:00:00.000Z",conflict:1},NOW);
  assert.equal(claim.key,"partner-claim:claim-1"); assert.equal(claim.targetHref,"/admin/partners/claims/claim-1"); assert.equal(claim.priority,"HIGH"); assert.equal(claim.attentionState,"NEW");
  const cancelled=mapPartnerClaimAttention({...claim,id:"claim-2",status:"CANCELLED",resourceName:"Veterina ABC",conflict:0},NOW);
  assert.equal(cancelled.attentionState,"DISMISSED");
  const verification=mapPartnerVerificationAttention({id:"verify-1",status:"PENDING_VERIFICATION",resourceName:"Klub ABC",createdAt:"2026-09-15T08:00:00.000Z",updatedAt:"2026-09-15T08:00:00.000Z",submittedAt:"2026-09-15T08:00:00.000Z",conflict:0},NOW);
  assert.equal(verification.key,"partner-verification:verify-1"); assert.equal(verification.targetHref,"/admin/partners/verifications/verify-1"); assert.equal(verification.priority,"MEDIUM"); assert.equal(verification.attentionState,"NEW");
  assert.equal(mapPartnerVerificationAttention({...verification,status:"VERIFIED"},NOW).attentionState,"RESOLVED");
  assert.equal(mapPartnerVerificationAttention({...verification,status:"REJECTED"},NOW).attentionState,"DISMISSED");
});

test("Attention read model excludes retired automation and uses only current actionable sources", () => {
  assert.equal(ADMIN_ATTENTION_QUERY_COUNT, 15);
  assert.equal(adminAttentionQueueSourceTypes.length, 15);
  assert.equal(adminAttentionQueueSourceTypes.includes("AUTOMATION_ACTION"), false);
  assert.equal(adminAttentionQueueSourceTypes.includes("AUTOMATION_FINDING"), false);
  assert.equal(adminAttentionQueueSourceTypes.includes("GEO_LOCATION_ISSUE"), false);
  assert.equal(adminAttentionQueueSourceTypes.includes("NEWS_TIP"), true);
  assert.equal(adminAttentionQueueSourceTypes.includes("ADOPTION_STALE"), true);
  assert.equal(adminAttentionQueueSourceTypes.includes("HELP_SOURCE_REVIEW"), true);
  assert.equal(adminAttentionQueueSourceTypes.includes("PARTNER_CLAIM_REVIEW"), true);
  const store = readFileSync(new URL("../lib/admin-attention-queue-store.ts", import.meta.url), "utf8");
  assert.match(store, /ADMIN_ATTENTION_MAX_PAGE_SIZE = 50/);
  assert.match(store, /LIMIT \\?/);
  assert.match(store, /ATTENTION_ORDER_SQL/);
  assert.match(store, /ADMIN_ATTENTION_PROBE_GROUP_SIZE = 5/);
  assert.match(store, /ADMIN_ATTENTION_REQUEST_QUERY_MAX =\s*ADMIN_ATTENTION_PROBE_QUERY_COUNT \+ ADMIN_ATTENTION_SOURCE_QUERY_COUNT \* 2/);
  assert.match(store, /probeSourcesGrouped/);
  assert.match(store, /sourcePageQuery/);
  assert.match(store, /compareAttentionRows/);
  assert.doesNotMatch(store, /availableUnion/);
  assert.match(store, /cursorClause/);
  assert.match(store, /PARTIAL/);
  assert.match(store, /UNAVAILABLE/);
  assert.doesNotMatch(store, /safeSourceResults/);
  assert.doesNotMatch(store, /catch\s*\([^)]*\)\s*=>\s*\[\]/);
  assert.doesNotMatch(store, /\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|REPLACE\s+INTO)\b/i);
  assert.doesNotMatch(store, /sender_email|requester_email|proposed_patch_json|source_data_json|organization_name/i);
});

test("target hrefs point to existing admin route patterns", () => {
  const routes = [
    "../app/admin/tipy/page.tsx",
    "../app/admin/dopyty/page.tsx",
    "../app/admin/hodnotenia/page.tsx",
    "../app/admin/adopcie/[id]/page.tsx",
    "../app/admin/stratene-najdene/page.tsx",
    "../app/admin/partners/claims/[id]/page.tsx",
    "../app/admin/partners/verifications/[id]/page.tsx",
    "../app/admin/partners/commercial/[id]/page.tsx",
    "../app/admin/partners/events/[id]/page.tsx",
    "../app/admin/mapy/page.tsx",
    "../app/admin/recenzie-profilov/[id]/page.tsx",
  ];
  for (const route of routes) assert.equal(existsSync(new URL(route, import.meta.url)), true, route);
});

test("operations page uses server pagination while shared bell uses the exact typed summary", () => {
  const page = readFileSync(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../components/admin-attention-queue.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../components/admin-shell.tsx", import.meta.url), "utf8");
  assert.match(page, /requireAdminPageUser\("\/admin\/operations"\)/);
  assert.match(page, /loadAdminAttentionPage/);
  assert.match(page, /cursor:/);
  assert.match(page, /attentionSummaryPromise=\{attentionSummaryPromise\}/);
  assert.match(page, /attentionSummaryPromise = loadRequestAdminAttentionSummary\(\)/);
  assert.match(component, /page\.availability === "PARTIAL" \? `\$\{view\.count\}\+` : view\.count/);
  assert.match(component, /page\.availability === "UNAVAILABLE" \? "—"/);
  assert.match(shell, /loadRequestAdminAttentionSummary/);
  const requestCache = readFileSync(new URL("../lib/admin-attention-request.ts", import.meta.url), "utf8");
  assert.match(requestCache, /cache\(/);
  assert.match(requestCache, /loadExactAdminAttentionSummary\(\)/);
  assert.match(shell, /niektoré zdroje nie sú dostupné/);
  assert.match(shell, /href="\/admin\/operations"/);
  assert.doesNotMatch(shell, /getNewDirectoryInquiryCount/);
  assert.match(component, /<form[^>]+method="get"/);
  assert.match(component, /nextCursor/);
  assert.match(component, /Zvolený zdroj je momentálne nedostupný/);
  assert.match(component, /Zvolený zdroj nemá otvorené položky/);
});

test("article feedback lifecycle extends the existing table instead of creating a second inbox", () => {
  const migration = readFileSync(new URL("../drizzle/0048_article_feedback_attention_status.sql", import.meta.url), "utf8");
  assert.match(migration, /ALTER TABLE `article_feedback` ADD COLUMN `status`/);
  assert.match(migration, /ALTER TABLE `article_feedback` ADD COLUMN `attention_updated_at`/);
  assert.doesNotMatch(migration, /CREATE TABLE/i);
});

test("operations presentation does not add a competing mutation endpoint", () => {
  const page = readFileSync(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../components/admin-attention-queue.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page + component, /fetch\(|method=["'](?:post|put|patch|delete)["']/i);
  assert.equal(existsSync(new URL("../app/api/admin/operations", import.meta.url)), false);
});


test("legacy automation actions are not exposed in the user-facing queue", () => {
  assert.equal(adminAttentionQueueSourceTypes.includes("AUTOMATION_ACTION"), false);
  assert.equal(adminAttentionQueueSourceTypes.includes("AUTOMATION_FINDING"), false);
  const page = readFileSync(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../components/admin-attention-queue.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /attention\.summary\.bySource\.AUTOMATION_ACTION/);
  assert.equal((page.match(/<h2>Automatizácie<\/h2>/g) ?? []).length, 0);
  assert.doesNotMatch(page, /Automatizačné zdroje|Automatizácie na kontrolu|POSSIBLE matches|Identity review/);
  assert.doesNotMatch(page, /listAutomationSourceCandidates|listAutomationSourcesAdmin|listAutomationPossibleMatchReviews/);
  assert.match(component, /item\.sourceType !== "AUTOMATION_ACTION"/);
  assert.match(component, /item\.actionLabel \?\? "Otvoriť"/);
});

test("automation action presentation is aggregated, human-readable and category-aware", () => {
  const drafts = mapAutomationActionAttention({
    actionType: "NEW_DRAFTS",
    sourceId: "new-drafts:veterinari",
    categorySlug: "veterinari",
    count: 3,
    relevantAt: "2026-09-15T10:00:00.000Z",
    targetHref: "/admin/adresar/1",
    sourceLabel: null,
  }, NOW);
  assert.equal(drafts.title, "3 nové veterinárne koncepty");
  assert.equal(drafts.priority, "LOW");
  assert.equal(drafts.contextLabel, "Veterinári");
  assert.equal(drafts.targetHref, "/admin/adresar?category=veterinari&status=DRAFT");
  assert.equal(drafts.actionLabel, "Skontrolovať 3 nové veterinárne koncepty");

  const addressReview = mapAutomationActionAttention({
    actionType: "ADDRESS_REVIEW",
    sourceId: "address-review:veterinari",
    categorySlug: "veterinari",
    count: 2,
    relevantAt: "2026-09-15T09:30:00.000Z",
    targetHref: "/admin/automatizacie/adresy?category=veterinari",
    sourceLabel: null,
  }, NOW);
  assert.equal(addressReview.title, "2 adresy vyžadujú kontrolu");
  assert.equal(addressReview.priority, "MEDIUM");
  assert.equal(addressReview.targetHref, "/admin/automatizacie/adresy?category=veterinari");

  const urgentUpdate = mapAutomationActionAttention({
    actionType: "UPDATE_SUGGESTIONS",
    sourceId: "updates:podujatia",
    categorySlug: "podujatia",
    count: 1,
    relevantAt: "2026-09-15T09:45:00.000Z",
    targetHref: "/admin/automatizacie/podujatia#doplnenia-zmeny",
    sourceLabel: null,
    priority: "HIGH",
  }, NOW);
  assert.equal(urgentUpdate.priority, "HIGH");

});

test("automation Attention SQL stays within the production D1 compound-select budget", () => {
  const store = readFileSync(new URL("../lib/admin-attention-queue-store.ts", import.meta.url), "utf8");
  const start = store.indexOf("const AUTOMATION_ACTION_SELECT = \`");
  const end = store.indexOf("\`;\n\nconst ATTENTION_SOURCE_SELECTS", start);
  assert.ok(start >= 0 && end > start, "AUTOMATION_ACTION_SELECT must be present");
  const sql = store.slice(start + "const AUTOMATION_ACTION_SELECT = \`".length, end);
  assert.doesNotMatch(sql, /^\s*WITH\b/, "nested WITH inside source_rows is not production-D1 safe");
  assert.equal((sql.match(/\n  UNION ALL\n/g) ?? []).length, 3, "AUTOMATION_ACTION_SELECT must stay at four actionable top-level terms");
  assert.match(sql, /AS review_groups/);
  assert.match(sql, /FROM automation_source_candidates/);
  assert.match(sql, /FROM automation_update_suggestions/);
  assert.match(sql, /FROM automation_address_review_cases/);
  assert.match(sql, /FROM automation_cluster_match_candidates/);
  assert.doesNotMatch(sql, /FROM automation_sources|SOURCE_ISSUE|source-issue:/);
});

test("automation attention derives active state from bounded domain queries and rollout-safe draft events", () => {
  const store = readFileSync(new URL("../lib/admin-attention-queue-store.ts", import.meta.url), "utf8");
  const notifications = readFileSync(new URL("../lib/admin-notifications.ts", import.meta.url), "utf8");
  const runner = readFileSync(new URL("../lib/data-automation-runner.ts", import.meta.url), "utf8");
  const push = readFileSync(new URL("../lib/admin-push.ts", import.meta.url), "utf8");
  assert.match(store, /automation_draft_created/);
  assert.match(store, /admin_notification_runtime/);
  assert.match(store, /LOWER\([a-z]\.status\)='draft'/);
  assert.match(store, /review_status='NEW'/);
  assert.match(store, /automation_address_review_cases/);
  assert.match(store, /review_status IN \('NEW','IN_REVIEW','SUPPRESSED'\)/);
  assert.match(store, /finding_type='POSSIBLE_CANCELLED'/);
  assert.match(store, /LOWER\(event\.status\)='published'/);
  assert.match(store, /status='OPEN'/);
  assert.doesNotMatch(store, /failing_sources|source-issue:|SOURCE_ISSUE/);
  assert.doesNotMatch(store, /ROW_NUMBER\(\) OVER \(PARTITION BY r\.source_id/);
  assert.match(notifications, /sourceType: "AUTOMATION_ACTION"/);
  assert.doesNotMatch(notifications, /eventType: "automation_source_issue"|enqueuePersistentAutomationSourceIssueAdminNotification/);
  assert.doesNotMatch(runner, /enqueueAutomationFindingAdminNotification|enqueueEditorialNotification|maybeQueueHighPriorityNotification/);
  assert.doesNotMatch(runner, /enqueuePersistentAutomationSourceIssueAdminNotification/);
  assert.match(push, /e\.source_type <> 'AUTOMATION_ACTION' OR e\.event_type = 'automation_draft_created'/);
  assert.match(push, /row\.event_type === "automation_source_issue"/);
});


test("attention source count chips filter the queue directly", () => {
  const page = readFileSync(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../components/admin-attention-queue.tsx", import.meta.url), "utf8");
  assert.match(component, /href=\{queueHref\(\{ \.\.\.filters, sourceType \}\)\}/);
  assert.match(component, /const showActiveSourceCounts = currentView === "pending" && \(!filters\.priority \|\| filters\.priority === "all"\)/);
  assert.match(component, /const visibleSources = showActiveSourceCounts \? adminAttentionQueueSourceTypes\.filter/);
  assert.match(component, /count === null \|\| \(count \?\? 0\) > 0/);
  assert.match(component, /visibleSources\.map\(\(sourceType\) =>/);
  assert.match(component, /adminAttentionQueueSourceTypes\.map\(\(sourceType\) =>/);
  assert.doesNotMatch(page, /Automatické udalosti — história behov/);
  assert.match(component, /aria-current=\{selected \? "page" : undefined\}/);
  assert.doesNotMatch(page, /href="\/admin\/operations\?source=AUTOMATION_ACTION#centrum-pozornosti"/);
  assert.match(component, /\{ value: "pending", label: "Na vybavenie", count: page\.summary\.active \}/);
  assert.match(component, /href=\{queueHref\(\{ \.\.\.filters, view: view\.value \}\)\}/);
});


test("approved lost/found public submissions retain a direct admin link in history", () => {
  const submitted = {
    id: "uuid-public-submission",
    resourceType: "LOST_FOUND_CASE",
    operation: "CREATE",
    subjectId: "1872",
    status: "APPROVED",
    riskFlagsJson: "[]",
    createdAt: "2026-09-14T09:00:00.000Z",
    updatedAt: "2026-09-15T11:00:00.000Z",
  };
  const approved = mapModerationAttention(submitted, NOW);
  assert.equal(approved?.attentionState, "RESOLVED");
  assert.equal(approved?.targetHref, "/admin/stratene-najdene/1872");
  assert.match(approved?.title ?? "", /1872/);
  assert.equal(approved?.metadata?.find(entry => entry.label === "ID hlásenia")?.value, "1872");
  assert.equal(mapModerationAttention({ ...submitted, resourceType: "ADOPTION_DOG" }, NOW)?.targetHref, "/admin/adopcie/1872");
  for (const malformed of ["12abc", "0", "-1", "../123", "9007199254740992", ""]) {
    assert.equal(mapModerationAttention({ ...submitted, subjectId: malformed }, NOW)?.targetHref, "/admin/stratene-najdene");
  }
  assert.equal(mapModerationAttention({ ...submitted, subjectId: null }, NOW)?.targetHref, "/admin/stratene-najdene");
});

test("article authorization decisions are distinct Admin notices with a safe direct link", () => {
  const row = { id: 18, articleId: 42, articleTitle: "Rozhovor", status: "changes_requested",
    respondedAt: "2026-09-14T12:00:00.000Z", feedback: "súkromný text", token_hash: "súkromný token" };
  const feedback = mapArticleAuthorizationAttention(row, NOW);
  const approved = mapArticleAuthorizationAttention({ ...row, id: 19, status: "approved" }, NOW);
  assert.equal(adminAttentionQueueSourceTypes.includes("ARTICLE_AUTHORIZATION"), true);
  assert.equal(feedback.sourceType, "ARTICLE_AUTHORIZATION");
  assert.notEqual(feedback.key, approved.key);
  assert.match(feedback.title, /^Pripomienky k autorizácii:/);
  assert.match(approved.title, /^Článok schválený:/);
  assert.equal(feedback.targetHref, "/admin/clanky/42#autorizacia-clanku");
  assert.equal(feedback.relevantAt, row.respondedAt);
  assert.doesNotMatch(JSON.stringify(feedback), /súkromný|token_hash|feedback/);
});

test("stored authorization feedback and approvals feed the inbox; pending and revoked links do not", async () => {
  // This suite also runs in bare Node; supply no Worker bindings and inject SQLite below.
  const workerBindingsStub = "data:text/javascript,export const env = {}";
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "cloudflare:workers") return { url: workerBindingsStub, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  const { loadLatestUnreadArticleAuthorization } = await import("../lib/admin-attention-queue-store.ts")
    .finally(() => hooks.deregister());
  const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const source = read("lib/admin-attention-queue-store.ts").match(/ARTICLE_AUTHORIZATION:\s*`([^\x60]+)`,/)?.[1];
  assert.ok(source);
  const sql = new DatabaseSync(":memory:");
  try {
    sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE managed_articles(id INTEGER PRIMARY KEY, title TEXT NOT NULL, updated_at TEXT, status TEXT)");
    sql.exec(read("drizzle/0191_article_authorizations.sql"));
    sql.exec(read("drizzle/0146_help_source_daily_checks.sql"));
    sql.exec("INSERT INTO managed_articles VALUES(42,'Rozhovor','novšia revízia','published')");
    const insert = sql.prepare("INSERT INTO article_authorizations (article_id,token_hash,article_version,created_at,expires_at,status,responded_at,feedback) VALUES (42,?,'stará revízia','2026-09-10','2026-09-24',?,?,?)");
    insert.run("a".repeat(64),"changes_requested","2026-09-12T12:00:00.000Z","súkromná odpoveď");
    insert.run("b".repeat(64),"approved","2026-09-13T12:00:00.000Z","");
    insert.run("c".repeat(64),"pending",null,"");
    insert.run("d".repeat(64),"revoked",null,"");
    const rows = sql.prepare(source).all().sort((a, b) => a.sourceId.localeCompare(b.sourceId));
    assert.deepEqual(rows.map(row => row.sourceId), ["1", "2"]);
    const payloads = rows.map(row => JSON.parse(row.payload));
    assert.deepEqual(payloads.map(row => row.status), ["changes_requested", "approved"]);
    assert.ok(rows.every(row => row.sourceType === "ARTICLE_AUTHORIZATION" && row.activeRank === 0));
    assert.equal(rows[0].relevantAt, payloads[0].respondedAt);
    assert.deepEqual(Object.keys(payloads[0]).sort(), ["articleId","articleTitle","id","respondedAt","status"]);
    assert.doesNotMatch(JSON.stringify(rows), /súkromná odpoveď|a{64}/);
    const database = {
      prepare(query) { return { bind(...args) { return { first: async () => sql.prepare(query).get(...args) }; } }; },
    };
    assert.equal((await loadLatestUnreadArticleAuthorization(database, NOW)).sourceId, "2");
    const ack = sql.prepare("INSERT INTO admin_attention_ack VALUES('ARTICLE_AUTHORIZATION',?,?,?,?,?)");
    ack.run("2",payloads[1].respondedAt,"2026-09-14T00:00:00.000Z",null,"2026-09-14T00:00:00.000Z");
    assert.equal((await loadLatestUnreadArticleAuthorization(database, NOW)).sourceId, "1");
    ack.run("1",payloads[0].respondedAt,null,"2029-01-01T00:00:00.000Z","2026-09-14T00:00:00.000Z");
    assert.equal(await loadLatestUnreadArticleAuthorization(database, NOW), null);
  } finally { sql.close(); }
});
