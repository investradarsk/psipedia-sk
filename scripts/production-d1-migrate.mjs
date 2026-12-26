import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyPreparedMigrations } from "./production-d1-0123-0124-preflight.mjs";
import { readFileSync } from "node:fs";
import { PINNED_SHA256_0134, expected0134Objects, normalize0134Ddl, TABLES_0134, INDEXES_0134, TRIGGERS_0134, AUTO_INDEX_0134 } from "./production-d1-0134-readonly.mjs";
import { PINNED_SHA256_0135, RETRY_0135_COLUMNS, OBJECTS_0135, assertFacebookRetry0135Schema as assert0135SchemaExact } from "./production-d1-0135-schema.mjs";
import { PINNED_SHA256_0136, OBJECTS_0136, assertGeminiStop0136Schema as assert0136SchemaExact } from "./production-d1-0136-schema.mjs";
import { PINNED_SHA256_0137, OBJECTS_0137, COLUMNS_0137, assertMediaReview0137Schema as assert0137SchemaExact } from "./production-d1-0137-schema.mjs";
import { PINNED_SHA256_0138, OBJECTS_0138, assertArticleOutbox0138Prerequisites, assertArticleOutbox0138Schema as assert0138SchemaExact } from "./production-d1-0138-schema.mjs";
import { PINNED_SHA256_0139, OBJECTS_0139, assertServicesV3Auto0139Prerequisites, assertServicesV3Auto0139Schema as assert0139SchemaExact } from "./production-d1-0139-schema.mjs";

import {
  PINNED_SHA256_0151, OBJECTS_0151, assertContentHistory0151Prerequisites,
  assertContentHistory0151Schema, assertContentHistory0151NotApplied,
} from "./production-d1-0151-schema.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_TARGET_MIGRATION = "0062_profile_reviews_foundation.sql";

// 0134 was applied and verified in protected production run 39474059819.
// 0135 is only eligible for a separate OWNER-DISPATCHED protected production workflow.
// This code and a PR merge must never start the migration or enable retry flags.
// 0136 must be owner-dispatched in the protected workflow, never by a PR merge or Cloudflare Workers Build.
// 0138 is eligible ONLY through an owner-dispatched, protected production
// migration workflow; merging this PR cannot run it or enable Notion writeback.
// 0139 is enabled only as a protected, manual, pinned production migration target.
// Neither merging this PR nor enabling GitHub Actions will APPLY it.
export const PROPOSED_SERVICES_V3_SQL = "0139_services_catalog_notion_auto_attempts.sql";
export const APPROVED_0139_SHA256 = PINNED_SHA256_0139;
export function assertApproved0139Target(databaseName, sha256){
  invariant(databaseName==="psipedia-sk-db","0139 requires canonical psipedia-sk-db");
  invariant(sha256===APPROVED_0139_SHA256,"0139 SQL SHA256 differs from approved rollout bytes");
}
export function assert0139NotAlreadyApplied(targetMigration,targetApplied){
  if(targetMigration===PROPOSED_SERVICES_V3_SQL)
    invariant(!targetApplied,"0139 already applied; refusing repeated production APPLY");
}
// Migration 0142 remains owner-dispatched through the existing protected production workflow.
// 0146 remains owner-dispatched only: PR merge does not run the protected migration.
// 0147 Notion field authority also requires a separate owner-dispatched protected D1 migration.
// 0151 and 0152 are owner-dispatched ONLY through the protected workflow.
// 0152 requires an applied 0151 with a validated physical schema.
// 0153 is eligible ONLY for a protected owner-dispatched D1 migration.
// 0154 and 0157 are additive manual Facebook checklists; each requires the same owner-dispatched protected process.
export const PREPARED_PRODUCTION_TARGETS = Object.freeze([]);
// The entries below are not selectable through the generic production migration runner.
// 0169 was installed via isolated owner dispatch; 0170 requires its own guarded cutover.
export const UNACTIVATED_PRODUCTION_TARGETS = Object.freeze([
  "0158_admin_directory_list_indexes.sql",
  "0159_breed_notion_workcopy_links.sql",
  "0160_event_contacts_admission.sql",
  "0161_event_image_alt_private_notes.sql",
  "0162_lost_found_short_description.sql",
  "0163_breed_notion_controlled_values.sql",
  "0164_admin_record_lifecycle.sql",
  "0165_lost_found_public_contacts.sql",
  "0166_facebook_weekly_template.sql",
  "0167_content_analytics_profile_views.sql",
  "0168_sitewide_first_party_analytics.sql",
  "0169_directory_breeder_club_relations.sql",
  "0170_directory_canonical_sql_slots.sql",
  "0171_partner_single_manager.sql",
  "0172_partner_help_claim_ownership.sql",
  "0173_directory_structured_sql_foundation.sql",
  "0174_breeds_sql_json_foundation.sql",
  "0175_partner_private_chat.sql",
  "0176_notion_help_admin_writeback_outbox.sql",
  "0177_profile_review_verification_settings.sql",
  // V2 schema was applied manually; these names do not authorize generic execution.
  "0178_notion_unified_field_state.sql",
  "0179_notion_unified_admin_edits.sql",
  "0180_notion_unified_help_receipts.sql",
  "0181_notion_unified_scope_invalidation.sql",
  "0182_notion_v3_breed_workonly_links.sql",
  "0183_notion_v3_eshop_lifecycle.sql",
  "0184_notion_v3_webhook_deletion.sql",
  "0185_notion_v3_discovery_cursor.sql",
  "0186_admin_media_library.sql",
  "0187_facebook_image_galleries.sql",
  "0188_notion_profile_v4_service_columns.sql",
  "0189_notion_profile_v4_identity_links.sql",
  "0190_admin_media_gallery_parents.sql",
  "0191_article_authorizations.sql",
  "0192_site_analytics_entry_channels.sql",
  "0193_site_analytics_actions.sql",
  "0194_facebook_article_publication_dependency.sql",
  "0195_private_shop_test_records.sql",
  "0196_dog_voice_feedback.sql",
  "0197_shop_orders.sql",
]);
export const APPROVED_0151_SHA256 = PINNED_SHA256_0151;
export function assertApproved0151Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0151 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0151_SHA256, "0151 SQL SHA256 differs from approved migration bytes");
}
export const APPROVED_0152_SHA256 = "398cd051ff7fed3216115e0d6e4292803cb3d935c3b0b8cfe19afc83ec3e3af5";
export function assertApproved0152Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0152 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0152_SHA256, "0152 SQL SHA256 differs from approved rollout bytes");
}
export const APPROVED_0153_SHA256 = "bfabb9daa6a0569b3e3188e4ed4e7658945c8c92a909339949dc6642d3d372ce";
export function assertApproved0153Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0153 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0153_SHA256, "0153 SQL SHA256 differs from approved rollout bytes");
}
export const APPROVED_0154_SHA256 = "6fb869427058d6e74cbc47e0f0f718c8de21306eacf9eebab8a737cc291d2864";
export function assertApproved0154Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0154 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0154_SHA256, "0154 SQL SHA256 differs from approved rollout bytes");
}
// 0152 is additive and never authorizes the separate 0151 audit migration.
export const APPROVED_0138_SHA256 = PINNED_SHA256_0138;
export function assertApproved0138Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0138 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0138_SHA256, "0138 SQL SHA256 differs from approved rollout bytes");
}
export function assert0138NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0138_article_editorial_outbox.sql")
    invariant(!targetApplied, "0138 already applied; refusing repeated production APPLY");
}
export const APPROVED_0137_SHA256 = PINNED_SHA256_0137;
export function assertApproved0137Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0137 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0137_SHA256, "0137 SQL SHA256 differs from approved rollout bytes");
}
export function assert0137NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0137_media_source_review_decisions.sql")
    invariant(!targetApplied, "0137 already applied; refusing repeated production APPLY");
}
export const APPROVED_0136_SHA256 = PINNED_SHA256_0136;
export function assertApproved0136Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0136 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0136_SHA256, "0136 SQL SHA256 differs from approved rollout bytes");
}
export function assert0136NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0136_gemini_global_stop.sql")
    invariant(!targetApplied, "0136 already applied; refusing repeated production APPLY");
}
export const APPROVED_0135_SHA256 = PINNED_SHA256_0135;
export function assertApproved0135Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0135 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0135_SHA256, "0135 SQL SHA256 differs from approved rollout bytes");
}
export function assert0135NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0135_facebook_image_safe_retry.sql")
    invariant(!targetApplied, "0135 already applied; refusing repeated production APPLY");
}
export const APPROVED_0134_SHA256 = PINNED_SHA256_0134;
export function assertApproved0134Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0134 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0134_SHA256, "0134 SQL SHA256 differs from approved rollout bytes");
}
export function assert0134NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0134_services_admin_change_audit.sql")
    invariant(!targetApplied, "0134 already applied; refusing repeated production APPLY");
}
export const APPROVED_0133_SHA256 = "656fcd963394076bfd5a7829e71b52a3bb83427e38a16f275e63af21b0f6eaef";
export function assertApproved0133Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0133 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0133_SHA256, "0133 SQL SHA256 differs from approved rollout bytes");
}
export function assert0133NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0133_services_canonical_admin_foundation.sql")
    invariant(!targetApplied, "0133 already applied; refusing repeated production APPLY");
}
export const APPROVED_0132_SHA256 = "62bd60ae8214e348b70bf3281bc22fa6a4195de9d0368de9de7bb1a93225ad20";
export function assertApproved0132Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0132 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0132_SHA256, "0132 SQL SHA256 differs from approved rollout bytes");
}
export function assert0132NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0132_facebook_image_direct_consent.sql")
    invariant(!targetApplied, "0132 already applied; refusing repeated production APPLY");
}
export const APPROVED_0131_SHA256 = "d07c3a675ea3466954e7c34e3fa9ced41f301be5bdedf37682009ef41147a54a";
export function assertApproved0131Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0131 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0131_SHA256, "0131 SQL SHA256 differs from approved rollout bytes");
}
export function assert0131NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0131_facebook_image_trash.sql")
    invariant(!targetApplied, "0131 already applied; refusing repeated production APPLY");
}
export const APPROVED_0130_SHA256 = "b198096d6c83fb63c4f1b9058735bfc4f3dc7b3a777cb3a60a65177e026e21bb";
export function assertApproved0130Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0130 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0130_SHA256, "0130 SQL SHA256 differs from approved rollout bytes");
}
export function assert0130NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0130_facebook_image_publisher.sql")
    invariant(!targetApplied, "0130 already applied; refusing repeated production APPLY");
}
export const APPROVED_0129_SHA256 = "ef44cca9fc23decee10714c2d7ba54fb54be49428856e82c5fd782cd19e37b1d";
export function assertApproved0129Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0129 requires canonical psipedia-sk-db");
  invariant(sha256 === APPROVED_0129_SHA256, "0129 SQL SHA256 differs from approved rollout bytes");
}
export function assert0129NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0129_gemini_external_manual_queue.sql")
    invariant(!targetApplied, "0129 already applied; refusing repeated production APPLY");
}
export const APPROVED_0128_SHA256 = "9f8b23e2420f354089f38490d9105707346527e5ab8fc544f55234d8283a098a";
export function assertApproved0128Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0128 requires the canonical psipedia-sk-db database");
  invariant(sha256 === APPROVED_0128_SHA256, "0128 SQL SHA256 differs from the approved rollout bytes");
}
export function assert0128NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0128_facebook_image_posts.sql")
    invariant(!targetApplied, "0128 already applied; refusing repeated production APPLY");
}
// 0127 remains pinned to the SQL approved by the 2026-10-15 read-only audit.
export const APPROVED_0127_SHA256 = "11188f4c5f08e9bfa15c20add40c7df08b07f95ea6f555bbdd46ca73b08bd03e";
export function assertApproved0127Target(databaseName, sha256) {
  invariant(databaseName === "psipedia-sk-db", "0127 requires the canonical psipedia-sk-db database");
  invariant(sha256 === APPROVED_0127_SHA256, "0127 SQL SHA256 differs from the approved production preflight");
}
export function assert0127NotAlreadyApplied(targetMigration, targetApplied) {
  if (targetMigration === "0127_gemini_notion_created_pages.sql")
    invariant(!targetApplied, "0127 already applied; refusing repeated production APPLY");
}

export const REVIEW_TABLES = Object.freeze([
  "review_authors",
  "review_auth_notification_outbox",
  "profile_reviews",
  "profile_review_rating_values",
  "profile_review_provider_replies",
  "profile_review_helpful_votes",
  "profile_review_reports",
]);

export const REVIEW_INDEXES = Object.freeze([
  "directory_profiles_archive_idx",
  "review_authors_email_hash_unique",
  "review_authors_status_updated_idx",
  "review_auth_notification_dedupe_unique",
  "review_auth_notification_status_expiry_idx",
  "review_auth_notification_author_created_idx",
  "profile_reviews_resource_author_unique",
  "profile_reviews_resource_status_created_idx",
  "profile_reviews_resource_status_rating_idx",
  "profile_reviews_author_created_idx",
  "profile_reviews_status_created_idx",
  "profile_review_rating_values_review_dimension_unique",
  "profile_review_rating_values_review_idx",
  "profile_review_rating_values_dimension_idx",
  "profile_review_provider_replies_review_unique",
  "profile_review_provider_replies_account_created_idx",
  "profile_review_helpful_votes_review_author_unique",
  "profile_review_helpful_votes_review_created_idx",
  "profile_review_helpful_votes_author_created_idx",
  "profile_review_reports_review_author_unique",
  "profile_review_reports_review_partner_unique",
  "profile_review_reports_reply_author_unique",
  "profile_review_reports_reply_partner_unique",
  "profile_review_reports_status_created_idx",
  "profile_review_reports_review_status_idx",
]);

export const REVIEW_TRIGGERS = Object.freeze([
  "profile_reviews_reviewable_resource_insert",
  "profile_reviews_resource_immutable",
  "moderation_events_no_update",
  "moderation_events_no_delete",
]);

export const SUPPORTED_PRODUCTION_TARGETS = Object.freeze([
  "0062_profile_reviews_foundation.sql",
  "0063_partner_claims_verification.sql",
  "0064_geo_foundation.sql",
  "0065_partner_profile_changes.sql",
  "0066_partner_new_profile_submissions.sql",
  "0067_partner_events.sql",
  "0068_partner_commercial_activation.sql",
  "0069_partner_auth_onboarding_hardening.sql",
  "0070_partner_multimethod_auth.sql",
  "0071_admin_universal_notifications.sql",
  "0072_partner_media_uploads.sql",
  "0073_automation_multisource_entity_resolution.sql",
  "0074_directory_service_address.sql",
  "0075_automation_zsk_event_source.sql",
  "0076_automation_non_event_entity_resolution_foundation.sql",
  "0077_directory_geo_provider_result_id.sql",
  "0078_automation_possible_match_reviews.sql",
  "0079_automation_agility_event_source.sql",
  "0080_automation_canonical_apply.sql",
  "0081_automation_mushing_event_source.sql",
  "0082_automation_discovery_candidate_evidence.sql",
  "0083_automation_search_budgets.sql",
  "0084_automation_governance_registry.sql",
  "0085_automation_tavily_discovery_root.sql",
  "0086_automation_tavily_event_cadence.sql",
  "0087_automation_tavily_help_roots.sql",
  "0088_automation_tavily_organization_root.sql",
  "0089_automation_tavily_directory_roots.sql",
  "0090_geo_google_place_identity.sql",
  "0091_automation_detach_drafts.sql",
  "0092_automation_product_model.sql",
  "0093_automation_address_review.sql",
  "0094_canonical_draft_delete.sql",
  "0095_automation_calendar_schedule.sql",
  "0096_automation_update_field_reviews.sql",
  "0097_automation_operations_metrics.sql",
  "0098_directory_notion_bidirectional_sync.sql",
  "0099_media_source_quality.sql",
  "0100_eshop_ratings.sql",
  "0101_eshop_profile_presentation.sql",
  "0102_eshop_notion_sync.sql",
  "0103_admin_entity_reviews.sql",
  "0104_article_topics.sql",
  "0105_article_popularity.sql",
  "0106_section_visuals.sql",
  "0107_section_hero_config.sql",
  "0108_notion_events_help_bidirectional_sync.sql",
  "0109_dynamic_entity_identity_indexes.sql",
  "0110_tavily_source_provider_usage.sql",
  "0111_tavily_provider_diagnostics.sql",
  "0112_tavily_transport_phase.sql",
  "0113_gemini_automation_foundation.sql",
  "0114_gemini_dedupe.sql",
  "0115_gemini_notion_bridge.sql",
  "0116_admin_automation_push.sql",
  "0117_gemini_events_rejections.sql",
  "0118_event_image_display.sql",
  "0119_gemini_manual_background_jobs.sql",
  "0120_article_image_presentation.sql",
  "0121_article_image_display_config.sql",
  "0122_entity_image_display_config.sql",
  "0123_event_organization_structured_address.sql",
  "0124_gemini_notion_review_locks.sql",
  "0125_gemini_category_prompts.sql",
  "0126_gemini_scheduler_admin_v2.sql",
  "0127_gemini_notion_created_pages.sql",
  "0128_facebook_image_posts.sql",
  "0129_gemini_external_manual_queue.sql",
  "0130_facebook_image_publisher.sql",
  "0131_facebook_image_trash.sql",
  "0132_facebook_image_direct_consent.sql",
  "0133_services_canonical_admin_foundation.sql",
  "0134_services_admin_change_audit.sql",
  "0135_facebook_image_safe_retry.sql",
  "0136_gemini_global_stop.sql",
  "0137_media_source_review_decisions.sql",
  "0138_article_editorial_outbox.sql",
  "0139_services_catalog_notion_auto_attempts.sql",
  "0140_directory_service_notion_relations.sql",
  "0141_quality_missing_hourly.sql",
  "0142_quality_missing_scan_outcomes.sql",
  "0143_quality_missing_manual_attempts.sql",
  "0144_facebook_articles_shared_calendar.sql",
  "0145_notion_webhook_inbox.sql",
  "0146_help_source_daily_checks.sql",
  "0147_notion_field_authority.sql",
  "0148_notion_transfer_audit.sql",
  "0149_services_builtin_admin_overrides.sql",
  "0150_gemini_import_review_notes.sql",
  "0151_admin_content_revision_history.sql",
  "0152_visual_library_banner_edits.sql",
  "0153_notion_profile_field_baselines.sql",
  "0154_facebook_content_share_markers.sql",
  "0155_breed_notion_extra_fields.sql",
  "0156_notion_manual_transfer_jobs.sql",
  "0157_facebook_weekly_plan_marks.sql",
]);

export const DYNAMIC_ENTITY_IDENTITY_INDEXES = Object.freeze([
  "managed_events_automation_identity_idx",
  "managed_events_automation_website_idx",
  "managed_events_automation_registration_idx",
  "adoption_dogs_automation_identity_idx",
  "adoption_dogs_automation_source_url_idx",
  "help_cases_automation_foster_dog_idx",
  "help_cases_automation_foster_title_idx",
  "help_cases_automation_action_url_idx",
  "lost_found_automation_city_identity_idx",
  "lost_found_automation_district_identity_idx",
  "lost_found_automation_source_url_idx",
]);

export const AUTOMATION_ENTITY_RESOLUTION_TABLES = Object.freeze([
  "automation_source_authority",
  "automation_entity_clusters",
  "automation_cluster_observations",
  "automation_cluster_match_candidates",
  "automation_cluster_source_records",
  "automation_field_evidence",
  "automation_field_conflicts",
  "automation_cluster_findings",
  "automation_cluster_canonical_claims",
]);

export const AUTOMATION_CANONICAL_APPLY_INDEXES = Object.freeze([
  "automation_canonical_apply_operations_fingerprint_unique",
  "automation_canonical_apply_operations_entity_idx",
  "automation_canonical_apply_operations_review_idx",
]);

export const AUTOMATION_DISCOVERY_EVIDENCE_INDEXES = Object.freeze([
  "automation_source_candidate_evidence_identity_unique",
  "automation_source_candidate_evidence_candidate_idx",
  "automation_source_candidate_evidence_root_idx",
  "automation_source_candidate_evidence_run_idx",
  "automation_source_candidate_evidence_last_seen_idx",
]);

export const AUTOMATION_SEARCH_USAGE_INDEXES = Object.freeze([
  "automation_search_usage_operation_unique",
  "automation_search_usage_day_idx",
  "automation_search_usage_entity_day_idx",
  "automation_search_usage_root_day_idx",
  "automation_search_usage_fingerprint_idx",
]);

export const AUTOMATION_SOURCE_PROVIDER_USAGE_INDEXES = Object.freeze([
  "automation_source_provider_usage_operation_unique",
  "automation_source_provider_usage_source_day_idx",
  "automation_source_provider_usage_run_idx",
  "automation_source_provider_usage_operation_day_idx",
]);

export const AUTOMATION_SOURCE_PROVIDER_DIAGNOSTIC_COLUMNS = Object.freeze([
  "provider_http_status",
  "provider_error_code",
  "provider_error_detail",
  "provider_request_id",
  "transport_error_name",
  "transport_error_code",
]);

export const AUTOMATION_SOURCE_PROVIDER_TRANSPORT_PHASE_COLUMNS = Object.freeze([
  "transport_phase",
]);

export const AUTOMATION_GOVERNANCE_INDEXES = Object.freeze([
  "automation_governance_reviews_subject_unique",
  "automation_governance_reviews_review_due_idx",
  "automation_governance_review_history_subject_idx",
]);

export const AUTOMATION_PRODUCT_MODEL_TABLES = Object.freeze([
  "canonical_external_provenance",
  "automation_update_suggestions",
  "automation_direct_refresh_settings",
]);

export const AUTOMATION_PRODUCT_MODEL_INDEXES = Object.freeze([
  "canonical_external_provenance_identity_unique",
  "canonical_external_provenance_canonical_idx",
  "automation_update_suggestions_fingerprint_unique",
  "automation_update_suggestions_category_idx",
]);

export const AUTOMATION_SCHEDULE_COLUMNS = Object.freeze([
  "schedule_mode",
  "schedule_days_json",
  "schedule_local_time",
  "schedule_timezone",
]);

export const AUTOMATION_UPDATE_REVIEW_TABLES = Object.freeze([
  "automation_update_field_reviews",
]);

export const AUTOMATION_UPDATE_REVIEW_INDEXES = Object.freeze([
  "automation_update_field_reviews_value_unique",
  "automation_update_field_reviews_canonical_idx",
  "automation_update_field_reviews_suggestion_idx",
  "automation_update_suggestions_canonical_review_idx",
]);

export const AUTOMATION_OPERATIONS_RUN_COLUMNS = Object.freeze([
  "search_request_count",
  "search_result_count",
  "provider_result_count",
  "local_prefilter_count",
  "exclusion_count",
  "canonical_duplicate_count",
  "new_entity_count",
  "update_suggestion_count",
  "possible_duplicate_count",
  "address_verified_exact_count",
  "address_no_exact_count",
]);

export const AUTOMATION_OPERATIONS_REFRESH_COLUMNS = Object.freeze([
  "last_batch_checked_count",
  "last_batch_update_suggestion_count",
  "last_batch_error_count",
]);

export const AUTOMATION_OPERATIONS_TABLES = Object.freeze([
  "automation_discovery_outcomes",
]);

export const AUTOMATION_OPERATIONS_INDEXES = Object.freeze([
  "automation_discovery_runs_started_idx",
  "automation_discovery_outcomes_root_created_idx",
  "automation_discovery_outcomes_run_idx",
]);

export const DIRECTORY_NOTION_SYNC_INDEXES = Object.freeze([
  "directory_notion_sync_last_synced_idx",
  "directory_notion_sync_psipedia_updated_idx",
]);

export const MEDIA_SOURCE_QUALITY_INDEXES = Object.freeze([
  "media_source_monitors_due_idx",
  "media_source_monitors_status_idx",
  "media_source_monitors_entity_idx",
]);

export const ESHOP_RATING_TABLES = Object.freeze([
  "managed_eshops",
  "eshop_ratings",
]);

export const ESHOP_RATING_INDEXES = Object.freeze([
  "managed_eshops_public_idx",
  "eshop_ratings_eshop_updated_idx",
  "eshop_ratings_author_updated_idx",
]);

export const ESHOP_NOTION_SYNC_INDEXES = Object.freeze([
  "eshop_notion_sync_last_synced_idx",
  "eshop_notion_sync_psipedia_updated_idx",
]);

export const ADMIN_ENTITY_REVIEW_INDEXES = Object.freeze([
  "admin_entity_reviews_reviewed_at_idx",
]);

export const AUTOMATION_ADDRESS_REVIEW_TABLES = Object.freeze([
  "automation_address_review_cases",
]);

export const AUTOMATION_ADDRESS_REVIEW_INDEXES = Object.freeze([
  "automation_address_review_cases_fingerprint_unique",
  "automation_address_review_cases_status_detected_idx",
  "automation_address_review_cases_category_status_idx",
  "automation_address_review_cases_entity_status_idx",
]);

export const CANONICAL_DRAFT_DELETE_TABLES = Object.freeze([
  "automation_record_suppressions",
]);

export const CANONICAL_DRAFT_DELETE_INDEXES = Object.freeze([
  "automation_record_suppressions_identity_unique",
  "automation_record_suppressions_created_idx",
]);

export const AUTOMATION_NON_EVENT_FOUNDATION_TABLES = Object.freeze([
  "automation_entity_candidate_keys",
]);

export const AUTOMATION_NON_EVENT_FOUNDATION_INDEXES = Object.freeze([
  "automation_entity_clusters_type_semantic_updated_idx",
  "automation_entity_candidate_keys_cluster_key_unique",
  "automation_entity_candidate_keys_lookup_idx",
]);

export const AUTOMATION_ENTITY_RESOLUTION_INDEXES = Object.freeze([
  "automation_entity_clusters_type_updated_idx",
  "automation_entity_clusters_canonical_unique",
  "automation_cluster_observation_unique",
  "automation_cluster_match_candidates_cluster_idx",
  "automation_cluster_source_records_cluster_idx",
  "automation_field_evidence_observation_field_unique",
  "automation_field_evidence_current_idx",
  "automation_field_evidence_source_record_idx",
  "automation_field_conflicts_open_unique",
  "automation_field_conflicts_status_idx",
  "automation_cluster_findings_finding_unique",
]);

export const PARTNER_CLAIM_TABLES = Object.freeze([
  "partner_claims",
  "partner_resource_verifications",
]);

export const PARTNER_CLAIM_INDEXES = Object.freeze([
  "partner_claims_pending_unique",
  "partner_claims_status_created_idx",
  "partner_claims_account_created_idx",
  "partner_claims_resource_status_idx",
  "partner_resource_verifications_account_resource_unique",
  "partner_resource_verifications_status_submitted_idx",
  "partner_resource_verifications_resource_status_idx",
  "partner_notification_outbox_dedupe_unique",
  "partner_notification_outbox_status_expiry_idx",
  "partner_notification_outbox_account_created_idx",
  "partner_audit_target_created_idx",
  "partner_audit_actor_created_idx",
]);

export const PARTNER_CLAIM_TRIGGERS = Object.freeze([
  "partner_audit_events_no_update",
  "partner_audit_events_no_delete",
]);

export const GEO_INDEXES = Object.freeze([
  "geo_points_directory_unique",
  "geo_points_organization_location_unique",
  "geo_points_event_unique",
  "geo_points_status_updated_idx",
  "geo_points_public_spatial_idx",
  "geo_points_provider_query_idx",
]);

export const PARTNER_PROFILE_CHANGE_INDEXES = Object.freeze([
  "partner_profile_change_active_unique",
  "partner_profile_change_resource_created_idx",
  "partner_profile_change_account_created_idx",
]);

export const PARTNER_NEW_PROFILE_INDEXES = Object.freeze([
  "partner_new_profile_active_identity_unique",
  "partner_new_profile_account_created_idx",
  "partner_new_profile_duplicate_created_idx",
  "partner_new_profile_resolution_idx",
]);

export const PARTNER_EVENT_INDEXES = Object.freeze([
  "partner_event_submission_active_dedupe_unique",
  "partner_event_submission_resource_created_idx",
  "partner_event_submission_account_created_idx",
  "partner_event_submission_duplicate_created_idx",
  "partner_event_submission_resolution_idx",
]);

export const PARTNER_COMMERCIAL_INDEXES = Object.freeze([
  "partner_commercial_agreement_interest_active_unique",
  "partner_commercial_agreement_account_created_idx",
  "partner_commercial_agreement_resource_status_idx",
  "partner_commercial_agreement_payment_status_idx",
  "partner_commercial_promotion_provenance_unique",
  "partner_entitlement_agreement_type_unique",
  "partner_entitlement_current_resource_type_unique",
  "partner_entitlement_public_window_idx",
  "partner_entitlement_end_status_idx",
]);

export const PARTNER_CONTACT_PROFILE_INDEXES = Object.freeze([
  "partner_account_profiles_updated_idx",
]);

export const PARTNER_MULTIMETHOD_AUTH_TABLES = Object.freeze([
  "partner_password_credentials",
  "partner_auth_identities",
]);

export const PARTNER_MULTIMETHOD_AUTH_INDEXES = Object.freeze([
  "partner_auth_identities_provider_subject_unique",
  "partner_auth_identities_account_provider_unique",
]);

export const ADMIN_NOTIFICATION_TABLES = Object.freeze([
  "admin_notification_runtime",
  "admin_notification_events",
  "admin_push_event_deliveries",
]);

export const ADMIN_NOTIFICATION_INDEXES = Object.freeze([
  "admin_notification_events_dedupe_unique",
  "admin_notification_events_created_idx",
  "admin_push_event_deliveries_event_subscription_unique",
  "admin_push_event_deliveries_status_updated_idx",
]);

// 0116 is additive: one existing subscription column, one receipt table, two explicit indexes.
export const ADMIN_AUTOMATION_PUSH_INDEXES = Object.freeze([
  "admin_notification_read_receipts_admin_idx",
  "admin_notification_events_automation_history_idx",
]);

const ADMIN_AUTOMATION_PUSH_DEFAULT_CATEGORIES = '["RUN_STARTED","RUN_RESULTS","ERRORS","PUBLISH","IMPORT_SYNC"]';

export const PARTNER_MEDIA_INDEXES = Object.freeze([
  "moderation_submissions_media_asset_unique",
]);

export const PARTNER_MEDIA_TRIGGERS = Object.freeze([
  "moderation_partner_media_submitter_guard",
  "moderation_partner_media_attach_guard",
  "moderation_partner_media_attach_state",
]);

export const SENSITIVE_DIRECTORY_CATEGORIES = Object.freeze([
  "chovatelske-stanice",
  "chovatelske-kluby",
  "treneri",
  "vencenie",
  "kynologicke-kluby",
]);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function migrationIndex(fileName) {
  const match = /^(\d{4})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/.exec(fileName);
  invariant(match, `Invalid migration filename: ${fileName}`);
  return Number(match[1]);
}

export function validateProductionTargetHistory(historyNames, expectedNames, targetMigration) {
  invariant(SUPPORTED_PRODUCTION_TARGETS.includes(targetMigration), `Unsupported production migration target: ${targetMigration}`);
  invariant(expectedNames.at(-1) === targetMigration, "Expected migration chain must end at the requested target");
  const targetIndex = migrationIndex(targetMigration);
  const indexes = historyNames.map((name) => {
    try { return migrationIndex(name); } catch { return -1; }
  });
  const latestIndex = indexes.length ? Math.max(...indexes) : -1;
  const targetApplied = historyNames.includes(targetMigration);
  if (targetApplied) {
    invariant(
      latestIndex === targetIndex,
      `Target ${targetMigration} is already applied, but production history continues through ${String(latestIndex).padStart(4, "0")}; refusing an older target`,
    );
  } else {
    invariant(
      latestIndex === targetIndex - 1,
      `Target ${targetMigration} is pending, but latest applied migration is ${latestIndex < 0 ? "<unknown>" : String(latestIndex).padStart(4, "0")}; expected exactly ${String(targetIndex - 1).padStart(4, "0")}`,
    );
  }
  const expectedHistory = targetApplied ? expectedNames : expectedNames.slice(0, -1);
  assertExactMigrationHistory(historyNames, expectedHistory, "Target history guard");
  return { latestIndex, targetApplied };
}

export function selectMigrationsThrough(fileNames, targetMigration = DEFAULT_TARGET_MIGRATION) {
  const targetIndex = migrationIndex(targetMigration);
  const migrations = fileNames
    .filter((name) => /^\d{4}_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/.test(name))
    .sort((a, b) => migrationIndex(a) - migrationIndex(b));
  invariant(migrations.includes(targetMigration), `Target migration is missing: ${targetMigration}`);
  const selected = migrations.filter((name) => migrationIndex(name) <= targetIndex);
  for (let index = 0; index <= targetIndex; index += 1) {
    invariant(
      selected.some((name) => migrationIndex(name) === index),
      `Migration chain has a gap before target: ${String(index).padStart(4, "0")}`,
    );
  }
  return Object.freeze({
    targetIndex,
    selected,
    excludedFuture: migrations.filter((name) => migrationIndex(name) > targetIndex),
  });
}

export function buildScopedWranglerConfig(generatedConfig, resources) {
  const canonical = resources?.d1;
  invariant(canonical?.binding, "Canonical D1 binding is missing");
  invariant(canonical?.database_name, "Canonical D1 database_name is missing");
  invariant(canonical?.database_id, "Canonical D1 database_id is missing");

  const bindings = Array.isArray(generatedConfig?.d1_databases) ? generatedConfig.d1_databases : [];
  const binding = bindings.find((entry) => entry?.binding === canonical.binding);
  invariant(binding, `Generated Wrangler config is missing D1 binding ${canonical.binding}`);
  invariant(binding.database_name === canonical.database_name, "Generated D1 database_name does not match canonical config");
  invariant(binding.database_id === canonical.database_id, "Generated D1 database_id does not match canonical config");

  return {
    ...generatedConfig,
    d1_databases: bindings.map((entry) => entry?.binding === canonical.binding
      ? { ...entry, migrations_dir: "./migrations" }
      : entry),
  };
}

function parseJsonOutput(output, label) {
  const text = output.trim();
  if (!text) throw new Error(`${label} returned empty output`);
  try {
    return JSON.parse(text);
  } catch {
    const starts = [text.indexOf("["), text.indexOf("{")].filter((index) => index >= 0).sort((a, b) => a - b);
    for (const start of starts) {
      for (const endChar of ["]", "}"]) {
        const end = text.lastIndexOf(endChar);
        if (end <= start) continue;
        try {
          return JSON.parse(text.slice(start, end + 1));
        } catch {
          // Try the next candidate.
        }
      }
    }
  }
  throw new Error(`${label} did not return parseable JSON`);
}

function rowsFromD1Json(payload) {
  const batches = Array.isArray(payload) ? payload : [payload];
  return batches.flatMap((batch) => Array.isArray(batch?.results) ? batch.results : []);
}

function findStringByKey(value, key) {
  if (!value || typeof value !== "object") return null;
  if (typeof value[key] === "string" && value[key]) return value[key];
  for (const child of Object.values(value)) {
    const found = findStringByKey(child, key);
    if (found) return found;
  }
  return null;
}

function stableHash(rows) {
  const normalized = rows
    .map((row) => JSON.stringify(row, Object.keys(row).sort()))
    .sort()
    .join("\n");
  return createHash("sha256").update(normalized).digest("hex");
}

function runWrangler(args, { capture = false, env = process.env } = {}) {
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(npx, ["wrangler", ...args], {
    encoding: "utf8",
    env: {
      ...env,
      WRANGLER_SEND_METRICS: "false",
      NO_UPDATE_NOTIFIER: "1",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = (result.stderr ?? "").trim();
    throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed with exit code ${result.status}: ${stderr || "<no stderr>"}`);
  }
  if (!capture) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
  return result.stdout ?? "";
}

async function readJson(relativePath) {
  return JSON.parse(await fs.readFile(path.join(repoRoot, relativePath), "utf8"));
}

function assertCredentialContract(resources) {
  invariant(process.env.CLOUDFLARE_API_TOKEN, "CLOUDFLARE_API_TOKEN is required from the protected production environment");
  invariant(process.env.CLOUDFLARE_ACCOUNT_ID, "CLOUDFLARE_ACCOUNT_ID is required from the protected production environment");
  invariant(resources.account_id, "config/cloudflare-resources.json must declare canonical account_id");
  invariant(
    process.env.CLOUDFLARE_ACCOUNT_ID === resources.account_id,
    `Cloudflare account mismatch: expected ${resources.account_id}, received a different account`,
  );
}

async function migrationFileNames() {
  const entries = await fs.readdir(path.join(repoRoot, "drizzle"), { withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".sql")).map((entry) => entry.name);
}

export async function prepareScopedMigration({ targetMigration = DEFAULT_TARGET_MIGRATION } = {}) {
  invariant(SUPPORTED_PRODUCTION_TARGETS.includes(targetMigration), `Unsupported production migration target: ${targetMigration}`);
  const [files, resources, generated] = await Promise.all([
    migrationFileNames(),
    readJson("config/cloudflare-resources.json"),
    readJson("dist/server/wrangler.json"),
  ]);
  const selection = selectMigrationsThrough(files, targetMigration);
  const targetMigrationBytes = await fs.readFile(path.join(repoRoot, "drizzle", targetMigration));
  const targetMigrationSha256 = createHash("sha256").update(targetMigrationBytes).digest("hex");
  if (targetMigration === "0127_gemini_notion_created_pages.sql")
    assertApproved0127Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0128_facebook_image_posts.sql")
    assertApproved0128Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0129_gemini_external_manual_queue.sql")
    assertApproved0129Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0130_facebook_image_publisher.sql")
    assertApproved0130Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0131_facebook_image_trash.sql")
    assertApproved0131Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0132_facebook_image_direct_consent.sql")
    assertApproved0132Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0133_services_canonical_admin_foundation.sql")
    assertApproved0133Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0134_services_admin_change_audit.sql")
    assertApproved0134Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0135_facebook_image_safe_retry.sql")
    assertApproved0135Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0136_gemini_global_stop.sql")
    assertApproved0136Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0137_media_source_review_decisions.sql")
    assertApproved0137Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0138_article_editorial_outbox.sql")
    assertApproved0138Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === PROPOSED_SERVICES_V3_SQL)
    assertApproved0139Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0151_admin_content_revision_history.sql")
    assertApproved0151Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0152_visual_library_banner_edits.sql")
    assertApproved0152Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0153_notion_profile_field_baselines.sql")
    assertApproved0153Target(resources.d1.database_name, targetMigrationSha256);
  if (targetMigration === "0154_facebook_content_share_markers.sql")
    assertApproved0154Target(resources.d1.database_name, targetMigrationSha256);
  const scopedConfig = buildScopedWranglerConfig(generated, resources);
  const workDir = path.join(repoRoot, ".production-d1");
  await fs.mkdir(workDir, { recursive: true });
  const scopedDir = await fs.mkdtemp(path.join(workDir, "scoped-"));
  const migrationsDir = path.join(scopedDir, "migrations");
  await fs.mkdir(migrationsDir, { recursive: true });
  for (const fileName of selection.selected) {
    await fs.copyFile(path.join(repoRoot, "drizzle", fileName), path.join(migrationsDir, fileName));
  }
  await fs.writeFile(path.join(scopedDir, "wrangler.json"), `${JSON.stringify(scopedConfig, null, 2)}\n`);
  await fs.writeFile(path.join(workDir, "manifest.json"), `${JSON.stringify({
    targetMigration,
    targetIndex: selection.targetIndex,
    targetMigrationSha256,
    includedMigrations: selection.selected,
    excludedFutureMigrations: selection.excludedFuture,
    databaseName: resources.d1.database_name,
    databaseId: resources.d1.database_id,
    accountId: resources.account_id,
    workerName: generated.name ?? null,
  }, null, 2)}\n`);
  return { resources, generated, selection, targetMigrationSha256, workDir, scopedDir, configPath: path.join(scopedDir, "wrangler.json") };
}

function d1Execute(databaseName, configPath, sql) {
  const output = runWrangler([
    "d1", "execute", databaseName,
    "--remote",
    "--config", configPath,
    "--command", sql,
    "--json",
  ], { capture: true });
  return rowsFromD1Json(parseJsonOutput(output, "wrangler d1 execute"));
}

function scalarCount(databaseName, configPath, sql) {
  const rows = d1Execute(databaseName, configPath, sql);
  return Number(rows[0]?.count ?? 0);
}

function tavilyEventRootState(databaseName, configPath) {
  const rows = d1Execute(databaseName, configPath, `
    SELECT root_key,discovery_type,entity_type,enabled,review_status,cadence_minutes,next_check_at,
      json_extract(config_json,'$.provider') AS provider,
      json_extract(config_json,'$.country') AS country,
      json_extract(config_json,'$.locale') AS locale,
      json_extract(config_json,'$.maxResults') AS max_results,
      json_extract(config_json,'$.maxCandidates') AS max_candidates,
      json_extract(config_json,'$.searchBudget.queriesPerRun') AS queries_per_run,
      json_extract(config_json,'$.searchBudget.providerRequestsPerRun') AS provider_requests_per_run,
      json_extract(config_json,'$.searchBudget.rootDailyRequests') AS root_daily_requests,
      json_extract(config_json,'$.searchBudget.queryCooldownMinutes') AS query_cooldown_minutes,
      json_extract(config_json,'$.queries[0]') AS query_0,
      json_extract(config_json,'$.queries[1]') AS query_1,
      json_extract(config_json,'$.queries[2]') AS query_2
    FROM automation_discovery_roots
    WHERE root_key='tavily-sk-dog-events'
  `);
  invariant(rows.length === 1, `Expected exactly one tavily-sk-dog-events root, found ${rows.length}`);
  return rows[0];
}

export function assertTavilyEventCadenceState(row) {
  invariant(String(row.root_key) === "tavily-sk-dog-events", "Tavily EVENT root key changed unexpectedly");
  invariant(String(row.discovery_type) === "SEARCH_PROVIDER", "Tavily EVENT discovery type changed unexpectedly");
  invariant(String(row.entity_type) === "EVENT", "Tavily EVENT entity type changed unexpectedly");
  // enabled/review_status and cadence_minutes are operator-controlled state after provisioning.
  // Production migration verification must pin immutable discovery configuration,
  // not require the root to remain in its original lifecycle or scheduling state.
  invariant(String(row.provider) === "tavily", "Tavily EVENT provider changed unexpectedly");
  invariant(String(row.country) === "SK", "Tavily EVENT country changed unexpectedly");
  invariant(String(row.locale) === "sk-SK", "Tavily EVENT locale changed unexpectedly");
  invariant(Number(row.max_results) === 5, "Tavily EVENT maxResults changed unexpectedly");
  invariant(Number(row.max_candidates) === 15, "Tavily EVENT maxCandidates changed unexpectedly");
  invariant(Number(row.queries_per_run) === 3, "Tavily EVENT queriesPerRun changed unexpectedly");
  invariant(Number(row.provider_requests_per_run) === 3, "Tavily EVENT providerRequestsPerRun changed unexpectedly");
  invariant(Number(row.root_daily_requests) === 3, "Tavily EVENT rootDailyRequests changed unexpectedly");
  invariant(Number(row.query_cooldown_minutes) === 2880, "Tavily EVENT query cooldown must be 2880 minutes");
  invariant(String(row.query_0) === "kynologický kalendár podujatí Slovensko", "Tavily EVENT query 1 changed unexpectedly");
  invariant(String(row.query_1) === "agility preteky kalendár Slovensko", "Tavily EVENT query 2 changed unexpectedly");
  invariant(String(row.query_2) === "mushing preteky kalendár Slovensko", "Tavily EVENT query 3 changed unexpectedly");
  return true;
}

function schemaState(databaseName, configPath) {
  const columns = d1Execute(databaseName, configPath, "PRAGMA table_info('directory_profiles')");
  const eventNotionSyncColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('event_notion_sync')");
  const managedEventColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('managed_events')");
  const managedArticleColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('managed_articles')");
  const helpCaseColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('help_cases')");
  const helpOrganizationColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('help_organizations')");
  const adoptionDogColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('adoption_dogs')");
  const lostFoundDogReportColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('lost_found_dog_reports')");
  const partnerAccountColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('partner_accounts')");
  const partnerSessionColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('resource_management_sessions')");
  const partnerAccessTokenColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('resource_access_tokens')");
  const partnerPasswordCredentialColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('partner_password_credentials')");
  const partnerAuthIdentityColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('partner_auth_identities')");
  const moderationSubmissionColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('moderation_submissions')");
  const geoPointColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('geo_points')");
  const managedEshopColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('managed_eshops')");
  const portalSectionSettingsColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('portal_section_settings')");
  const sectionVisualColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('section_visuals')");
  const automationDiscoveryRootColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('automation_discovery_roots')");
  const automationDiscoveryRunColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('automation_discovery_runs')");
  const automationSourceColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('automation_sources')");
  const automationDirectRefreshColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('automation_direct_refresh_settings')");
  const organizationLocationColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('organization_locations')");
  const geminiNotionReviewLockColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('gemini_notion_review_locks')");
  const geminiCategoryPromptColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('gemini_category_prompts')");
  const geminiAutomationSettingsColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('gemini_automation_settings')");
  const geminiManualJobColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('gemini_manual_background_jobs')");
  const adminPushSubscriptionColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('admin_push_subscriptions')");
  const adminNotificationReadReceiptColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('admin_notification_read_receipts')");
  const adminNotificationReadReceiptForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('admin_notification_read_receipts')");
  const partnerPasswordCredentialForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('partner_password_credentials')");
  const partnerAuthIdentityForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('partner_auth_identities')");
  const moderationSubmissionForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('moderation_submissions')");
  const facebookImagePostColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('facebook_image_posts')");
  const facebookImagePostForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('facebook_image_posts')");
  const facebookImageAttemptColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('facebook_image_publish_attempts')");
  const mediaSourceMonitorColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('media_source_monitors')");
  const articleNotionSyncColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('article_notion_sync')");
  const articleNotionEditorialOutboxColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('article_notion_editorial_outbox')");
  const articleNotionEditorialOutboxForeignKeys = d1Execute(databaseName, configPath, "PRAGMA foreign_key_list('article_notion_editorial_outbox')");
  const qualityMissingScanColumns = d1Execute(databaseName, configPath, "PRAGMA table_info('quality_missing_scans')");
  const objects = d1Execute(
    databaseName,
    configPath,
    "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE type IN ('table','index','trigger') ORDER BY type,name",
  );
  return {
    columns,
    eventNotionSyncColumns,
    managedEventColumns,
    managedArticleColumns,
    helpCaseColumns,
    helpOrganizationColumns,
    adoptionDogColumns,
    lostFoundDogReportColumns,
    partnerAccountColumns,
    partnerSessionColumns,
    partnerAccessTokenColumns,
    partnerPasswordCredentialColumns,
    partnerAuthIdentityColumns,
    moderationSubmissionColumns,
    geoPointColumns,
    managedEshopColumns,
    portalSectionSettingsColumns,
    sectionVisualColumns,
    automationDiscoveryRootColumns,
    automationDiscoveryRunColumns,
    automationSourceColumns,
    automationDirectRefreshColumns,
    organizationLocationColumns,
    geminiNotionReviewLockColumns,
    geminiCategoryPromptColumns,
    geminiAutomationSettingsColumns,
    geminiManualJobColumns,
    adminPushSubscriptionColumns,
    adminNotificationReadReceiptColumns,
    adminNotificationReadReceiptForeignKeys,
    partnerPasswordCredentialForeignKeys,
    partnerAuthIdentityForeignKeys,
    moderationSubmissionForeignKeys,
    facebookImagePostColumns,
    facebookImagePostForeignKeys,
    facebookImageAttemptColumns,
    mediaSourceMonitorColumns,
    articleNotionSyncColumns,
    articleNotionEditorialOutboxColumns,
    articleNotionEditorialOutboxForeignKeys,
    qualityMissingScanColumns,
    objects,
  };
}

function objectMap(objects) {
  return new Map(objects.map((row) => [String(row.name), row]));
}

function assertFoundationSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(schema.columns.some((column) => column.name === "archived_at"), "directory_profiles.archived_at is missing");
  for (const table of REVIEW_TABLES) invariant(names.get(table)?.type === "table", `Missing review table: ${table}`);
  for (const index of REVIEW_INDEXES) invariant(names.get(index)?.type === "index", `Missing review index: ${index}`);
  for (const trigger of REVIEW_TRIGGERS) invariant(names.get(trigger)?.type === "trigger", `Missing review trigger: ${trigger}`);

  const reviewsSql = String(names.get("profile_reviews")?.sql ?? "");
  const ratingSql = String(names.get("profile_review_rating_values")?.sql ?? "");
  const reportSql = String(names.get("profile_review_reports")?.sql ?? "");
  const reviewableTriggerSql = String(names.get("profile_reviews_reviewable_resource_insert")?.sql ?? "");
  invariant(reviewsSql.includes("BETWEEN 1 AND 5"), "profile_reviews rating bounds constraint is missing");
  invariant(reviewsSql.includes("length(\`body\`) BETWEEN 20 AND 5000"), "profile_reviews body bounds constraint is missing");
  invariant(ratingSql.includes("BETWEEN 1 AND 5"), "rating dimension bounds constraint is missing");
  invariant(reportSql.includes("target_type"), "profile_review_reports target constraint foundation is missing");
  invariant(
    reviewableTriggerSql.includes("DIRECTORY_PROFILE") && reviewableTriggerSql.includes("HELP_ORGANIZATION"),
    "reviewable-resource trigger does not enforce the supported entity types",
  );
}


const ENTITY_IMAGE_DISPLAY_SCHEMA_TABLES = Object.freeze([
  ["managed_events", "managedEventColumns"],
  ["directory_profiles", "columns"],
  ["help_cases", "helpCaseColumns"],
  ["help_organizations", "helpOrganizationColumns"],
  ["adoption_dogs", "adoptionDogColumns"],
  ["lost_found_dog_reports", "lostFoundDogReportColumns"],
]);

const ENTITY_IMAGE_DISPLAY_FIELDS = Object.freeze(["thumbnail_display_json", "detail_display_json"]);

export function targetSchemaObjects(schema, targetMigration) {
  const names = objectMap(schema.objects);
  const outboxSql = String(names.get("partner_notification_outbox")?.sql ?? "");
  const auditSql = String(names.get("partner_audit_events")?.sql ?? "");
  if (targetMigration === "0062_profile_reviews_foundation.sql") {
    return {
      partial: schema.columns.some((column) => column.name === "archived_at")
        || REVIEW_TABLES.some((table) => names.has(table))
        || names.has("directory_profiles_archive_idx"),
    };
  }
  if (targetMigration === "0063_partner_claims_verification.sql") {
    return {
      partial: PARTNER_CLAIM_TABLES.some((table) => names.has(table))
        || PARTNER_CLAIM_INDEXES.slice(0, 7).some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0064_geo_foundation.sql") {
    return {
      partial: names.has("geo_points") || GEO_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0065_partner_profile_changes.sql") {
    return {
      partial: names.has("partner_profile_change_metadata")
        || PARTNER_PROFILE_CHANGE_INDEXES.some((index) => names.has(index))
        || outboxSql.includes("PROFILE_CHANGE_SUBMITTED")
        || auditSql.includes("PROFILE_CHANGE_SUBMITTED"),
    };
  }
  if (targetMigration === "0066_partner_new_profile_submissions.sql") {
    return {
      partial: names.has("partner_new_profile_metadata")
        || PARTNER_NEW_PROFILE_INDEXES.some((index) => names.has(index))
        || outboxSql.includes("NEW_PROFILE_SUBMITTED")
        || auditSql.includes("NEW_PROFILE_SUBMITTED"),
    };
  }
  if (targetMigration === "0067_partner_events.sql") {
    return {
      partial: names.has("partner_event_submission_metadata")
        || PARTNER_EVENT_INDEXES.some((index) => names.has(index))
        || schema.eventNotionSyncColumns.some((column) => column.name === "inbound_locked_at" || column.name === "inbound_lock_reason")
        || outboxSql.includes("EVENT_SUBMITTED")
        || auditSql.includes("EVENT_SUBMITTED"),
    };
  }
  if (targetMigration === "0068_partner_commercial_activation.sql") {
    return {
      partial: names.has("partner_commercial_agreements")
        || names.has("partner_entitlements")
        || PARTNER_COMMERCIAL_INDEXES.some((index) => names.has(index))
        || outboxSql.includes("COMMERCIAL_OFFER_CREATED")
        || auditSql.includes("COMMERCIAL_AGREEMENT_CREATED"),
    };
  }
  if (targetMigration === "0069_partner_auth_onboarding_hardening.sql") {
    return {
      partial: names.has("partner_account_profiles")
        || PARTNER_CONTACT_PROFILE_INDEXES.some((index) => names.has(index))
        || auditSql.includes("CONTACT_PROFILE_COMPLETED")
        || auditSql.includes("CONTACT_PROFILE_UPDATED"),
    };
  }
  if (targetMigration === "0070_partner_multimethod_auth.sql") {
    return {
      partial: PARTNER_MULTIMETHOD_AUTH_TABLES.some((table) => names.has(table))
        || PARTNER_MULTIMETHOD_AUTH_INDEXES.some((index) => names.has(index))
        || outboxSql.includes("PASSWORD_RESET")
        || auditSql.includes("PASSWORD_SET")
        || auditSql.includes("PASSWORD_CHANGED")
        || auditSql.includes("PASSWORD_RESET_COMPLETED")
        || auditSql.includes("GOOGLE_IDENTITY_LINKED"),
    };
  }
  if (targetMigration === "0071_admin_universal_notifications.sql") {
    return {
      partial: ADMIN_NOTIFICATION_TABLES.some((table) => names.has(table))
        || ADMIN_NOTIFICATION_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0072_partner_media_uploads.sql") {
    return {
      partial: schema.moderationSubmissionColumns.some((column) => String(column.name) === "media_asset_id")
        || PARTNER_MEDIA_INDEXES.some((index) => names.has(index))
        || PARTNER_MEDIA_TRIGGERS.some((trigger) => names.has(trigger)),
    };
  }
  if (targetMigration === "0073_automation_multisource_entity_resolution.sql") {
    return {
      partial: AUTOMATION_ENTITY_RESOLUTION_TABLES.some((table) => names.has(table))
        || AUTOMATION_ENTITY_RESOLUTION_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0074_directory_service_address.sql") {
    const serviceAddressColumns = new Set(["postal_code", "street", "house_number", "address_format", "service_address_confirmation"]);
    return {
      partial: schema.columns.some((column) => serviceAddressColumns.has(String(column.name))),
    };
  }
  if (targetMigration === "0075_automation_zsk_event_source.sql") {
    return { partial: false };
  }
  if (targetMigration === "0076_automation_non_event_entity_resolution_foundation.sql") {
    const clusterSql = String(names.get("automation_entity_clusters")?.sql ?? "");
    return {
      partial: clusterSql.includes("semantic_kind")
        || AUTOMATION_NON_EVENT_FOUNDATION_TABLES.some((table) => names.has(table))
        || AUTOMATION_NON_EVENT_FOUNDATION_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0077_directory_geo_provider_result_id.sql") {
    return {
      partial: schema.geoPointColumns.some((column) => String(column.name) === "provider_result_id"),
    };
  }
  if (targetMigration === "0078_automation_possible_match_reviews.sql") {
    const names = objectMap(schema.objects);
    return { partial: names.has("automation_entity_match_decisions") };
  }
  if (targetMigration === "0079_automation_agility_event_source.sql") {
    return { partial: false };
  }
  if (targetMigration === "0080_automation_canonical_apply.sql") {
    const names = objectMap(schema.objects);
    return { partial: names.has("automation_canonical_apply_operations") || AUTOMATION_CANONICAL_APPLY_INDEXES.some((index) => names.has(index)) };
  }
  if (targetMigration === "0081_automation_mushing_event_source.sql") {
    return { partial: false };
  }
  if (targetMigration === "0082_automation_discovery_candidate_evidence.sql") {
    return {
      partial: names.has("automation_source_candidate_evidence")
        || AUTOMATION_DISCOVERY_EVIDENCE_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0083_automation_search_budgets.sql") {
    return {
      partial: names.has("automation_search_usage")
        || AUTOMATION_SEARCH_USAGE_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0084_automation_governance_registry.sql") {
    return {
      partial: names.has("automation_governance_reviews")
        || names.has("automation_governance_review_history")
        || AUTOMATION_GOVERNANCE_INDEXES.some((index) => names.has(index))
        || [
          "automation_governance_reviews_history_insert",
          "automation_governance_reviews_history_update",
          "automation_governance_review_history_no_update",
          "automation_governance_review_history_no_delete",
        ].some((trigger) => names.has(trigger)),
    };
  }
  if (targetMigration === "0085_automation_tavily_discovery_root.sql") {
    return { partial: false };
  }
  if (targetMigration === "0086_automation_tavily_event_cadence.sql") {
    return { partial: false };
  }
  if (targetMigration === "0087_automation_tavily_help_roots.sql") {
    return { partial: false };
  }
  if (targetMigration === "0088_automation_tavily_organization_root.sql") {
    return { partial: false };
  }
  if (targetMigration === "0089_automation_tavily_directory_roots.sql") {
    return { partial: false };
  }
  if (targetMigration === "0090_geo_google_place_identity.sql") {
    const googlePlaceColumns = new Set(["google_place_id", "google_place_source_fingerprint", "google_place_matched_at"]);
    return {
      partial: schema.geoPointColumns.some((column) => googlePlaceColumns.has(String(column.name))),
    };
  }
  if (targetMigration === "0091_automation_detach_drafts.sql") {
    const names = objectMap(schema.objects);
    return {
      partial: names.has("automation_ingestion_receipts") || names.has("canonical_draft_flags"),
    };
  }
  if (targetMigration === "0092_automation_product_model.sql") {
    return {
      partial: AUTOMATION_PRODUCT_MODEL_TABLES.some((table) => names.has(table))
        || AUTOMATION_PRODUCT_MODEL_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0093_automation_address_review.sql") {
    return {
      partial: AUTOMATION_ADDRESS_REVIEW_TABLES.some((table) => names.has(table))
        || AUTOMATION_ADDRESS_REVIEW_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0094_canonical_draft_delete.sql") {
    return {
      partial: CANONICAL_DRAFT_DELETE_TABLES.some((table) => names.has(table))
        || CANONICAL_DRAFT_DELETE_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0095_automation_calendar_schedule.sql") {
    const hasScheduleColumn = (columns) => columns.some((column) => AUTOMATION_SCHEDULE_COLUMNS.includes(String(column.name)));
    return {
      partial: hasScheduleColumn(schema.automationDiscoveryRootColumns)
        || hasScheduleColumn(schema.automationSourceColumns)
        || hasScheduleColumn(schema.automationDirectRefreshColumns),
    };
  }
  if (targetMigration === "0096_automation_update_field_reviews.sql") {
    return {
      partial: AUTOMATION_UPDATE_REVIEW_TABLES.some((table) => names.has(table))
        || AUTOMATION_UPDATE_REVIEW_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0097_automation_operations_metrics.sql") {
    const runColumns = new Set(schema.automationDiscoveryRunColumns.map((column) => String(column.name)));
    const refreshColumns = new Set(schema.automationDirectRefreshColumns.map((column) => String(column.name)));
    return {
      partial: AUTOMATION_OPERATIONS_RUN_COLUMNS.some((column) => runColumns.has(column))
        || AUTOMATION_OPERATIONS_REFRESH_COLUMNS.some((column) => refreshColumns.has(column))
        || AUTOMATION_OPERATIONS_TABLES.some((table) => names.has(table))
        || AUTOMATION_OPERATIONS_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0098_directory_notion_bidirectional_sync.sql") {
    return {
      partial: names.has("directory_notion_sync")
        || DIRECTORY_NOTION_SYNC_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0099_media_source_quality.sql") {
    return {
      partial: names.has("media_source_monitors")
        || MEDIA_SOURCE_QUALITY_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0100_eshop_ratings.sql") {
    return {
      partial: ESHOP_RATING_TABLES.some((table) => names.has(table))
        || ESHOP_RATING_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0101_eshop_profile_presentation.sql") {
    const columns = new Set((schema.managedEshopColumns ?? []).map((column) => String(column.name)));
    return {
      partial: ["logo_url", "logo_key", "focus_tags_json"].some((column) => columns.has(column)),
    };
  }
  if (targetMigration === "0102_eshop_notion_sync.sql") {
    return {
      partial: names.has("eshop_notion_sync")
        || ESHOP_NOTION_SYNC_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0103_admin_entity_reviews.sql") {
    return {
      partial: names.has("admin_entity_reviews")
        || ADMIN_ENTITY_REVIEW_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0104_article_topics.sql") {
    return {
      partial: names.has("article_topics")
        || names.has("article_topic_assignments")
        || [
          "article_topics_slug_unique",
          "article_topics_normalized_key_unique",
          "article_topics_active_label_idx",
          "article_topic_assignments_article_idx",
          "article_topic_assignments_topic_idx",
        ].some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0105_article_popularity.sql") {
    return {
      partial: names.has("article_read_hourly")
        || names.has("article_read_hourly_bucket_idx"),
    };
  }
  if (targetMigration === "0106_section_visuals.sql") {
    return {
      partial: names.has("section_visuals")
        || names.has("section_visuals_section_idx"),
    };
  }
  if (targetMigration === "0107_section_hero_config.sql") {
    return {
      partial: (schema.portalSectionSettingsColumns ?? []).some((column) => String(column.name) === "hero_config_json"),
    };
  }
  if (targetMigration === "0108_notion_events_help_bidirectional_sync.sql") {
    const eventColumns = new Set((schema.eventNotionSyncColumns ?? []).map((column) => String(column.name)));
    return {
      partial: eventColumns.has("psipedia_updated_at")
        || names.has("notion_agenda_sync")
        || names.has("notion_agenda_sync_last_synced_idx")
        || names.has("notion_agenda_sync_psipedia_updated_idx")
        || names.has("notion_agenda_targets")
        || names.has("event_notion_sync_psipedia_updated_idx"),
    };
  }
  if (targetMigration === "0109_dynamic_entity_identity_indexes.sql") {
    return {
      partial: DYNAMIC_ENTITY_IDENTITY_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0110_tavily_source_provider_usage.sql") {
    return {
      partial: names.has("automation_source_provider_usage")
        || AUTOMATION_SOURCE_PROVIDER_USAGE_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0111_tavily_provider_diagnostics.sql") {
    const sql = String(names.get("automation_source_provider_usage")?.sql ?? "");
    return {
      partial: AUTOMATION_SOURCE_PROVIDER_DIAGNOSTIC_COLUMNS.some((column) => sql.includes(column)),
    };
  }
  if (targetMigration === "0112_tavily_transport_phase.sql") {
    const sql = String(names.get("automation_source_provider_usage")?.sql ?? "");
    return {
      partial: AUTOMATION_SOURCE_PROVIDER_TRANSPORT_PHASE_COLUMNS.some((column) => sql.includes(column)),
    };
  }
  if (targetMigration === "0113_gemini_automation_foundation.sql") {
    return { partial: ["gemini_automation_settings", "gemini_automation_runs", "idx_gemini_settings_due", "idx_gemini_runs_setting_started"].some((name) => names.has(name)) };
  }
  if (targetMigration === "0114_gemini_dedupe.sql") {
    return { partial: ["gemini_automation_rejections", "idx_gemini_rejections_scope_recent",
      "sqlite_autoindex_gemini_automation_rejections_1"].some((name) => names.has(name)) };
  }
  if (targetMigration === "0115_gemini_notion_bridge.sql") {
    return { partial: ["gemini_automation_concepts", "idx_gemini_concepts_status", "idx_gemini_concepts_directory", "sqlite_autoindex_gemini_automation_concepts_1"].some((name) => names.has(name)) };
  }
  if (targetMigration === "0116_admin_automation_push.sql") {
    return {
      partial: (schema.adminPushSubscriptionColumns ?? []).some((column) => String(column.name) === "categories_json")
        || names.has("admin_notification_read_receipts")
        || names.has("sqlite_autoindex_admin_notification_read_receipts_1")
        || ADMIN_AUTOMATION_PUSH_INDEXES.some((index) => names.has(index)),
    };
  }
  if (targetMigration === "0117_gemini_events_rejections.sql") {
    return { partial: ["gemini_automation_event_rejections",
      "idx_gemini_event_rejection_scope_recent", "idx_gemini_event_rejection_event",
      "sqlite_autoindex_gemini_automation_event_rejections_1"].some(name => names.has(name)) };
  }
  if (targetMigration === "0118_event_image_display.sql") {
    return { partial: (schema.managedEventColumns ?? []).some(column => String(column.name) === "image_display") };
  }
  if (targetMigration === "0119_gemini_manual_background_jobs.sql") {
    return { partial: ["gemini_manual_background_jobs","idx_gemini_manual_queue",
      "idx_gemini_manual_active_category","idx_gemini_manual_only_one_active"]
      .some(name=>names.has(name)) };
  }
  if (targetMigration === "0120_article_image_presentation.sql") {
    return { partial: (schema.managedArticleColumns ?? []).some(column =>
      ["image_display", "image_focus_x", "image_focus_y"].includes(String(column.name))) };
  }
  if (targetMigration === "0121_article_image_display_config.sql") {
    return { partial: (schema.managedArticleColumns ?? []).some(column =>
      ["thumbnail_display_json", "detail_display_json"].includes(String(column.name))) };
  }
  if (targetMigration === "0122_entity_image_display_config.sql") {
    return {
      partial: ENTITY_IMAGE_DISPLAY_SCHEMA_TABLES.some(([, columnsKey]) =>
        (schema[columnsKey] ?? []).some(column => ENTITY_IMAGE_DISPLAY_FIELDS.includes(String(column.name)))),
    };
  }
  if (targetMigration === "0123_event_organization_structured_address.sql") {
    return { partial: [
      ["managedEventColumns", ["district", "postal_code", "street", "house_number", "address_format"]],
      ["organizationLocationColumns", ["postal_code", "street", "house_number", "address_format"]],
    ].some(([key, fields]) => (schema[key] ?? []).some(col => fields.includes(String(col.name)))) };
  }
  if (targetMigration === "0124_gemini_notion_review_locks.sql") {
    return { partial: names.has("gemini_notion_review_locks") || (schema.geminiNotionReviewLockColumns ?? []).length > 0 };
  }
  if (targetMigration === "0125_gemini_category_prompts.sql") {
    return { partial: names.has("gemini_category_prompts") || (schema.geminiCategoryPromptColumns ?? []).length > 0 };
  }
  if (targetMigration === "0126_gemini_scheduler_admin_v2.sql") {
    return { partial: (schema.geminiAutomationSettingsColumns ?? []).some(column => String(column.name) === "weekly_day") };
  }
  if (targetMigration === "0127_gemini_notion_created_pages.sql") {
    return { partial: ["gemini_notion_created_pages", "idx_gemini_notion_created_pages_job",
      "idx_gemini_notion_created_pages_pending"].some(name => names.has(name)) };
  }
  if (targetMigration === "0128_facebook_image_posts.sql") {
    return { partial: ["facebook_image_posts", "facebook_image_posts_schedule_idx",
      "facebook_image_posts_updated_idx", "facebook_image_posts_notion_idx"].some(name => names.has(name)) };
  }
  if (targetMigration === "0129_gemini_external_manual_queue.sql") {
    // A removed original index is also partial drift; the migration must start
    // from the exact 0119 index layout, without half-applied 0129 objects.
    return { partial: !names.has("idx_gemini_manual_only_one_active") ||
      names.has("idx_gemini_manual_only_one_running") ||
      names.has("idx_gemini_manual_external_pending") };
  }
  if (targetMigration === "0130_facebook_image_publisher.sql") {
    return { partial: ["facebook_image_publisher_settings", "facebook_image_publish_attempts",
      "facebook_image_publish_attempts_state_idx"].some(name => names.has(name)) };
  }
  if (targetMigration === "0131_facebook_image_trash.sql") {
    return { partial: (schema.facebookImagePostColumns ?? []).some(col =>
      ["deleted_at", "deleted_by"].includes(String(col.name))) ||
      names.has("facebook_image_posts_trash_idx") };
  }
  if (targetMigration === "0132_facebook_image_direct_consent.sql") {
    return { partial: (schema.facebookImagePostColumns ?? []).some(col =>
      ["direct_publish_consent", "direct_consent_at", "direct_consent_by"].includes(String(col.name))) };
  }
  if (targetMigration === "0133_services_canonical_admin_foundation.sql") {
    return { partial: [
      "service_catalog_admin_options", "service_catalog_admin_options_status_idx",
      "service_catalog_admin_options_mirror_idx", "service_profile_option_choices",
      "service_profile_option_choices_option_idx", "service_profile_property_values",
    ].some(name => names.has(name)) };
  }
  if (targetMigration === "0134_services_admin_change_audit.sql") {
    const owned = new Set([...TABLES_0134, ...INDEXES_0134, ...TRIGGERS_0134, AUTO_INDEX_0134]);
    return { partial: (schema.objects ?? []).some(row =>
      owned.has(String(row.name)) ||
      (row.type === "trigger" && ["service_catalog_admin_options", "service_profile_option_choices"].includes(String(row.tbl_name)))) };
  }
  if (targetMigration === "0135_facebook_image_safe_retry.sql") {
    return { partial: (schema.facebookImageAttemptColumns ?? []).some(column =>
        RETRY_0135_COLUMNS.includes(String(column.name))) ||
      (schema.objects ?? []).some(row => OBJECTS_0135.includes(String(row.name))) };
  }
  if (targetMigration === "0136_gemini_global_stop.sql") {
    return { partial: (schema.geminiManualJobColumns ?? []).some(column => column.name === "worker_started_at") ||
      (schema.objects ?? []).some(row => OBJECTS_0136.includes(String(row.name))) };
  }
  if (targetMigration === "0137_media_source_review_decisions.sql") {
    return { partial: (schema.mediaSourceMonitorColumns ?? []).some(column =>
      COLUMNS_0137.includes(String(column.name))) ||
      (schema.objects ?? []).some(row => Object.hasOwn(OBJECTS_0137, String(row.name))) };
  }
  if (targetMigration === "0138_article_editorial_outbox.sql") {
    return { partial: (schema.articleNotionEditorialOutboxColumns ?? []).length > 0 ||
      (schema.objects ?? []).some(row => Object.hasOwn(OBJECTS_0138, String(row.name)) ||
        (row.tbl_name === "article_notion_editorial_outbox" && row.type === "index")) };
  }
  if (targetMigration === PROPOSED_SERVICES_V3_SQL) {
    return {partial:(schema.objects??[]).some(row=>Object.hasOwn(OBJECTS_0139,String(row.name))||
      row.tbl_name==="service_catalog_notion_auto_attempts")};
  }
  if (targetMigration === "0140_directory_service_notion_relations.sql") {
    return {partial: ["directory_service_notion_relation_sync",
      "idx_directory_service_notion_relation_page"].some(name => names.has(name))};
  }
  if (targetMigration === "0141_quality_missing_hourly.sql") {
    return {partial: [
      "quality_missing_scans", "quality_missing_scans_month",
      "quality_missing_cursors", "quality_missing_proposals",
      "quality_missing_proposals_pending",
    ].some(name => names.has(name))};
  }
  if (targetMigration === "0142_quality_missing_scan_outcomes.sql") {
    return {partial: names.has("quality_missing_scans_status") ||
      (schema.qualityMissingScanColumns ?? []).some(col =>
        ["status", "error_code"].includes(String(col.name)))};
  }
  if (targetMigration === "0143_quality_missing_manual_attempts.sql") {
    return {partial: ["quality_missing_manual_attempts","quality_missing_manual_attempts_recent"]
      .some(name => names.has(name))};
  }
  if (targetMigration === "0144_facebook_articles_shared_calendar.sql") {
    const article = (schema.managedArticleColumns ?? []).some(column => column.name === "social_caption");
    const facebook = (schema.facebookImagePostColumns ?? []).some(column =>
      ["article_id", "article_image_mode", "article_include_link"].includes(String(column.name)));
    return {partial: article || facebook || names.has("facebook_image_posts_article_idx")};
  }
  if (targetMigration === "0145_notion_webhook_inbox.sql") {
    return { partial: ["notion_webhook_inbox", "notion_webhook_inbox_pending",
      "notion_webhook_inbox_page"].some(name => names.has(name)) };
  }
  if (targetMigration === "0146_help_source_daily_checks.sql") {
    return { partial: HELP_SOURCE_0146_OBJECTS.some(name => names.has(name)) };
  }
  if (targetMigration === "0147_notion_field_authority.sql") {
    return { partial: names.has("notion_field_authority") };
  }
  if (targetMigration === "0148_notion_transfer_audit.sql") {
    return { partial: names.has("notion_transfer_audit") || names.has("idx_notion_transfer_audit_scope_time") };
  }
  if (targetMigration === "0149_services_builtin_admin_overrides.sql") {
    return { partial: ["service_catalog_builtin_overrides", "service_catalog_builtin_overrides_updated_idx",
      "service_catalog_builtin_override_audit_insert", "service_catalog_builtin_override_audit_update",
      "service_catalog_builtin_override_identity_guard", "service_catalog_builtin_override_no_delete"].some(name => names.has(name)) };
  }
  if (targetMigration === "0150_gemini_import_review_notes.sql") {
    return { partial: names.has("gemini_import_review_notes") };
  }
  if (targetMigration === "0151_admin_content_revision_history.sql") {
    return { partial: OBJECTS_0151.some(name => names.has(name)) };
  }
  if (targetMigration === "0152_visual_library_banner_edits.sql") {
    return { partial: names.has("visual_library_banner_edits") };
  }
  if (targetMigration === "0153_notion_profile_field_baselines.sql") {
    return { partial: names.has("notion_profile_field_baselines") };
  }
  if (targetMigration === "0154_facebook_content_share_markers.sql") {
    return { partial: names.has("facebook_content_share_markers") };
  }
  if (targetMigration === "0155_breed_notion_extra_fields.sql") {
    return { partial: names.has("breed_notion_extra_fields") || names.has("idx_breed_notion_extra_breed") };
  }
  if (targetMigration === "0156_notion_manual_transfer_jobs.sql") {
    return { partial: OBJECTS_0156.some(name => names.has(name)) };
  }
  if (targetMigration === "0157_facebook_weekly_plan_marks.sql") {
    return { partial: names.has("facebook_weekly_plan_marks") };
  }
  throw new Error(`Unsupported production migration target: ${targetMigration}`);
}

/** 0156 has three isolated queue tables and four explicit indexes. */
export const OBJECTS_0156 = Object.freeze([
  "notion_manual_transfer_runs",
  "notion_manual_transfer_items",
  "notion_manual_transfer_field_results",
  "idx_notion_manual_transfer_runs_created",
  "idx_notion_manual_transfer_runs_status",
  "idx_notion_manual_transfer_items_run",
  "idx_notion_manual_transfer_field_results_item",
]);

/** Verify physical 0156 schema after protected D1 APPLY, not merely the ledger. */
export function assertManualTransfer0156Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const tables = OBJECTS_0156.slice(0, 3);
  const indexes = OBJECTS_0156.slice(3);
  for (const name of tables)
    invariant(objects.get(name)?.type === "table", "0156 missing manual transfer table: " + name);
  for (const name of indexes)
    invariant(objects.get(name)?.type === "index", "0156 missing manual transfer index: " + name);

  const runs = String(objects.get(tables[0])?.sql ?? "").replace(/\s+/g, " ").toLowerCase();
  const items = String(objects.get(tables[1])?.sql ?? "").replace(/\s+/g, " ").toLowerCase();
  const fields = String(objects.get(tables[2])?.sql ?? "").replace(/\s+/g, " ").toLowerCase();
  for (const fragment of [
    "id text primary key not null", "requested_by text not null",
    "status text not null default 'preview'",
    "total_profiles integer not null default 0",
  ]) invariant(runs.includes(fragment), "0156 run contract drift: " + fragment);
  for (const fragment of [
    "run_id text not null references notion_manual_transfer_runs(id) on delete cascade",
    "profile_id integer not null", "notion_page_id text not null",
    "preview_hash text", "next_attempt_at text not null default",
    "unique(run_id,scope,profile_id)",
  ]) invariant(items.includes(fragment), "0156 item contract drift: " + fragment);
  for (const fragment of [
    "item_id integer not null references notion_manual_transfer_items(id) on delete cascade",
    "field_key text not null", "reason_code text", "unique(item_id,field_key)",
  ]) invariant(fields.includes(fragment), "0156 per-field report contract drift: " + fragment);
  invariant(runs.includes("'preview_ready'") && runs.includes("'cancelled'"),
    "0156 preview-confirm job states missing");
  invariant(items.includes("'previewed'") && items.includes("'partial'"),
    "0156 preview and partial item states missing");
  invariant(fields.includes("'updated'") && fields.includes("'failed'"),
    "0156 field-result states missing");
  return true;
}

/** Production 0140: one-way Notion relation receipt, distinct from editorial content. */
export function assertDirectoryServiceNotionRelations0140Schema(schema) {
  const names = objectMap(schema.objects ?? []);
  const table = names.get("directory_service_notion_relation_sync");
  const index = names.get("idx_directory_service_notion_relation_page");
  invariant(table?.type === "table", "0140 Notion relation table is missing");
  invariant(index?.type === "index", "0140 Notion relation page index is missing");
  const sql = String(table.sql ?? "");
  invariant(/directory_profile_id\s+INTEGER\s+PRIMARY\s+KEY\s+REFERENCES\s+directory_profiles\s*\(id\)\s+ON\s+DELETE\s+CASCADE/i.test(sql),
    "0140 relation must reference canonical directory profile with cascade");
  invariant(/notion_page_id\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(sql), "0140 Notion page identity is missing");
  invariant(/confirmed_ids_json\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'\[\]'/i.test(sql),
    "0140 confirmed option ids must default to an empty list");
  invariant(/ON\s+directory_service_notion_relation_sync\s*\(notion_page_id\)/i.test(String(index.sql ?? "")),
    "0140 Notion relation index must use notion_page_id");
}

/** Production 0141: the missing-data review queue and independent hourly cursors. */
export function assertQualityMissingHourly0141Schema(schema) {
  const names = objectMap(schema.objects ?? []);
  for (const name of ["quality_missing_scans", "quality_missing_cursors", "quality_missing_proposals"])
    invariant(names.get(name)?.type === "table", `0141 missing table: ${name}`);
  for (const name of ["quality_missing_scans_month", "quality_missing_proposals_pending"])
    invariant(names.get(name)?.type === "index", `0141 missing index: ${name}`);
  const scan = String(names.get("quality_missing_scans")?.sql ?? "");
  const cursor = String(names.get("quality_missing_cursors")?.sql ?? "");
  const proposals = String(names.get("quality_missing_proposals")?.sql ?? "");
  invariant(/PRIMARY\s+KEY\s*\(area\s*,\s*hour\s*\)/i.test(scan), "0141 must scan an area only once per hour");
  invariant(/area\s+TEXT\s+PRIMARY\s+KEY/i.test(cursor), "0141 separate cursor per area is missing");
  invariant(/entity_id\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+0/i.test(cursor),
    "0141 cursor position must start at zero");
  invariant(/status\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'OPEN'/i.test(proposals),
    "0141 manual review must start with OPEN status");
  invariant(/UNIQUE\s*\(entity_type\s*,\s*entity_id\s*,\s*field_key\s*,\s*value\s*\)/i.test(proposals),
    "0141 proposal identity must be unique");
  invariant(/ON\s+quality_missing_scans\s*\(scanned_at\s*,\s*area\s*\)/i.test(
    String(names.get("quality_missing_scans_month")?.sql ?? "")), "0141 monthly scan index drift");
  invariant(/ON\s+quality_missing_proposals\s*\(status\s*,\s*area\s*,\s*field_group\s*,\s*id\s*\)/i.test(
    String(names.get("quality_missing_proposals_pending")?.sql ?? "")), "0141 review index drift");
}

/** Production 0143: durable manual searches, independent of hourly claims. */
export function assertQualityManual0143Schema(schema) {
  assertQualityMissingScanOutcomes0142Schema(schema);
  const names=objectMap(schema.objects ?? []);
  const table=names.get("quality_missing_manual_attempts");
  const index=names.get("quality_missing_manual_attempts_recent");
  invariant(table?.type==="table", "0143 manual search history table is missing");
  invariant(index?.type==="index", "0143 manual search history index is missing");
  const sql=String(table.sql??"");
  invariant(/id\s+TEXT\s+PRIMARY\s+KEY/i.test(sql),"0143 manual history identity must be unique");
  invariant(/status\s+TEXT\s+NOT\s+NULL\s+CHECK\s*\(\s*status\s+IN\s*\(\s*'RUNNING'\s*,\s*'SUCCESS'\s*,\s*'FAILED'\s*\)\s*\)/i.test(sql),
    "0143 manual history statuses are not constrained");
  invariant(/ON\s+quality_missing_manual_attempts\s*\(\s*created_at\s+DESC\s*\)/i.test(String(index.sql??"")),
    "0143 recent history index drift");
}

/** Canonical, additive-only tables for daily help-source inspection and independent notification receipts. */
export const HELP_SOURCE_0146_OBJECTS = Object.freeze([
  "help_source_checks", "idx_help_source_checks_due", "idx_help_source_checks_review",
  "admin_attention_ack", "idx_admin_attention_ack_snooze",
]);

export function assertHelpSource0146Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const sources = objects.get("help_source_checks");
  const receipts = objects.get("admin_attention_ack");
  invariant(sources?.type === "table", "0146 source-check table missing");
  invariant(receipts?.type === "table", "0146 attention acknowledgement table missing");

  const sourceSql = String(sources.sql ?? "").replace(/\s+/g, " ");
  const receiptSql = String(receipts.sql ?? "").replace(/\s+/g, " ");
  invariant(/entity_type TEXT NOT NULL CHECK \(entity_type IN \('ADOPTION','LOST_FOUND'\)\)/i.test(sourceSql),
    "0146 source-check entity type constraint drift");
  invariant(/entity_id INTEGER NOT NULL CHECK \(entity_id > 0\)/i.test(sourceSql),
    "0146 source-check positive entity id constraint drift");
  invariant(/PRIMARY KEY \(entity_type, entity_id\)/i.test(sourceSql),
    "0146 source-check primary key missing");
  invariant(/source_state TEXT NOT NULL DEFAULT 'UNCHECKED'/i.test(sourceSql) &&
    /CHECK \(source_state IN \('UNCHECKED','ACTIVE_SIGNAL','POSSIBLE_CHANGE','UNCERTAIN','UNAVAILABLE','NO_SOURCE'\)\)/i.test(sourceSql),
    "0146 source-check state constraints drift");
  invariant(/source_url TEXT NOT NULL DEFAULT ''/i.test(sourceSql) &&
    /evidence TEXT NOT NULL DEFAULT ''/i.test(sourceSql),
    "0146 source-check text defaults drift");
  for (const column of ["last_checked_at", "state_changed_at", "last_success_at",
    "last_http_status", "error_code", "last_reviewed_at", "last_reviewed_state",
    "created_at", "updated_at"]) {
    invariant(new RegExp("\\b" + column + "\\s+(?:TEXT|INTEGER)\\b", "i").test(sourceSql),
      "0146 source-check missing column: " + column);
  }
  invariant(/PRIMARY KEY \(source_type, source_id\)/i.test(receiptSql) &&
    /source_type TEXT NOT NULL/i.test(receiptSql) &&
    /source_id TEXT NOT NULL/i.test(receiptSql),
    "0146 attention receipt composite identity drift");
  for (const column of ["relevant_at", "updated_at"]) {
    invariant(new RegExp("\\b" + column + "\\s+TEXT NOT NULL\\b", "i").test(receiptSql),
      "0146 attention receipt required timestamp missing: " + column);
  }
  for (const column of ["read_at", "snoozed_until"]) {
    invariant(new RegExp("\\b" + column + "\\s+TEXT\\b", "i").test(receiptSql),
      "0146 attention receipt optional timestamp missing: " + column);
  }
  const indexes = [
    ["idx_help_source_checks_due", "help_source_checks",
      /ON help_source_checks\(last_checked_at, entity_type\)/i],
    ["idx_help_source_checks_review", "help_source_checks",
      /ON help_source_checks\(source_state, last_reviewed_at\)/i],
    ["idx_admin_attention_ack_snooze", "admin_attention_ack",
      /ON admin_attention_ack\(snoozed_until\)/i],
  ];
  for (const [name, table, pattern] of indexes) {
    const index = objects.get(name);
    invariant(index?.type === "index" && index.tbl_name === table &&
      pattern.test(String(index.sql ?? "").replace(/\s+/g, " ")),
      "0146 missing/modified index: " + name);
  }
  return true;
}

/** 0145: exact additive-only Notion webhook inbox, without public content. */
export function assertNotionWebhookInbox0145Schema(schema) {
  const names = objectMap(schema.objects ?? []);
  const table = names.get("notion_webhook_inbox");
  const pending = names.get("notion_webhook_inbox_pending");
  const perPage = names.get("notion_webhook_inbox_page");
  invariant(table?.type === "table", "0145 Notion inbox table missing");
  invariant(pending?.type === "index" && pending.tbl_name === "notion_webhook_inbox",
    "0145 pending inbox index missing");
  invariant(perPage?.type === "index" && perPage.tbl_name === "notion_webhook_inbox",
    "0145 per-page inbox index missing");
  const sql = String(table.sql ?? "");
  invariant(/event_key\s+TEXT\s+PRIMARY\s+KEY\s+NOT\s+NULL/i.test(sql),
    "0145 event identity must be unique");
  invariant(/status\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'PENDING'/i.test(sql),
    "0145 inbox missing default status");
  invariant(/CHECK\s*\(\s*status\s+IN\s*\(\s*'PENDING'\s*,\s*'PROCESSING'\s*,\s*'DONE'\s*,\s*'REVIEW'\s*\)\s*\)/i.test(sql),
    "0145 inbox status safety check missing");
  invariant(/ON\s+notion_webhook_inbox\s*\(\s*status\s*,\s*next_attempt_at\s*,\s*received_at\s*\)/i.test(String(pending.sql ?? "")),
    "0145 pending claim index drift");
  return true;
}

/** 0144 is strictly additive: one editorial text field and three Facebook post fields.
 * Owner-dispatched D1 migration only. Reject half-applied fields, foreign-key
 * drift, relaxed CHECKs and nonunique article-to-post linkage. */
export function assertFacebookArticles0144Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  invariant(objects.get("managed_articles")?.type === "table", "0144 managed_articles table missing");
  invariant(objects.get("facebook_image_posts")?.type === "table", "0144 Facebook posts table missing");

  const validate = (columns, name, type, notnull, defaultValue) => {
    const matching = columns.filter(col => String(col.name) === name);
    invariant(matching.length === 1, "0144 missing or duplicate column: " + name);
    const col = matching[0];
    invariant(String(col.type).toUpperCase() === type && Number(col.notnull) === notnull &&
      Number(col.pk) === 0 &&
      (col.dflt_value == null ? null : String(col.dflt_value)) === defaultValue,
      "0144 column definition drift: " + name);
  };
  validate(schema.managedArticleColumns ?? [], "social_caption", "TEXT", 1, "''");
  validate(schema.facebookImagePostColumns ?? [], "article_id", "INTEGER", 0, null);
  validate(schema.facebookImagePostColumns ?? [], "article_image_mode", "TEXT", 1, "'photo'");
  validate(schema.facebookImagePostColumns ?? [], "article_include_link", "INTEGER", 1, "1");

  const postsSql = String(objects.get("facebook_image_posts")?.sql ?? "").replace(/\s+/g, " ");
  invariant(/article_id\s+INTEGER\s+REFERENCES\s+managed_articles\s*\(id\)\s+ON\s+DELETE\s+SET\s+NULL/i.test(postsSql),
    "0144 article relation must use managed_articles(id) ON DELETE SET NULL");
  invariant(/CHECK\s*\(\s*article_image_mode\s+IN\s*\(\s*'photo'\s*,\s*'graphic'\s*\)\s*\)/i.test(postsSql),
    "0144 graphic mode CHECK constraint missing");
  invariant(/CHECK\s*\(\s*article_include_link\s+IN\s*\(\s*0\s*,\s*1\s*\)\s*\)/i.test(postsSql),
    "0144 include-link CHECK constraint missing");
  const foreignKeys = schema.facebookImagePostForeignKeys ?? [];
  invariant(foreignKeys.some(key => key.table === "managed_articles" && key.from === "article_id" &&
    key.to === "id" && String(key.on_delete).toUpperCase() === "SET NULL"),
    "0144 article foreign key missing or altered");

  const index = objects.get("facebook_image_posts_article_idx");
  invariant(index?.type === "index" && index.tbl_name === "facebook_image_posts" &&
    /^CREATE\s+UNIQUE\s+INDEX\s+facebook_image_posts_article_idx\s+ON\s+facebook_image_posts\s*\(\s*article_id\s*\)\s+WHERE\s+article_id\s+IS\s+NOT\s+NULL$/i.test(
      String(index.sql ?? "").replace(/\s+/g, " ").trim()),
    "0144 unique article-to-post index missing or altered");
  return true;
}

/** Additive quality scan outcomes; rejects incomplete/manual schema changes. */
export function assertQualityMissingScanOutcomes0142Schema(schema) {
  assertQualityMissingHourly0141Schema(schema);
  const names = objectMap(schema.objects ?? []);
  const tableSql = String(names.get("quality_missing_scans")?.sql ?? "");
  const index = names.get("quality_missing_scans_status");
  invariant(index?.type === "index", "0142 scan status index is missing");
  invariant(/ON\s+quality_missing_scans\s*\(area\s*,\s*status\s*,\s*scanned_at\s*\)/i.test(String(index?.sql ?? "")),
    "0142 scan status index drift");
  const cols = schema.qualityMissingScanColumns ?? [];
  const status = cols.find(col => col.name === "status");
  const error = cols.find(col => col.name === "error_code");
  invariant(status && Number(status.notnull) === 1 && String(status.dflt_value) === "'UNKNOWN'",
    "0142 status must be NOT NULL DEFAULT UNKNOWN");
  invariant(error && String(error.type).toUpperCase() === "TEXT" && Number(error.notnull) === 0,
    "0142 error_code must be optional TEXT");
  invariant(/CHECK\s*\(\s*status\s+IN\s*\(\s*'UNKNOWN'\s*,\s*'RUNNING'\s*,\s*'SUCCESS'\s*,\s*'FAILED'\s*,\s*'SKIPPED'\s*\)\s*\)/i.test(tableSql),
    "0142 scan status CHECK constraint is missing");
}

function assertAdminEntityReviewSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("admin_entity_reviews")?.type === "table", "Missing admin entity review table");
  for (const index of ADMIN_ENTITY_REVIEW_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing admin entity review index: ${index}`);
  }
  const tableSql = String(names.get("admin_entity_reviews")?.sql ?? "");
  invariant(tableSql.includes("PRIMARY KEY (entity_type, entity_id)"), "admin entity review identity constraint is missing");
  invariant(tableSql.includes("CHECK (entity_id > 0)"), "admin entity review positive ID constraint is missing");
}

function assertAutomationProductModelSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of AUTOMATION_PRODUCT_MODEL_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing automation product-model table: ${table}`);
  }
  for (const index of AUTOMATION_PRODUCT_MODEL_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing automation product-model index: ${index}`);
  }
}

function assertAutomationAddressReviewSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of AUTOMATION_ADDRESS_REVIEW_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing automation address-review table: ${table}`);
  }
  for (const index of AUTOMATION_ADDRESS_REVIEW_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing automation address-review index: ${index}`);
  }
  const tableSql = String(names.get("automation_address_review_cases")?.sql ?? "");
  invariant(tableSql.includes("'OPEN','RESOLVED','DISMISSED','STALE'"), "automation address-review status constraint is incomplete");
}

function assertCanonicalDraftDeleteSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of CANONICAL_DRAFT_DELETE_TABLES) invariant(names.get(table)?.type === "table", `Missing canonical-draft-delete table: ${table}`);
  for (const index of CANONICAL_DRAFT_DELETE_INDEXES) invariant(names.get(index)?.type === "index", `Missing canonical-draft-delete index: ${index}`);
  const tableSql = String(names.get("automation_record_suppressions")?.sql ?? "");
  invariant(tableSql.includes("external_source_url"), "automation_record_suppressions external source URL is missing");
  invariant(tableSql.includes("external_record_id"), "automation_record_suppressions external record ID is missing");
  invariant(!tableSql.includes("canonical_entity_id"), "suppression registry must not own canonical content");
}

function assertAutomationCalendarScheduleSchema(schema) {
  for (const [table, columns] of [
    ["automation_discovery_roots", schema.automationDiscoveryRootColumns],
    ["automation_sources", schema.automationSourceColumns],
    ["automation_direct_refresh_settings", schema.automationDirectRefreshColumns],
  ]) {
    const names = new Set(columns.map((column) => String(column.name)));
    for (const column of AUTOMATION_SCHEDULE_COLUMNS) {
      invariant(names.has(column), `Missing automation schedule column: ${table}.${column}`);
    }
  }
}

function assertAutomationUpdateReviewSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of AUTOMATION_UPDATE_REVIEW_TABLES) invariant(names.get(table)?.type === "table", `Missing automation update-review table: ${table}`);
  for (const index of AUTOMATION_UPDATE_REVIEW_INDEXES) invariant(names.get(index)?.type === "index", `Missing automation update-review index: ${index}`);
}

function assertAutomationOperationsSchema(schema) {
  const names = objectMap(schema.objects);
  const runColumns = new Set(schema.automationDiscoveryRunColumns.map((column) => String(column.name)));
  const refreshColumns = new Set(schema.automationDirectRefreshColumns.map((column) => String(column.name)));
  for (const column of AUTOMATION_OPERATIONS_RUN_COLUMNS) invariant(runColumns.has(column), `Missing automation operations run column: automation_discovery_runs.${column}`);
  for (const column of AUTOMATION_OPERATIONS_REFRESH_COLUMNS) invariant(refreshColumns.has(column), `Missing automation operations refresh column: automation_direct_refresh_settings.${column}`);
  for (const table of AUTOMATION_OPERATIONS_TABLES) invariant(names.get(table)?.type === "table", `Missing automation operations table: ${table}`);
  for (const index of AUTOMATION_OPERATIONS_INDEXES) invariant(names.get(index)?.type === "index", `Missing automation operations index: ${index}`);
  const outcomeSql = String(names.get("automation_discovery_outcomes")?.sql ?? "");
  invariant(outcomeSql.includes("'NEW_DRAFT','EXISTING_CANONICAL','POSSIBLE_DUPLICATE','UPDATE_SUGGESTION'"), "automation discovery outcome constraint is incomplete");
  invariant(outcomeSql.includes("canonical_entity_id"), "automation discovery outcome canonical reference is missing");
}

function assertDirectoryNotionSyncSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("directory_notion_sync")?.type === "table", "Missing directory_notion_sync table");
  for (const index of DIRECTORY_NOTION_SYNC_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing directory Notion sync index: ${index}`);
  }
  const tableSql = String(names.get("directory_notion_sync")?.sql ?? "");
  invariant(tableSql.includes("notion_page_id"), "directory_notion_sync notion page identity is missing");
  invariant(tableSql.includes("directory_profile_id"), "directory_notion_sync profile identity is missing");
  invariant(tableSql.includes("content_hash"), "directory_notion_sync content hash is missing");
  invariant(tableSql.includes("REFERENCES directory_profiles"), "directory_notion_sync profile foreign key is missing");
}

function assertMediaSourceQualitySchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("media_source_monitors")?.type === "table", "Missing media_source_monitors table");
  for (const index of MEDIA_SOURCE_QUALITY_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing media source quality index: ${index}`);
  }
  const tableSql = String(names.get("media_source_monitors")?.sql ?? "");
  invariant(tableSql.includes("DIRECTORY_PROFILE"), "media_source_monitors entity constraint is missing DIRECTORY_PROFILE");
  invariant(tableSql.includes("MANAGED_EVENT"), "media_source_monitors entity constraint is missing MANAGED_EVENT");
  invariant(tableSql.includes("CANDIDATE") && tableSql.includes("CHANGED") && tableSql.includes("MISSING"), "media_source_monitors status constraint is incomplete");
  invariant(tableSql.includes("UNIQUE(entity_type, entity_id)") || tableSql.includes("UNIQUE (entity_type, entity_id)"), "media_source_monitors entity uniqueness is missing");
}

function assertEshopRatingSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of ESHOP_RATING_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing e-shop rating table: ${table}`);
  }
  for (const index of ESHOP_RATING_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing e-shop rating index: ${index}`);
  }
  const shopSql = String(names.get("managed_eshops")?.sql ?? "");
  const ratingSql = String(names.get("eshop_ratings")?.sql ?? "");
  invariant(shopSql.includes("'draft','published','archived'"), "managed_eshops status constraint is incomplete");
  invariant(ratingSql.includes("BETWEEN 1 AND 5"), "eshop_ratings bounds constraint is missing");
  invariant(ratingSql.includes("UNIQUE(eshop_id, author_id)") || ratingSql.includes("UNIQUE (eshop_id, author_id)"), "eshop_ratings reviewer uniqueness is missing");
  invariant(ratingSql.includes("REFERENCES review_authors"), "eshop_ratings reviewer foreign key is missing");
}

function assertEshopProfilePresentationSchema(schema) {
  const columns = new Set((schema.managedEshopColumns ?? []).map((column) => String(column.name)));
  for (const column of ["logo_url", "logo_key", "focus_tags_json"]) {
    invariant(columns.has(column), `Missing e-shop profile presentation column: managed_eshops.${column}`);
  }
}

function assertEshopNotionSyncSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("eshop_notion_sync")?.type === "table", "Missing eshop_notion_sync table");
  for (const index of ESHOP_NOTION_SYNC_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing e-shop Notion sync index: ${index}`);
  }
  const tableSql = String(names.get("eshop_notion_sync")?.sql ?? "");
  invariant(tableSql.includes("UNIQUE") && tableSql.includes("eshop_id"), "eshop_notion_sync one-to-one mapping is missing");
  invariant(tableSql.includes("REFERENCES managed_eshops"), "eshop_notion_sync e-shop foreign key is missing");
}

function assertPartnerClaimsSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of PARTNER_CLAIM_TABLES) invariant(names.get(table)?.type === "table", `Missing partner claim table: ${table}`);
  for (const index of PARTNER_CLAIM_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner claim index: ${index}`);
  for (const trigger of PARTNER_CLAIM_TRIGGERS) invariant(names.get(trigger)?.type === "trigger", `Missing partner audit trigger: ${trigger}`);

  const outboxSql = String(names.get("partner_notification_outbox")?.sql ?? "");
  const auditSql = String(names.get("partner_audit_events")?.sql ?? "");
  invariant(outboxSql.includes("CLAIM_SUBMITTED"), "partner_notification_outbox does not allow claim notifications");
  invariant(outboxSql.includes("VERIFICATION_APPROVED"), "partner_notification_outbox does not allow verification notifications");
  invariant(auditSql.includes("CLAIM_SUBMITTED"), "partner_audit_events does not allow claim audit actions");
  invariant(auditSql.includes("VERIFICATION_REQUESTED"), "partner_audit_events does not allow verification audit actions");
}

function assertGeoFoundationSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("geo_points")?.type === "table", "Missing geo_points table");
  for (const index of GEO_INDEXES) invariant(names.get(index)?.type === "index", `Missing geo index: ${index}`);
  const geoSql = String(names.get("geo_points")?.sql ?? "");
  invariant(geoSql.includes("DIRECTORY_PROFILE"), "geo_points target constraint is missing DIRECTORY_PROFILE");
  invariant(geoSql.includes("ORGANIZATION_LOCATION"), "geo_points target constraint is missing ORGANIZATION_LOCATION");
  invariant(geoSql.includes("MANAGED_EVENT"), "geo_points target constraint is missing MANAGED_EVENT");
  invariant(geoSql.includes("APPROXIMATE_PUBLIC"), "geo_points public visibility constraint is incomplete");
  invariant(geoSql.includes("resolved_source_fingerprint"), "geo_points resolved fingerprint column is missing");
  invariant(!/lost_found/i.test(geoSql), "generic geo_points schema must not contain lost/found private location data");
}

function assertPartnerNotificationAuditSchema(schema, notificationTypes, auditActions) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_notification_outbox")?.type === "table", "Missing partner_notification_outbox table");
  invariant(names.get("partner_audit_events")?.type === "table", "Missing partner_audit_events table");
  for (const index of [
    "partner_notification_outbox_dedupe_unique",
    "partner_notification_outbox_status_expiry_idx",
    "partner_notification_outbox_account_created_idx",
    "partner_audit_target_created_idx",
    "partner_audit_actor_created_idx",
  ]) invariant(names.get(index)?.type === "index", `Missing partner rebuild index: ${index}`);
  for (const trigger of PARTNER_CLAIM_TRIGGERS) invariant(names.get(trigger)?.type === "trigger", `Missing append-only partner audit trigger: ${trigger}`);

  const outboxSql = String(names.get("partner_notification_outbox")?.sql ?? "");
  const auditSql = String(names.get("partner_audit_events")?.sql ?? "");
  for (const notificationType of notificationTypes) {
    invariant(outboxSql.includes(notificationType), `partner_notification_outbox does not allow ${notificationType}`);
  }
  for (const auditAction of auditActions) {
    invariant(auditSql.includes(auditAction), `partner_audit_events does not allow ${auditAction}`);
  }
}

function assertPartnerProfileChangesSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_profile_change_metadata")?.type === "table", "Missing partner_profile_change_metadata table");
  for (const index of PARTNER_PROFILE_CHANGE_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner profile change index: ${index}`);
  const tableSql = String(names.get("partner_profile_change_metadata")?.sql ?? "");
  invariant(tableSql.includes("base_snapshot_json") && tableSql.includes("changed_field_count"), "partner_profile_change_metadata signature is incomplete");
  assertPartnerNotificationAuditSchema(
    schema,
    ["PROFILE_CHANGE_SUBMITTED", "PROFILE_CHANGE_APPROVED", "PROFILE_CHANGE_REJECTED"],
    ["PROFILE_CHANGE_SUBMITTED", "PROFILE_CHANGE_WITHDRAWN", "PROFILE_CHANGE_APPROVED", "PROFILE_CHANGE_REJECTED"],
  );
}

function assertPartnerNewProfileSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_new_profile_metadata")?.type === "table", "Missing partner_new_profile_metadata table");
  for (const index of PARTNER_NEW_PROFILE_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner new-profile index: ${index}`);
  const tableSql = String(names.get("partner_new_profile_metadata")?.sql ?? "");
  invariant(tableSql.includes("identity_fingerprint") && tableSql.includes("duplicate_confidence") && tableSql.includes("resolution_type"), "partner_new_profile_metadata signature is incomplete");
  assertPartnerNotificationAuditSchema(
    schema,
    ["NEW_PROFILE_SUBMITTED", "NEW_PROFILE_CREATED", "NEW_PROFILE_LINKED_EXISTING", "NEW_PROFILE_REJECTED"],
    ["NEW_PROFILE_SUBMITTED", "NEW_PROFILE_WITHDRAWN", "NEW_PROFILE_CREATED", "NEW_PROFILE_LINKED_EXISTING", "NEW_PROFILE_REJECTED"],
  );
}

function assertPartnerEventsSchema(schema, historicalProfileSync = true) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_event_submission_metadata")?.type === "table", "Missing partner_event_submission_metadata table");
  for (const index of PARTNER_EVENT_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner event index: ${index}`);
  if (historicalProfileSync) {
    const columnNames = new Set(schema.eventNotionSyncColumns.map((column) => String(column.name)));
    invariant(columnNames.has("inbound_locked_at"), "event_notion_sync.inbound_locked_at is missing");
    invariant(columnNames.has("inbound_lock_reason"), "event_notion_sync.inbound_lock_reason is missing");
    const syncSql = String(names.get("event_notion_sync")?.sql ?? "");
    invariant(syncSql.includes("inbound_lock_reason") && syncSql.includes("PARTNER_MODERATION"), "event_notion_sync inbound lock signature is incomplete");
  }
  assertPartnerNotificationAuditSchema(
    schema,
    ["EVENT_SUBMITTED", "EVENT_CREATED", "EVENT_LINKED_EXISTING", "EVENT_CHANGE_APPROVED", "EVENT_REJECTED"],
    ["EVENT_SUBMITTED", "EVENT_CHANGE_SUBMITTED", "EVENT_WITHDRAWN", "EVENT_CREATED", "EVENT_LINKED_EXISTING", "EVENT_CHANGE_APPROVED", "EVENT_REJECTED"],
  );
}

function assertPartnerCommercialSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_commercial_agreements")?.type === "table", "Missing partner_commercial_agreements table");
  invariant(names.get("partner_entitlements")?.type === "table", "Missing partner_entitlements table");
  for (const index of PARTNER_COMMERCIAL_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner commercial index: ${index}`);

  for (const uniqueIndex of [
    "partner_commercial_agreement_interest_active_unique",
    "partner_commercial_promotion_provenance_unique",
    "partner_entitlement_agreement_type_unique",
    "partner_entitlement_current_resource_type_unique",
  ]) {
    invariant(/CREATE\s+UNIQUE\s+INDEX/i.test(String(names.get(uniqueIndex)?.sql ?? "")), `Partner commercial unique constraint is missing: ${uniqueIndex}`);
  }
  const agreementUniqueSql = String(names.get("partner_commercial_agreement_interest_active_unique")?.sql ?? "");
  const currentEntitlementSql = String(names.get("partner_entitlement_current_resource_type_unique")?.sql ?? "");
  const promotionSql = String(names.get("partner_commercial_promotion_provenance_unique")?.sql ?? "");
  invariant(agreementUniqueSql.includes("CANCELLED"), "Commercial agreement active-interest partial unique constraint is incomplete");
  invariant(currentEntitlementSql.includes("SCHEDULED") && currentEntitlementSql.includes("ACTIVE") && currentEntitlementSql.includes("PAUSED"), "Current entitlement partial unique constraint is incomplete");
  invariant(promotionSql.includes("provenance") && promotionSql.includes("partner-agreement:"), "Promotion provenance unique constraint is incomplete");

  assertPartnerNotificationAuditSchema(
    schema,
    ["COMMERCIAL_OFFER_CREATED", "COMMERCIAL_AGREEMENT_UPDATED", "PAYMENT_MARKED_PAID", "ENTITLEMENT_ACTIVATED", "ENTITLEMENT_EXPIRING", "ENTITLEMENT_EXPIRED"],
    ["COMMERCIAL_AGREEMENT_CREATED", "COMMERCIAL_AGREEMENT_UPDATED", "COMMERCIAL_PAYMENT_MARKED_PAID", "ENTITLEMENT_ACTIVATED", "ENTITLEMENT_PAUSED", "ENTITLEMENT_CANCELLED", "ENTITLEMENT_EXPIRED", "COMMERCIAL_PROMOTION_LINKED", "COMMERCIAL_CAMPAIGN_LINKED"],
  );
}

function assertPartnerContactProfileSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_account_profiles")?.type === "table", "Missing partner_account_profiles table");
  for (const index of PARTNER_CONTACT_PROFILE_INDEXES) invariant(names.get(index)?.type === "index", `Missing partner contact profile index: ${index}`);

  const profileSql = String(names.get("partner_account_profiles")?.sql ?? "");
  invariant(profileSql.includes("contact_name_ciphertext"), "partner_account_profiles.contact_name_ciphertext is missing");
  invariant(profileSql.includes("phone_ciphertext"), "partner_account_profiles.phone_ciphertext is missing");
  invariant(profileSql.includes("relationship_ciphertext"), "partner_account_profiles.relationship_ciphertext is missing");
  invariant(profileSql.includes("completed_at"), "partner_account_profiles.completed_at is missing");
  invariant(profileSql.includes("REFERENCES `partner_accounts`"), "partner_account_profiles account foreign key is missing");

  assertPartnerNotificationAuditSchema(
    schema,
    [],
    ["CONTACT_PROFILE_COMPLETED", "CONTACT_PROFILE_UPDATED"],
  );
}

function assertRequiredColumns(columns, tableName, requiredColumns) {
  const names = new Set(columns.map((column) => String(column.name)));
  for (const column of requiredColumns) {
    invariant(names.has(column), `${tableName}.${column} is missing`);
  }
}

function assertPartnerAuthCompatibilitySchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("partner_accounts")?.type === "table", "Missing partner_accounts table");
  invariant(names.get("resource_management_sessions")?.type === "table", "Missing resource_management_sessions table");
  invariant(names.get("resource_access_tokens")?.type === "table", "Missing resource_access_tokens table");
  assertRequiredColumns(schema.partnerAccountColumns, "partner_accounts", [
    "id", "email_ciphertext", "email_hash", "status", "email_verified_at",
    "suspended_at", "deactivated_at", "created_at", "updated_at",
  ]);
  assertRequiredColumns(schema.partnerSessionColumns, "resource_management_sessions", [
    "id", "resource_type", "subject_id", "session_hash", "permissions_json",
    "expires_at", "created_at", "last_used_at", "revoked_at",
  ]);
  assertRequiredColumns(schema.partnerAccessTokenColumns, "resource_access_tokens", [
    "id", "resource_type", "subject_id", "purpose", "token_hash",
    "expires_at", "used_at", "revoked_at", "created_at",
  ]);
  for (const index of ["resource_access_tokens_hash_unique", "resource_access_tokens_subject_purpose_idx"]) {
    invariant(names.get(index)?.type === "index", `Missing reset-token storage index: ${index}`);
  }
  invariant(
    /CREATE\s+UNIQUE\s+INDEX/i.test(String(names.get("resource_access_tokens_hash_unique")?.sql ?? "")),
    "resource_access_tokens token-hash uniqueness contract is missing",
  );
  assertPartnerContactProfileSchema(schema);
}

function assertPartnerMultimethodAuthSchema(schema) {
  const names = objectMap(schema.objects);
  assertPartnerAuthCompatibilitySchema(schema);
  for (const table of PARTNER_MULTIMETHOD_AUTH_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing Partner H3 auth table: ${table}`);
  }
  for (const index of PARTNER_MULTIMETHOD_AUTH_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing Partner H3 auth index: ${index}`);
    invariant(/CREATE\s+UNIQUE\s+INDEX/i.test(String(names.get(index)?.sql ?? "")), `Partner H3 auth unique constraint is missing: ${index}`);
  }

  assertRequiredColumns(schema.partnerPasswordCredentialColumns, "partner_password_credentials", [
    "account_id", "password_hash", "hash_version", "created_at", "updated_at",
  ]);
  assertRequiredColumns(schema.partnerAuthIdentityColumns, "partner_auth_identities", [
    "id", "account_id", "provider", "provider_subject", "linked_at", "created_at", "updated_at",
  ]);

  const passwordAccount = schema.partnerPasswordCredentialColumns.find((column) => String(column.name) === "account_id");
  invariant(Number(passwordAccount?.pk ?? 0) === 1, "partner_password_credentials account_id primary-key uniqueness is missing");
  const identityId = schema.partnerAuthIdentityColumns.find((column) => String(column.name) === "id");
  invariant(Number(identityId?.pk ?? 0) === 1, "partner_auth_identities id primary key is missing");

  const passwordSql = String(names.get("partner_password_credentials")?.sql ?? "");
  const identitySql = String(names.get("partner_auth_identities")?.sql ?? "");
  invariant(passwordSql.includes("CHECK (`hash_version` = 1)"), "partner_password_credentials hash_version CHECK is missing");
  invariant(identitySql.includes("CHECK (`provider` IN ('GOOGLE'))"), "partner_auth_identities provider CHECK is missing");

  const passwordFk = schema.partnerPasswordCredentialForeignKeys.find((fk) =>
    String(fk.from) === "account_id" && String(fk.table) === "partner_accounts" && String(fk.to) === "id");
  invariant(passwordFk && String(passwordFk.on_delete).toUpperCase() === "RESTRICT", "partner_password_credentials account foreign key is missing or unsafe");
  const identityFk = schema.partnerAuthIdentityForeignKeys.find((fk) =>
    String(fk.from) === "account_id" && String(fk.table) === "partner_accounts" && String(fk.to) === "id");
  invariant(identityFk && String(identityFk.on_delete).toUpperCase() === "RESTRICT", "partner_auth_identities account foreign key is missing or unsafe");

  assertPartnerNotificationAuditSchema(
    schema,
    ["AUTH_MAGIC_LINK", "PASSWORD_RESET"],
    ["CONTACT_PROFILE_COMPLETED", "CONTACT_PROFILE_UPDATED", "PASSWORD_SET", "PASSWORD_CHANGED", "PASSWORD_RESET_COMPLETED", "GOOGLE_IDENTITY_LINKED"],
  );
}

function assertAdminNotificationPrerequisites(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("admin_push_subscriptions")?.type === "table", "Missing admin_push_subscriptions table for universal admin notifications");
}

function assertAdminUniversalNotificationsSchema(schema) {
  const names = objectMap(schema.objects);
  assertAdminNotificationPrerequisites(schema);
  for (const table of ADMIN_NOTIFICATION_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing admin notification table: ${table}`);
  }
  for (const index of ADMIN_NOTIFICATION_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing admin notification index: ${index}`);
  }
  for (const uniqueIndex of [
    "admin_notification_events_dedupe_unique",
    "admin_push_event_deliveries_event_subscription_unique",
  ]) {
    invariant(/CREATE\s+UNIQUE\s+INDEX/i.test(String(names.get(uniqueIndex)?.sql ?? "")), `Admin notification unique constraint is missing: ${uniqueIndex}`);
  }

  const runtimeSql = String(names.get("admin_notification_runtime")?.sql ?? "");
  const eventsSql = String(names.get("admin_notification_events")?.sql ?? "");
  const deliveriesSql = String(names.get("admin_push_event_deliveries")?.sql ?? "");
  invariant(runtimeSql.includes("rollout_started_at"), "admin_notification_runtime rollout watermark is missing");
  invariant(eventsSql.includes("dedupe_key") && eventsSql.includes("/admin/%"), "admin_notification_events safety signature is incomplete");
  invariant(deliveriesSql.includes("admin_notification_events") && deliveriesSql.includes("admin_push_subscriptions"), "admin_push_event_deliveries foreign-key signature is incomplete");
}

/** Validate the actual 0116 SQL signature, not merely names that could mask a partial migration. */
export function assertAdminAutomationPushSchema(schema) {
  const names = objectMap(schema.objects);
  const categoryColumn = (schema.adminPushSubscriptionColumns ?? [])
    .find((column) => String(column.name) === "categories_json");
  invariant(categoryColumn, "Missing admin_push_subscriptions.categories_json (0116 ledger/schema drift)");
  invariant(String(categoryColumn.type).toUpperCase() === "TEXT", "0116 categories_json type must be TEXT");
  invariant(Number(categoryColumn.notnull) === 1, "0116 categories_json must be NOT NULL");
  invariant(
    String(categoryColumn.dflt_value) === `'${ADMIN_AUTOMATION_PUSH_DEFAULT_CATEGORIES}'`,
    "0116 categories_json default differs from migration SQL",
  );

  const receipts = names.get("admin_notification_read_receipts");
  invariant(receipts?.type === "table", "Missing admin_notification_read_receipts table (0116 ledger/schema drift)");
  const fields = new Map((schema.adminNotificationReadReceiptColumns ?? []).map((column) => [String(column.name), column]));
  for (const [name, type, primaryKeyOrder] of [
    ["event_id", "INTEGER", 1],
    ["admin_email", "TEXT", 2],
    ["read_at", "TEXT", 0],
  ]) {
    const column = fields.get(name);
    invariant(column && String(column.type).toUpperCase() === type
      && Number(column.notnull) === 1 && Number(column.pk) === primaryKeyOrder,
    `0116 receipt column/primary key mismatch: ${name}`);
  }
  invariant(fields.size === 3, "0116 receipt table has unexpected columns");
  const receiptSql = String(receipts.sql ?? "").replace(/["`]/g, "").replace(/\s+/g, " ");
  invariant(
    /PRIMARY KEY\s*\(\s*event_id\s*,\s*admin_email\s*\)/i.test(receiptSql),
    "0116 receipt composite primary key is missing",
  );
  invariant(
    /event_id\s+INTEGER\s+NOT NULL\s+REFERENCES\s+admin_notification_events\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i.test(receiptSql),
    "0116 receipt event foreign-key declaration is missing",
  );
  invariant(
    (schema.adminNotificationReadReceiptForeignKeys ?? []).some((fk) =>
      String(fk.table) === "admin_notification_events"
      && String(fk.from) === "event_id"
      && String(fk.to) === "id"
      && String(fk.on_delete).toUpperCase() === "CASCADE"),
    "0116 receipt foreign-key metadata is missing",
  );

  for (const [index, table, columns] of [
    ["admin_notification_read_receipts_admin_idx", "admin_notification_read_receipts", ["admin_email", "read_at"]],
    ["admin_notification_events_automation_history_idx", "admin_notification_events", ["source_type", "actor_type", "id"]],
  ]) {
    const row = names.get(index);
    invariant(row?.type === "index" && String(row.tbl_name) === table, `Missing or invalid 0116 index: ${index}`);
    const indexSql = String(row.sql ?? "").replace(/["`]/g, "").replace(/\s+/g, " ");
    const expected = new RegExp(`\\bON\\s+${table}\\s*\\(\\s*${columns.join("\\s*,\\s*")}\\s*\\)`, "i");
    invariant(expected.test(indexSql), `0116 index columns do not match migration SQL: ${index}`);
  }
}

function assertPartnerMediaPrerequisites(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("moderation_submissions")?.type === "table", "Missing moderation_submissions table for Partner Media");
  invariant(names.get("media_assets")?.type === "table", "Missing media_assets table for Partner Media");
}

function assertPartnerMediaSchema(schema) {
  const names = objectMap(schema.objects);
  assertPartnerMediaPrerequisites(schema);
  assertRequiredColumns(schema.moderationSubmissionColumns, "moderation_submissions", ["media_asset_id"]);
  for (const index of PARTNER_MEDIA_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing Partner Media index: ${index}`);
    invariant(/CREATE\s+UNIQUE\s+INDEX/i.test(String(names.get(index)?.sql ?? "")), `Partner Media unique constraint is missing: ${index}`);
  }
  for (const trigger of PARTNER_MEDIA_TRIGGERS) {
    invariant(names.get(trigger)?.type === "trigger", `Missing Partner Media trigger: ${trigger}`);
  }

  const submitterGuardSql = String(names.get("moderation_partner_media_submitter_guard")?.sql ?? "");
  const guardSql = String(names.get("moderation_partner_media_attach_guard")?.sql ?? "");
  const stateSql = String(names.get("moderation_partner_media_attach_state")?.sql ?? "");
  invariant(
    submitterGuardSql.includes("PARTNER_ACCOUNT") && submitterGuardSql.includes("partner media requires Partner submission"),
    "Partner Media submitter guard signature is incomplete",
  );
  invariant(
    guardSql.includes("PARTNER_ACCOUNT")
      && guardSql.includes("PENDING")
      && guardSql.includes("PARTNER_PROFILE_CREATE")
      && guardSql.includes("PARTNER_PROFILE_UPDATE")
      && guardSql.includes("PARTNER_EVENT_CREATE")
      && guardSql.includes("PARTNER_EVENT_UPDATE")
      && guardSql.includes("invalid partner media attachment"),
    "Partner Media attach guard signature is incomplete",
  );
  invariant(stateSql.includes("ATTACHED"), "Partner Media attach-state trigger signature is incomplete");
  const mediaFk = schema.moderationSubmissionForeignKeys.find((fk) =>
    String(fk.from) === "media_asset_id" && String(fk.table) === "media_assets" && String(fk.to) === "id");
  invariant(mediaFk && String(mediaFk.on_delete).toUpperCase() === "RESTRICT", "moderation_submissions.media_asset_id foreign key is missing or unsafe");
}

function assertAutomationEntityResolutionPrerequisites(schema) {
  const names = objectMap(schema.objects);
  for (const table of ["automation_sources", "automation_observations", "automation_findings"]) {
    invariant(names.get(table)?.type === "table", `Missing automation entity-resolution prerequisite: ${table}`);
  }
}

function assertAutomationEntityResolutionSchema(schema) {
  const names = objectMap(schema.objects);
  assertAutomationEntityResolutionPrerequisites(schema);
  for (const table of AUTOMATION_ENTITY_RESOLUTION_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing automation entity-resolution table: ${table}`);
  }
  for (const index of AUTOMATION_ENTITY_RESOLUTION_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing automation entity-resolution index: ${index}`);
  }
  const clusterSql = String(names.get("automation_entity_clusters")?.sql ?? "");
  const evidenceSql = String(names.get("automation_field_evidence")?.sql ?? "");
  const conflictSql = String(names.get("automation_field_conflicts")?.sql ?? "");
  invariant(clusterSql.includes("canonical_entity_id"), "automation_entity_clusters canonical linkage is missing");
  invariant(evidenceSql.includes("authority_score") && evidenceSql.includes("is_preferred"), "automation_field_evidence provenance signature is incomplete");
  invariant(conflictSql.includes("OPEN") && conflictSql.includes("RESOLVED"), "automation_field_conflicts lifecycle signature is incomplete");
}

function assertAutomationNonEventFoundationSchema(schema) {
  const names = objectMap(schema.objects);
  for (const table of AUTOMATION_NON_EVENT_FOUNDATION_TABLES) {
    invariant(names.get(table)?.type === "table", `Missing non-event automation foundation table: ${table}`);
  }
  for (const index of AUTOMATION_NON_EVENT_FOUNDATION_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing non-event automation foundation index: ${index}`);
  }
  const clusterSql = String(names.get("automation_entity_clusters")?.sql ?? "");
  const candidateSql = String(names.get("automation_entity_candidate_keys")?.sql ?? "");
  invariant(clusterSql.includes("semantic_kind"), "automation_entity_clusters semantic_kind is missing");
  invariant(clusterSql.includes("PERSON") && clusterSql.includes("FACILITY_OR_SERVICE_PROFILE"), "directory semantic-kind guard signature is incomplete");
  invariant(clusterSql.includes("LEGAL_ORGANIZATION") && clusterSql.includes("FACILITY"), "organization semantic-kind guard signature is incomplete");
  invariant(candidateSql.includes("REGISTRY_ID") && candidateSql.includes("ICO") && candidateSql.includes("DOMAIN"), "automation candidate-key identity signature is incomplete");
}

function assertDirectoryServiceAddressSchema(schema) {
  assertRequiredColumns(schema.columns, "directory_profiles", [
    "postal_code",
    "street",
    "house_number",
    "address_format",
    "service_address_confirmation",
  ]);
  const names = objectMap(schema.objects);
  const directorySql = String(names.get("directory_profiles")?.sql ?? "");
  invariant(directorySql.includes("MUNICIPALITY_NUMBER"), "directory_profiles address_format constraint is incomplete");
  invariant(directorySql.includes("CONFIRMED_SERVICE_LOCATION") && directorySql.includes("LEGACY_UNCONFIRMED"),
    "directory_profiles service-address confirmation constraint is incomplete");
}

function assertDirectoryGeoProviderResultIdSchema(schema) {
  assertRequiredColumns(schema.geoPointColumns, "geo_points", ["provider_result_id"]);
}

function assertGeoGooglePlaceIdentitySchema(schema) {
  assertRequiredColumns(schema.geoPointColumns, "geo_points", [
    "google_place_id",
    "google_place_source_fingerprint",
    "google_place_matched_at",
  ]);
}

function assertAutomationPossibleMatchReviewsSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("automation_entity_match_decisions")?.type === "table", "Missing automation POSSIBLE review decision table");
  invariant(names.get("automation_entity_match_decisions_active_pair_unique")?.type === "index", "Missing active POSSIBLE review decision uniqueness guard");
  invariant(names.get("automation_entity_match_decisions_pair_history_idx")?.type === "index", "Missing POSSIBLE review history index");
}

function assertAutomationCanonicalApplySchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("automation_canonical_apply_operations")?.type === "table", "Missing G5 canonical apply audit table");
  for (const index of AUTOMATION_CANONICAL_APPLY_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing G5 canonical apply index: ${index}`);
  }
  const sql = String(names.get("automation_canonical_apply_operations")?.sql ?? "");
  invariant(sql.includes("review_decision_id") && sql.includes("evidence_fingerprint"), "G5 decision/evidence linkage is incomplete");
  invariant(sql.includes("before_json") && sql.includes("after_json") && sql.includes("provenance_json"), "G5 audit snapshots/provenance are incomplete");
  invariant(sql.includes("SUCCESS") && sql.includes("FAILED"), "G5 apply status audit signature is incomplete");
}

function assertAutomationSearchUsageSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("automation_search_usage")?.type === "table", "Missing automation_search_usage table");
  for (const index of AUTOMATION_SEARCH_USAGE_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing search usage index: ${index}`);
  }
  const sql = String(names.get("automation_search_usage")?.sql ?? "");
  for (const column of [
    "operation_key", "discovery_run_id", "provider_key", "root_id", "entity_type",
    "query_fingerprint", "day_bucket", "request_count", "result_count",
    "new_unique_candidate_count", "duplicate_candidate_count", "status", "created_at", "finalized_at",
  ]) {
    invariant(sql.includes(column), `automation_search_usage.${column} is missing`);
  }
}

function assertAutomationSourceProviderUsageSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(
    names.get("automation_source_provider_usage")?.type === "table",
    "Missing automation_source_provider_usage table",
  );
  for (const index of AUTOMATION_SOURCE_PROVIDER_USAGE_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing source provider usage index: ${index}`);
  }
  const sql = String(names.get("automation_source_provider_usage")?.sql ?? "");
  for (const column of [
    "operation_key", "source_id", "run_id", "provider_key", "operation", "day_bucket",
    "request_count", "result_count", "accepted_count", "scope_rejected_count", "status",
    "created_at", "finalized_at",
  ]) {
    invariant(sql.includes(column), `automation_source_provider_usage.${column} is missing`);
  }
  invariant(sql.includes("'CRAWL','EXTRACT'"), "source provider operation constraint is incomplete");
  invariant(sql.includes("'BUDGET_EXHAUSTED'"), "source provider status constraint is incomplete");
}

export function assertAutomationSourceProviderDiagnosticsSchema(schema) {
  const names = objectMap(schema.objects);
  const sql = String(names.get("automation_source_provider_usage")?.sql ?? "");
  for (const column of AUTOMATION_SOURCE_PROVIDER_DIAGNOSTIC_COLUMNS) {
    invariant(sql.includes(column), `automation_source_provider_usage.${column} is missing`);
  }
}

export function assertAutomationSourceProviderTransportPhaseSchema(schema) {
  const names = objectMap(schema.objects);
  const sql = String(names.get("automation_source_provider_usage")?.sql ?? "");
  for (const column of AUTOMATION_SOURCE_PROVIDER_TRANSPORT_PHASE_COLUMNS) {
    invariant(sql.includes(column), `automation_source_provider_usage.${column} is missing`);
  }
}

export function assertAutomationGovernanceSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("automation_governance_reviews")?.type === "table", "Missing automation_governance_reviews table");
  invariant(names.get("automation_governance_review_history")?.type === "table", "Missing automation_governance_review_history table");
  for (const index of AUTOMATION_GOVERNANCE_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing governance index: ${index}`);
  }
  invariant(names.get("automation_governance_reviews_history_insert")?.type === "trigger", "Missing governance history insert trigger");
  invariant(names.get("automation_governance_reviews_history_update")?.type === "trigger", "Missing governance history update trigger");
  invariant(names.get("automation_governance_review_history_no_update")?.type === "trigger", "Missing governance immutable update trigger");
  invariant(names.get("automation_governance_review_history_no_delete")?.type === "trigger", "Missing governance immutable delete trigger");
  const reviewSql = String(names.get("automation_governance_reviews")?.sql ?? "");
  for (const column of [
    "subject_type","subject_id","access_status","robots_status","terms_status","recurring_status","retention_status",
    "retain_url","retain_title","retain_snippet","retain_metadata","retention_days","min_cadence_minutes",
    "max_requests_per_day","manual_only","path_scope","restrictions_note","terms_url","privacy_url","robots_url",
    "evidence_url","reviewed_at","reviewed_by","rationale","expires_at","review_due_at","created_at","updated_at",
  ]) invariant(reviewSql.includes(column), `automation_governance_reviews.${column} is missing`);
}

function assertAutomationDiscoveryEvidenceSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(
    names.get("automation_source_candidate_evidence")?.type === "table",
    "Missing automation_source_candidate_evidence table",
  );
  for (const index of AUTOMATION_DISCOVERY_EVIDENCE_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing discovery evidence index: ${index}`);
  }
  const tableSql = String(names.get("automation_source_candidate_evidence")?.sql ?? "");
  for (const column of [
    "candidate_id", "root_id", "discovery_run_id", "discovery_type", "discovery_context",
    "discovery_context_key", "result_rank", "title", "snippet", "external_id", "metadata_json",
    "first_seen_at", "last_seen_at", "created_at", "updated_at",
  ]) {
    invariant(tableSql.includes(column), `automation_source_candidate_evidence.${column} is missing`);
  }
  const uniqueSql = String(names.get("automation_source_candidate_evidence_identity_unique")?.sql ?? "");
  invariant(
    /CREATE\s+UNIQUE\s+INDEX/i.test(uniqueSql)
      && uniqueSql.includes("candidate_id")
      && uniqueSql.includes("root_id")
      && uniqueSql.includes("discovery_context_key"),
    "Discovery evidence identity contract is incomplete",
  );
}

function assertArticleTopicSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("article_topics")?.type === "table", "Missing article_topics table");
  invariant(names.get("article_topic_assignments")?.type === "table", "Missing article_topic_assignments table");
  for (const index of [
    "article_topics_slug_unique",
    "article_topics_normalized_key_unique",
    "article_topics_active_label_idx",
    "article_topic_assignments_article_idx",
    "article_topic_assignments_topic_idx",
  ]) invariant(names.get(index)?.type === "index", `Missing article topic index: ${index}`);
  const assignmentsSql = String(names.get("article_topic_assignments")?.sql ?? "");
  invariant(assignmentsSql.includes("PRIMARY KEY (article_id, topic_id)"), "Article topic assignment primary key is missing");
  invariant(assignmentsSql.includes("REFERENCES managed_articles(id) ON DELETE CASCADE"), "Article topic article FK is incomplete");
  invariant(assignmentsSql.includes("REFERENCES article_topics(id) ON DELETE CASCADE"), "Article topic topic FK is incomplete");
}

function assertArticlePopularitySchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("article_read_hourly")?.type === "table", "Missing article_read_hourly table");
  invariant(names.get("article_read_hourly_bucket_idx")?.type === "index", "Missing article_read_hourly bucket index");
  const tableSql = String(names.get("article_read_hourly")?.sql ?? "");
  invariant(tableSql.includes("PRIMARY KEY (article_id, bucket_hour)"), "Article popularity primary key is missing");
  invariant(tableSql.includes("REFERENCES managed_articles(id) ON DELETE CASCADE"), "Article popularity article FK is incomplete");
  invariant(tableSql.includes("CHECK (qualified_reads >= 0)"), "Article popularity non-negative read constraint is missing");
}

function assertSectionVisualSchema(schema) {
  const names = objectMap(schema.objects);
  invariant(names.get("section_visuals")?.type === "table", "Missing section_visuals table");
  invariant(names.get("section_visuals_section_idx")?.type === "index", "Missing section visuals section index");
  const tableSql = String(names.get("section_visuals")?.sql ?? "");
  invariant(tableSql.includes("visual_key TEXT PRIMARY KEY NOT NULL"), "Section visual primary key is missing");
  invariant(tableSql.includes("desktop_x >= 0 AND desktop_x <= 1"), "Section visual desktop X bounds are missing");
  invariant(tableSql.includes("desktop_y >= 0 AND desktop_y <= 1"), "Section visual desktop Y bounds are missing");
  invariant(tableSql.includes("desktop_zoom >= 1 AND desktop_zoom <= 3"), "Section visual desktop zoom bounds are missing");
  invariant(tableSql.includes("mobile_x >= 0 AND mobile_x <= 1"), "Section visual mobile X bounds are missing");
  invariant(tableSql.includes("mobile_y >= 0 AND mobile_y <= 1"), "Section visual mobile Y bounds are missing");
  invariant(tableSql.includes("mobile_zoom >= 1 AND mobile_zoom <= 3"), "Section visual mobile zoom bounds are missing");
}

function assertSectionHeroConfigSchema(schema) {
  const columns = schema.portalSectionSettingsColumns ?? [];
  invariant(columns.some((column) => String(column.name) === "hero_config_json"), "portal_section_settings.hero_config_json is missing");
}

function assertNotionEventsHelpBidirectionalSchema(schema) {
  const names = objectMap(schema.objects);
  const eventColumns = new Set((schema.eventNotionSyncColumns ?? []).map((column) => String(column.name)));
  invariant(eventColumns.has("psipedia_updated_at"), "event_notion_sync.psipedia_updated_at is missing");
  invariant(names.get("event_notion_sync_psipedia_updated_idx")?.type === "index", "Missing event notion psipedia-updated index");
  invariant(names.get("notion_agenda_sync")?.type === "table", "Missing notion_agenda_sync table");
  invariant(names.get("notion_agenda_sync_last_synced_idx")?.type === "index", "Missing notion agenda last-synced index");
  invariant(names.get("notion_agenda_sync_psipedia_updated_idx")?.type === "index", "Missing notion agenda psipedia-updated index");
  invariant(names.get("notion_agenda_targets")?.type === "table", "Missing notion_agenda_targets table");

  const syncSql = String(names.get("notion_agenda_sync")?.sql ?? "");
  invariant(syncSql.includes("PRIMARY KEY (agenda, notion_page_id)"), "Notion agenda page identity constraint is missing");
  invariant(syncSql.includes("UNIQUE (agenda, entity_id)"), "Notion agenda entity identity constraint is missing");

  const targetSql = String(names.get("notion_agenda_targets")?.sql ?? "");
  invariant(targetSql.includes("agenda TEXT PRIMARY KEY"), "Notion agenda target primary key is missing");
  invariant(targetSql.includes("data_source_id TEXT NOT NULL UNIQUE"), "Notion agenda target data-source uniqueness is missing");
}

export function assertDynamicEntityIdentitySchema(schema) {
  const names = objectMap(schema.objects);
  for (const index of DYNAMIC_ENTITY_IDENTITY_INDEXES) {
    invariant(names.get(index)?.type === "index", `Missing dynamic entity identity index: ${index}`);
  }
}

function assertEventImageDisplaySchema(schema) {
  const columns = schema.managedEventColumns ?? [];
  const column = columns.find(item => String(item.name) === "image_display");
  invariant(column, "managed_events.image_display column is missing");
  invariant(String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 1,
    "managed_events.image_display must be non-null TEXT");
  invariant(String(column.dflt_value).replaceAll("'", "") === "auto", "managed_events.image_display default must be auto");
  const table = objectMap(schema.objects).get("managed_events");
  invariant(String(table?.sql ?? "").includes("image_display IN ('auto', 'cover', 'contain')"),
    "managed_events.image_display allowed modes must be constrained");
}

function assertArticleImagePresentationSchema(schema) {
  const columns = schema.managedArticleColumns ?? [];
  for (const field of ["image_display", "image_focus_x", "image_focus_y"]) {
    invariant(columns.some(column => String(column.name) === field), `managed_articles.${field} missing`);
  }
  const display = columns.find(column => String(column.name) === "image_display");
  invariant(String(display?.dflt_value).replaceAll("'", "") === "auto",
    "managed_articles.image_display must default to auto");
  const sql = String(objectMap(schema.objects).get("managed_articles")?.sql ?? "");
  invariant(sql.includes("image_display IN ('auto', 'cover', 'contain')"), "Missing article image mode constraint");
  for (const name of ["image_focus_x", "image_focus_y"]) {
    invariant(sql.includes(`${name} BETWEEN 0 AND 100`), `Missing ${name} range constraint`);
  }
}

function assertArticleImageDisplayConfigSchema(schema) {
  const columns = schema.managedArticleColumns ?? [];
  for (const name of ["thumbnail_display_json", "detail_display_json"]) {
    const field = columns.find(column => String(column.name) === name);
    invariant(field, `managed_articles.${name} missing`);
    invariant(String(field.type).toUpperCase() === "TEXT" && Number(field.notnull) === 0,
      `managed_articles.${name} must be nullable TEXT`);
  }
}

export function assertEntityImageDisplaySchema(schema) {
  for (const [tableName, columnsKey] of ENTITY_IMAGE_DISPLAY_SCHEMA_TABLES) {
    const columns = schema[columnsKey] ?? [];
    for (const fieldName of ENTITY_IMAGE_DISPLAY_FIELDS) {
      const column = columns.find(item => String(item.name) === fieldName);
      invariant(column, `${tableName}.${fieldName} missing`);
      invariant(String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 0,
        `${tableName}.${fieldName} must be nullable TEXT`);
    }
  }
}


const ROLLOUT_ADDRESS_FIELDS = Object.freeze({
  managed_events: ["district", "postal_code", "street", "house_number", "address_format"],
  organization_locations: ["postal_code", "street", "house_number", "address_format"],
});
const ROLLOUT_TABLES = Object.freeze([
  ["managed_events", "managedEventColumns"],
  ["organization_locations", "organizationLocationColumns"],
]);

function requireTextColumn(columns, table, name, { primaryKey = false, defaultValue = null } = {}) {
  const column = (columns ?? []).find(row => String(row.name) === name);
  invariant(column, `${table}.${name} missing`);
  invariant(String(column.type).toUpperCase() === "TEXT" && Number(column.notnull) === 1,
    `${table}.${name} must be TEXT NOT NULL`);
  if (primaryKey) invariant(Number(column.pk) === 1, `${table}.${name} must be primary key`);
  else invariant(Number(column.pk) === 0, `${table}.${name} must not be primary key`);
  if (defaultValue !== null) {
    invariant(String(column.dflt_value ?? "").replace(/\s+/g, "") === defaultValue,
      `${table}.${name} has invalid default`);
  }
}

function assertTimestampDefault(columns, table) {
  const field = columns.find(row => String(row.name) === "created_at" || String(row.name) === "updated_at");
  invariant(/strftime\s*\(\s*'%Y-%m-%dT%H:%M:%fZ'\s*,\s*'now'\s*\)/i.test(String(field?.dflt_value ?? "")),
    `${table} timestamp default must be canonical UTC strftime`);
}

export function assertStructuredAddressSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  for (const [table, key] of ROLLOUT_TABLES) {
    invariant(objects.get(table)?.type === "table", `Missing ${table} table`);
    const columns = schema[key] ?? [];
    for (const name of ROLLOUT_ADDRESS_FIELDS[table]) {
      requireTextColumn(columns, table, name, { defaultValue: "''" });
    }
    const sql = String(objects.get(table).sql ?? "").replace(/\s+/g, " ");
    const check = new RegExp(
      `CONSTRAINT\\s+${table}_address_format_check\\s+CHECK\\s*\\(\\s*address_format\\s+IN\\s*\\(\\s*''\\s*,\\s*'STREET'\\s*,\\s*'MUNICIPALITY_NUMBER'\\s*\\)\\s*\\)`, "i");
    invariant(check.test(sql), `${table} address_format CHECK constraint mismatch`);
  }
}

export function assertGeminiNotionReviewLocksSchema(schema) {
  const table = objectMap(schema.objects ?? []).get("gemini_notion_review_locks");
  invariant(table?.type === "table", "Missing gemini_notion_review_locks table");
  const columns = schema.geminiNotionReviewLockColumns ?? [];
  invariant(columns.length === 3, "gemini_notion_review_locks must have exactly three columns");
  requireTextColumn(columns, "gemini_notion_review_locks", "notion_page_id", { primaryKey: true });
  requireTextColumn(columns, "gemini_notion_review_locks", "owner");
  requireTextColumn(columns, "gemini_notion_review_locks", "created_at");
  assertTimestampDefault(columns, "gemini_notion_review_locks");
}

export function assertGeminiCategoryPromptsSchema(schema) {
  const table = objectMap(schema.objects ?? []).get("gemini_category_prompts");
  invariant(table?.type === "table", "Missing gemini_category_prompts table");
  const columns = schema.geminiCategoryPromptColumns ?? [];
  invariant(columns.length === 3, "gemini_category_prompts must have exactly three columns");
  requireTextColumn(columns, "gemini_category_prompts", "stable_key", { primaryKey: true });
  requireTextColumn(columns, "gemini_category_prompts", "user_prompt");
  requireTextColumn(columns, "gemini_category_prompts", "updated_at");
  assertTimestampDefault(columns, "gemini_category_prompts");
  const sql = String(table.sql ?? "");
  invariant(/CHECK\s*\(\s*length\s*\(\s*trim\s*\(\s*user_prompt\s*\)\s*\)\s*BETWEEN\s+40\s+AND\s+6000\s*\)/i.test(sql),
    "gemini_category_prompts user_prompt CHECK (length(trim(...)) BETWEEN 40 AND 6000) missing");
}

export function assertGeminiNotionCreatedPagesSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("gemini_notion_created_pages");
  invariant(table?.type === "table", "Missing 0127 Gemini Notion receipt table");
  const sql = String(table.sql ?? "");
  for (const clause of [
    "notion_page_id TEXT PRIMARY KEY NOT NULL",
    "CHECK (length(notion_page_id) = 36)",
    "job_id INTEGER NOT NULL REFERENCES gemini_manual_background_jobs(id)",
    "stable_key TEXT NOT NULL",
    "notion_data_source_id TEXT NOT NULL",
    "import_agenda TEXT NOT NULL CHECK",
    "'directory','events','organizations','adoptions','help-cases','lost-found'",
    "canonical_entity_id INTEGER",
    "registered_at TEXT NOT NULL DEFAULT",
    "imported_at TEXT",
    "canonical_entity_id IS NULL AND imported_at IS NULL",
    "canonical_entity_id > 0 AND imported_at IS NOT NULL",
    "UNIQUE (import_agenda, canonical_entity_id)",
  ]) invariant(sql.includes(clause), "0127 receipt schema drift: " + clause);
  const indexes = [
    ["idx_gemini_notion_created_pages_job", "ON gemini_notion_created_pages(job_id, stable_key)"],
    ["idx_gemini_notion_created_pages_pending", "ON gemini_notion_created_pages(import_agenda, stable_key, registered_at)"],
  ];
  for (const [name, definition] of indexes) {
    const index = objects.get(name);
    invariant(index?.type === "index" && index.tbl_name === "gemini_notion_created_pages"
      && String(index.sql ?? "").includes(definition), "0127 receipt index missing or changed: " + name);
  }
  invariant(String(objects.get("idx_gemini_notion_created_pages_pending")?.sql ?? "").includes("WHERE imported_at IS NULL"),
    "0127 pending receipt partial-index predicate missing");
}

export function assertGeminiSchedulerWeeklyDaySchema(schema) {
  const table = objectMap(schema.objects ?? []).get("gemini_automation_settings");
  invariant(table?.type === "table", "Missing gemini_automation_settings table");
  const columns = schema.geminiAutomationSettingsColumns ?? [];
  const weekly = columns.filter(column => String(column.name) === "weekly_day");
  invariant(weekly.length === 1, "gemini_automation_settings.weekly_day must exist exactly once");
  const column = weekly[0];
  invariant(String(column.type).toUpperCase() === "INTEGER", "weekly_day must be INTEGER");
  invariant(Number(column.notnull) === 0 && Number(column.pk) === 0 && column.dflt_value == null,
    "weekly_day must be nullable, without a default or primary key");
  const sql = String(table.sql ?? "");
  invariant(/\bweekly_day\s+INTEGER\s+CHECK\s*\(\s*weekly_day\s+IS\s+NULL\s+OR\s+weekly_day\s+BETWEEN\s+1\s+AND\s+7\s*\)/i.test(sql),
    "weekly_day must enforce CHECK (weekly_day IS NULL OR weekly_day BETWEEN 1 AND 7)");
}

export function assertFacebookImagePostsSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("facebook_image_posts");
  invariant(table?.type === "table", "Missing 0128 Facebook image posts table");
  const sql = String(table.sql ?? "");
  for (const clause of [
    "id TEXT PRIMARY KEY NOT NULL", "title TEXT NOT NULL",
    "image_url TEXT NOT NULL DEFAULT ''", "image_key TEXT NOT NULL DEFAULT ''",
    "caption TEXT NOT NULL DEFAULT ''", "scheduled_at TEXT",
    "time_zone TEXT NOT NULL DEFAULT 'Europe/Bratislava'",
    "CHECK (time_zone='Europe/Bratislava')",
    "status TEXT NOT NULL DEFAULT 'draft'",
    "CHECK (status IN ('draft','scheduled','published'))",
    "version INTEGER NOT NULL DEFAULT 1", "CHECK (version>=1)",
    "approval_status TEXT NOT NULL DEFAULT 'UNREVIEWED'",
    "approved_at TEXT", "approved_by TEXT", "facebook_post_id TEXT",
    "published_at TEXT", "notion_page_id TEXT", "sync_hash TEXT",
    "created_at TEXT NOT NULL", "updated_at TEXT NOT NULL",
    "created_by TEXT NOT NULL", "updated_by TEXT NOT NULL",
    "CHECK ((image_url='' AND image_key='') OR (image_key<>'' AND image_url='/media/' || image_key))",
    "CHECK (status<>'scheduled' OR (scheduled_at IS NOT NULL AND image_key<>''))",
  ]) invariant(sql.includes(clause), "0128 Facebook image table schema drift: " + clause);
  for (const [name, definition] of [
    ["facebook_image_posts_schedule_idx", "CREATE INDEX facebook_image_posts_schedule_idx ON facebook_image_posts(status,scheduled_at,id)"],
    ["facebook_image_posts_updated_idx", "CREATE INDEX facebook_image_posts_updated_idx ON facebook_image_posts(updated_at,id)"],
    ["facebook_image_posts_notion_idx", "CREATE UNIQUE INDEX facebook_image_posts_notion_idx ON facebook_image_posts(notion_page_id) WHERE notion_page_id IS NOT NULL"],
  ]) {
    const idx = objects.get(name);
    invariant(idx?.type === "index" && idx.tbl_name === "facebook_image_posts"
      && String(idx.sql ?? "").includes(definition), "0128 Facebook image index schema drift: " + name);
  }
}

/** Exact prepared 0130 schema contract: settings are disabled by default, attempts have
 * single-claim identity/FK/index, and no provider credentials are persisted. */
export function assertFacebookImagePublisherSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const settings = objects.get("facebook_image_publisher_settings");
  const attempts = objects.get("facebook_image_publish_attempts");
  invariant(settings?.type === "table" && attempts?.type === "table", "Missing 0130 Facebook publisher tables");
  const settingsSql = String(settings.sql ?? "");
  const attemptsSql = String(attempts.sql ?? "");
  for (const clause of [
    "id INTEGER PRIMARY KEY NOT NULL CHECK (id=1)",
    "enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1))",
    "updated_at TEXT NOT NULL",
    "updated_by TEXT NOT NULL",
  ]) invariant(settingsSql.includes(clause), "0130 Facebook settings schema drift: " + clause);
  for (const clause of [
    "post_id TEXT PRIMARY KEY NOT NULL REFERENCES facebook_image_posts(id) ON DELETE RESTRICT",
    "snapshot_version INTEGER NOT NULL CHECK (snapshot_version>=1)",
    "state TEXT NOT NULL DEFAULT 'SENDING' CHECK (state IN ('SENDING','PUBLISHED','UNCERTAIN'))",
    "remote_id TEXT", "started_at TEXT NOT NULL", "completed_at TEXT", "error_code TEXT",
    "CHECK ((state='PUBLISHED' AND remote_id IS NOT NULL AND completed_at IS NOT NULL)",
    "OR (state<>'PUBLISHED' AND remote_id IS NULL))",
  ]) invariant(attemptsSql.includes(clause), "0130 Facebook attempt schema drift: " + clause);
  const idx = objects.get("facebook_image_publish_attempts_state_idx");
  invariant(idx?.type === "index" && idx.tbl_name === "facebook_image_publish_attempts" &&
    String(idx.sql ?? "").includes("CREATE INDEX facebook_image_publish_attempts_state_idx ON facebook_image_publish_attempts(state,started_at)"),
    "0130 Facebook attempt state index drift");
  invariant(!/FB_PAGE_ACCESS_TOKEN|FB_PAGE_ID|ACCESS_TOKEN/i.test(settingsSql + attemptsSql),
    "0130 must not store Meta credentials in D1");
}


/** Exact 0131 postflight: two nullable text tombstones and the matching index.
 * A partial/manual ALTER before migration is a hard preflight failure. */
export function assertFacebookImageTrashSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const posts = objects.get("facebook_image_posts");
  invariant(posts?.type === "table", "0131 requires facebook_image_posts table");
  const cols = schema.facebookImagePostColumns ?? [];
  for (const name of ["deleted_at", "deleted_by"]) {
    const matches = cols.filter(col => String(col.name) === name);
    invariant(matches.length === 1, "0131 missing or duplicated column: " + name);
    const col = matches[0];
    invariant(String(col.type).toUpperCase() === "TEXT" &&
      Number(col.notnull) === 0 && Number(col.pk) === 0 && col.dflt_value == null,
      "0131 column must be nullable TEXT without default: " + name);
  }
  const index = objects.get("facebook_image_posts_trash_idx");
  invariant(index?.type === "index" && index.tbl_name === "facebook_image_posts" &&
    /^CREATE INDEX facebook_image_posts_trash_idx\s+ON facebook_image_posts\(deleted_at,\s*updated_at DESC,\s*id\)$/i.test(String(index.sql ?? "").trim()),
    "0131 trash index missing or changed");
}

/** 0132 adds independent owner consent to existing image posts and grants nothing by default. */
export function assertFacebookImageDirectConsentSchema(schema) {
  const posts = objectMap(schema.objects ?? []).get("facebook_image_posts");
  invariant(posts?.type === "table", "0132 requires facebook_image_posts table");
  const columns = schema.facebookImagePostColumns ?? [];
  const required = [
    ["direct_publish_consent", "INTEGER", 1, "0"],
    ["direct_consent_at", "TEXT", 0, null],
    ["direct_consent_by", "TEXT", 0, null],
  ];
  for (const [name, type, notnull, defaultValue] of required) {
    const matching = columns.filter(col => String(col.name) === name);
    invariant(matching.length === 1, "0132 missing/duplicated column: " + name);
    const col = matching[0];
    invariant(String(col.type).toUpperCase() === type && Number(col.notnull) === notnull
      && Number(col.pk) === 0 && (col.dflt_value == null ? null : String(col.dflt_value)) === defaultValue,
      "0132 invalid column definition: " + name);
  }
  invariant(String(posts.sql ?? "").includes("CHECK (direct_publish_consent IN (0,1))"),
    "0132 owner consent binary CHECK constraint missing");
}

/** 0133 must create exactly the prepared service catalog structures, never rewrite existing profiles. */
export function assertServicesCanonicalAdminSchema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const tables = [
    "service_catalog_admin_options",
    "service_profile_option_choices",
    "service_profile_property_values",
  ];
  for (const name of tables) invariant(objects.get(name)?.type === "table", "0133 missing service table: " + name);
  const optionsSql = String(objects.get(tables[0])?.sql ?? "").replace(/\s+/g, " ").toLowerCase().trim().replace(/;$/, "");
  const selectionsSql = String(objects.get(tables[1])?.sql ?? "").replace(/\s+/g, " ").toLowerCase().trim().replace(/;$/, "");
  const propertiesSql = String(objects.get(tables[2])?.sql ?? "").replace(/\s+/g, " ").toLowerCase().trim().replace(/;$/, "");
  for (const fragment of [
    "id text primary key not null", "normalized_label text not null unique",
    "status text not null default 'draft'",
    "notion_mirror_status text not null default 'pending'",
    "check (json_valid(categories_json)",
    "check (kind in ('service','attribute'))",
    "version integer not null default 1",
  ]) invariant(optionsSql.includes(fragment), "0133 options constraint drift: " + fragment);
  for (const [name, sql] of [[tables[1], selectionsSql], [tables[2], propertiesSql]]) {
    for (const fragment of [
      "profile_id integer not null", "version integer not null default 1",
      "foreign key (profile_id) references directory_profiles(id) on delete cascade",
    ]) invariant(sql.includes(fragment), "0133 " + name + " constraint drift: " + fragment);
  }
  invariant(selectionsSql.includes("choice text not null check (choice in ('yes','no'))"), "0133 yes/no choice constraint missing");
  invariant(selectionsSql.includes("primary key (profile_id,option_id)"), "0133 choice identity missing");
  invariant(propertiesSql.includes("check (json_valid(value_json))"), "0133 property JSON validation missing");
  invariant(propertiesSql.includes("primary key (profile_id,property_id)"), "0133 property identity missing");
  const indexes = new Map([
    ["service_catalog_admin_options_status_idx", "service_catalog_admin_options(status,kind,primary_category,id)"],
    ["service_catalog_admin_options_mirror_idx", "service_catalog_admin_options(notion_mirror_status,id)"],
    ["service_profile_option_choices_option_idx", "service_profile_option_choices(option_id,choice,profile_id)"],
  ]);
  for (const [name, definition] of indexes) {
    const sql = String(objects.get(name)?.sql ?? "").replace(/\s+/g, " ").toLowerCase().trim().replace(/;$/, "");
    invariant(objects.get(name)?.type === "index" && sql === "create index " + name + " on " + definition,
      "0133 missing or changed canonical index: " + name);
  }
}

export function assertRolloutChainSchema(schema, targetMigration) {
  const target = migrationIndex(targetMigration);
  if (target < 123 || target > 133) return;
  if (target >= 124) assertStructuredAddressSchema(schema);
  if (target >= 125) assertGeminiNotionReviewLocksSchema(schema);
  if (target >= 126) assertGeminiCategoryPromptsSchema(schema);
  // A future table must not pre-exist a pending earlier migration, even when the
  // requested target's own schema is absent. Fail before any Wrangler apply.
  if (target < 124) assertPendingTargetSchemaClean("0124_gemini_notion_review_locks.sql",
    targetSchemaObjects(schema, "0124_gemini_notion_review_locks.sql"));
  if (target < 125) assertPendingTargetSchemaClean("0125_gemini_category_prompts.sql",
    targetSchemaObjects(schema, "0125_gemini_category_prompts.sql"));
  if (target < 126) assertPendingTargetSchemaClean("0126_gemini_scheduler_admin_v2.sql",
    targetSchemaObjects(schema, "0126_gemini_scheduler_admin_v2.sql"));
  if (target >= 127) {
    assertGeminiSchedulerWeeklyDaySchema(schema);
    // In the same-run preflight 0129 is still under old 0119 uniqueness;
    // postflight has the new running-only index and no old index.
    const migrated0129 = target >= 129 &&
      objectMap(schema.objects).has("idx_gemini_manual_only_one_running");
    assertGeminiManualQueueSchema(schema, migrated0129);
  }
  if (target >= 128) assertGeminiNotionCreatedPagesSchema(schema);
  if (target >= 129) assertFacebookImagePostsSchema(schema);
  if (target >= 131) assertFacebookImagePublisherSchema(schema);
  if (target >= 132) assertFacebookImageTrashSchema(schema);
  if (target >= 133) assertFacebookImageDirectConsentSchema(schema);
  if (target < 128) assertPendingTargetSchemaClean("0128_facebook_image_posts.sql",
    targetSchemaObjects(schema, "0128_facebook_image_posts.sql"));
}


// 0185 is the final migration in the old profile-sync era. Historical
// migration verification remains exact; later targets do not require retired
// profile-only objects to be recreated on an already cleaned D1 schema.
export function requiresHistoricalProfileSyncSchema(targetMigration) {
  return migrationIndex(targetMigration) <= 185;
}

function assertTargetSchema(schema, targetMigration) {
  const historicalProfileSync = requiresHistoricalProfileSyncSchema(targetMigration);
  assertFoundationSchema(schema);
  if (migrationIndex(targetMigration) >= 63) assertPartnerClaimsSchema(schema);
  if (migrationIndex(targetMigration) >= 64) assertGeoFoundationSchema(schema);
  if (migrationIndex(targetMigration) >= 65) assertPartnerProfileChangesSchema(schema);
  if (migrationIndex(targetMigration) >= 66) assertPartnerNewProfileSchema(schema);
  if (migrationIndex(targetMigration) >= 67) assertPartnerEventsSchema(schema, historicalProfileSync);
  if (migrationIndex(targetMigration) >= 68) assertPartnerCommercialSchema(schema);
  if (migrationIndex(targetMigration) >= 69) assertPartnerContactProfileSchema(schema);
  if (migrationIndex(targetMigration) >= 70) assertPartnerMultimethodAuthSchema(schema);
  if (migrationIndex(targetMigration) >= 71) assertAdminUniversalNotificationsSchema(schema);
  if (migrationIndex(targetMigration) >= 72) assertPartnerMediaSchema(schema);
  if (migrationIndex(targetMigration) >= 73) assertAutomationEntityResolutionSchema(schema);
  if (migrationIndex(targetMigration) >= 74) assertDirectoryServiceAddressSchema(schema);
  if (migrationIndex(targetMigration) >= 76) assertAutomationNonEventFoundationSchema(schema);
  if (migrationIndex(targetMigration) >= 77) assertDirectoryGeoProviderResultIdSchema(schema);
  if (migrationIndex(targetMigration) >= 78) assertAutomationPossibleMatchReviewsSchema(schema);
  if (migrationIndex(targetMigration) >= 80) assertAutomationCanonicalApplySchema(schema);
  if (migrationIndex(targetMigration) >= 82) assertAutomationDiscoveryEvidenceSchema(schema);
  if (migrationIndex(targetMigration) >= 83) assertAutomationSearchUsageSchema(schema);
  if (migrationIndex(targetMigration) >= 84) assertAutomationGovernanceSchema(schema);
  if (migrationIndex(targetMigration) >= 90) assertGeoGooglePlaceIdentitySchema(schema);
  if (migrationIndex(targetMigration) >= 92) assertAutomationProductModelSchema(schema);
  if (migrationIndex(targetMigration) >= 93) assertAutomationAddressReviewSchema(schema);
  if (migrationIndex(targetMigration) >= 94) assertCanonicalDraftDeleteSchema(schema);
  if (migrationIndex(targetMigration) >= 95) assertAutomationCalendarScheduleSchema(schema);
  if (migrationIndex(targetMigration) >= 96) assertAutomationUpdateReviewSchema(schema);
  if (migrationIndex(targetMigration) >= 97) assertAutomationOperationsSchema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 98) assertDirectoryNotionSyncSchema(schema);
  if (migrationIndex(targetMigration) >= 99) assertMediaSourceQualitySchema(schema);
  if (migrationIndex(targetMigration) >= 100) assertEshopRatingSchema(schema);
  if (migrationIndex(targetMigration) >= 101) assertEshopProfilePresentationSchema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 102) assertEshopNotionSyncSchema(schema);
  if (migrationIndex(targetMigration) >= 103) assertAdminEntityReviewSchema(schema);
  if (migrationIndex(targetMigration) >= 104) assertArticleTopicSchema(schema);
  if (migrationIndex(targetMigration) >= 105) assertArticlePopularitySchema(schema);
  if (migrationIndex(targetMigration) >= 106) assertSectionVisualSchema(schema);
  if (migrationIndex(targetMigration) >= 107) assertSectionHeroConfigSchema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 108) assertNotionEventsHelpBidirectionalSchema(schema);
  if (migrationIndex(targetMigration) >= 109) assertDynamicEntityIdentitySchema(schema);
  if (migrationIndex(targetMigration) >= 110) assertAutomationSourceProviderUsageSchema(schema);
  if (migrationIndex(targetMigration) >= 111) assertAutomationSourceProviderDiagnosticsSchema(schema);
  if (migrationIndex(targetMigration) >= 112) assertAutomationSourceProviderTransportPhaseSchema(schema);
  if (migrationIndex(targetMigration) >= 114) assertGeminiRejectionSchema(schema);
  if (migrationIndex(targetMigration) >= 115) assertGeminiBridgeSchema(schema);
  if (migrationIndex(targetMigration) >= 116) assertAdminAutomationPushSchema(schema);
  if (migrationIndex(targetMigration) >= 118) assertEventImageDisplaySchema(schema);
  if (migrationIndex(targetMigration) >= 119)
    assertGeminiManualQueueSchema(schema, migrationIndex(targetMigration) >= 129);
  if (migrationIndex(targetMigration) >= 120) assertArticleImagePresentationSchema(schema);
  if (migrationIndex(targetMigration) >= 121) assertArticleImageDisplayConfigSchema(schema);
  if (migrationIndex(targetMigration) >= 122) assertEntityImageDisplaySchema(schema);
  if (migrationIndex(targetMigration) >= 123) assertStructuredAddressSchema(schema);
  if (migrationIndex(targetMigration) >= 124) assertGeminiNotionReviewLocksSchema(schema);
  if (migrationIndex(targetMigration) >= 125) assertGeminiCategoryPromptsSchema(schema);
  if (migrationIndex(targetMigration) >= 126) assertGeminiSchedulerWeeklyDaySchema(schema);
  if (migrationIndex(targetMigration) >= 127) assertGeminiNotionCreatedPagesSchema(schema);
  if (migrationIndex(targetMigration) >= 128) assertFacebookImagePostsSchema(schema);
  if (migrationIndex(targetMigration) >= 130) assertFacebookImagePublisherSchema(schema);
  if (migrationIndex(targetMigration) >= 131) assertFacebookImageTrashSchema(schema);
  if (migrationIndex(targetMigration) >= 132) assertFacebookImageDirectConsentSchema(schema);
  if (migrationIndex(targetMigration) >= 133) assertServicesCanonicalAdminSchema(schema);
  if (migrationIndex(targetMigration) >= 134) assertServicesAdminAudit0134Schema(schema);
  if (migrationIndex(targetMigration) >= 135) assertFacebookRetry0135Schema(schema);
  if (migrationIndex(targetMigration) >= 136) assertGeminiStop0136Schema(schema);
  if (migrationIndex(targetMigration) >= 137) assertMediaReview0137Schema(schema);
  if (migrationIndex(targetMigration) >= 138) assertArticleOutbox0138Schema(schema);
  if (migrationIndex(targetMigration) >= 139) assertServicesV3Auto0139Schema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 140) assertDirectoryServiceNotionRelations0140Schema(schema);
  if (migrationIndex(targetMigration) >= 141) assertQualityMissingHourly0141Schema(schema);
  if (migrationIndex(targetMigration) >= 142) assertQualityMissingScanOutcomes0142Schema(schema);
  if (migrationIndex(targetMigration) >= 143) assertQualityManual0143Schema(schema);
  if (migrationIndex(targetMigration) >= 144) assertFacebookArticles0144Schema(schema);
  if (migrationIndex(targetMigration) >= 145) assertNotionWebhookInbox0145Schema(schema);
  if (migrationIndex(targetMigration) >= 146) assertHelpSource0146Schema(schema);
  if (migrationIndex(targetMigration) >= 147) assertNotionFieldAuthority0147Schema(schema);
  if (migrationIndex(targetMigration) >= 148) assertNotionTransferAudit0148Schema(schema);
  if (migrationIndex(targetMigration) >= 149) assertBuiltinCatalogOverrides0149Schema(schema);
  if (migrationIndex(targetMigration) >= 151) assertContentHistory0151Schema(schema);
  if (migrationIndex(targetMigration) >= 152) assertVisualLibrary0152Schema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 153) assertProfileFieldBaseline0153Schema(schema);
  if (historicalProfileSync && migrationIndex(targetMigration) >= 156) assertManualTransfer0156Schema(schema);
  if (migrationIndex(targetMigration) >= 157) assertFacebookWeeklyPlan0157Schema(schema);
}

/** Schema verification for the isolated manual Facebook planning checklist. */
export function assertFacebookWeeklyPlan0157Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("facebook_weekly_plan_marks");
  invariant(table?.type === "table", "0157 Facebook weekly planner table missing");
  const sql = String(table.sql ?? "").replace(/\s+/g, " ").toLowerCase();
  for (const fragment of [
    "slot_date text not null",
    "slot_key text not null",
    "marked_at text not null",
    "marked_by text not null",
    "primary key (slot_date, slot_key)",
    "'news'", "'breed'", "'video'", "'infographic'",
    "'help'", "'article'", "'service'", "'event'",
  ]) {
    invariant(sql.includes(fragment), "0157 Facebook weekly planner schema drift: " + fragment);
  }
  return true;
}

/** D1 0153: isolated, hash-verified common editorial snapshots only. */
export function assertProfileFieldBaseline0153Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("notion_profile_field_baselines");
  invariant(table?.type === "table", "0153 field baseline table missing");
  const sql = String(table.sql ?? "").replace(/\s+/g, " ");
  for (const fragment of [
    "agenda TEXT NOT NULL", "entity_id INTEGER NOT NULL",
    "notion_page_id TEXT NOT NULL", "snapshot_hash TEXT NOT NULL",
    "snapshot_json TEXT NOT NULL", "recorded_at TEXT NOT NULL",
  ]) invariant(sql.includes(fragment), "0153 baseline field missing: " + fragment);
  invariant(/PRIMARY KEY\s*\(\s*agenda\s*,\s*entity_id\s*\)/i.test(sql),
    "0153 baseline profile identity missing");
  invariant(/UNIQUE\s*\(\s*agenda\s*,\s*notion_page_id\s*\)/i.test(sql),
    "0153 notion page identity must be unique per agenda");
  invariant(/CHECK\s*\(\s*json_valid\s*\(\s*snapshot_json\s*\)\s*\)/i.test(sql),
    "0153 snapshots must be valid JSON");
  return true;
}

export function assertVisualLibrary0152Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("visual_library_banner_edits");
  invariant(table?.type === "table", "0152 visual banner table missing");
  const sql = String(table.sql ?? "").replace(/\s+/g, " ");
  for (const column of ["banner_id TEXT NOT NULL","variant_index INTEGER NOT NULL",
    "draft_json TEXT NOT NULL","revision INTEGER NOT NULL","updated_at TEXT NOT NULL",
    "updated_by TEXT NOT NULL","published_json TEXT","published_revision INTEGER"]) {
    invariant(sql.includes(column), "0152 visual banner field missing: " + column);
  }
  invariant(/PRIMARY KEY\s*\(\s*banner_id\s*,\s*variant_index\s*\)/i.test(sql),
    "0152 banner identity must remain per variant");
  invariant(/CHECK\s*\(\s*variant_index BETWEEN 0 AND 2\s*\)/i.test(sql),
    "0152 variant guard missing");
  invariant(/CHECK\s*\(\s*revision > 0\s*\)/i.test(sql),
    "0152 revision guard missing");
  return true;
}

/** 0149: original option IDs remain stable and updates must be audited. */
export function assertBuiltinCatalogOverrides0149Schema(schema) {
  const objects=objectMap(schema.objects??[]);
  const table=objects.get("service_catalog_builtin_overrides");
  invariant(table?.type==="table","0149 built-in override table missing");
  const sql=String(table.sql??"").replace(/\s+/g," ");
  invariant(/option_id TEXT PRIMARY KEY NOT NULL/i.test(sql),"0149 immutable option identity missing");
  invariant(/normalized_label TEXT NOT NULL UNIQUE/i.test(sql),"0149 duplicate label guard missing");
  invariant(/json_valid\(categories_json\)/i.test(sql),"0149 category JSON guard missing");
  invariant(/version INTEGER NOT NULL CHECK\(version>=1\)/i.test(sql),"0149 CAS version guard missing");
  const expected={
    service_catalog_builtin_overrides_updated_idx:"index",
    service_catalog_builtin_override_audit_insert:"trigger",
    service_catalog_builtin_override_audit_update:"trigger",
    service_catalog_builtin_override_identity_guard:"trigger",
    service_catalog_builtin_override_no_delete:"trigger",
  };
  for(const [name,type] of Object.entries(expected))
    invariant(objects.get(name)?.type===type,"0149 missing audit/index/identity object: "+name);
  for(const name of ["service_catalog_builtin_override_audit_insert","service_catalog_builtin_override_audit_update"]){
    invariant(/service_catalog_admin_change_audit/i.test(String(objects.get(name)?.sql??"")),
      "0149 override edit lacks the immutable Services V3 audit ledger");
  }
  return true;
}

/** 0147 must remain a small, additive-only configuration table.
 * Settings are read by the two selected adapters; no canonical content moves.
 */
export function assertNotionFieldAuthority0147Schema(schema) {
  const objects = objectMap(schema.objects ?? []);
  const table = objects.get("notion_field_authority");
  invariant(table?.type === "table", "0147 authority table missing");
  const sql = String(table.sql ?? "").replace(/\s+/g, " ");
  invariant(/scope TEXT NOT NULL/i.test(sql) && /field_key TEXT NOT NULL/i.test(sql),
    "0147 field identity columns missing");
  invariant(/mode TEXT NOT NULL CHECK\s*\(\s*mode IN\s*\(\s*'safe'\s*,\s*'notion'\s*,\s*'admin'\s*,\s*'latest'\s*\)\s*\)/i.test(sql),
    "0147 authority mode whitelist drift");
  invariant(/PRIMARY KEY\s*\(\s*scope\s*,\s*field_key\s*\)/i.test(sql),
    "0147 authority composite identity missing");
  invariant(/updated_by TEXT NOT NULL/i.test(sql) && /updated_at TEXT NOT NULL/i.test(sql),
    "0147 authority audit columns missing");
  return true;
}


/** D1 0148 stores only scope, direction, count and timestamp, without profile content. */
export function assertNotionTransferAudit0148Schema(schema){
  const objects=objectMap(schema.objects??[]);
  const table=objects.get("notion_transfer_audit");
  const index=objects.get("idx_notion_transfer_audit_scope_time");
  invariant(table?.type==="table","0148 transfer audit table missing");
  invariant(index?.type==="index","0148 scope/time index missing");
  const sql=String(table.sql??"").replace(/\\s+/g," ");
  invariant(/scope TEXT NOT NULL/i.test(sql)&&/record_count INTEGER NOT NULL/i.test(sql),
    "0148 required transfer identity/count missing");
  invariant(/direction TEXT NOT NULL CHECK/i.test(sql)&&
    /'NOTION_TO_ADMIN'/.test(sql)&&/'ADMIN_TO_NOTION'/.test(sql),
    "0148 exact transfer direction allowlist missing");
  invariant(/created_at TEXT NOT NULL/i.test(sql),"0148 created time missing");
  return true;
}

/** Exact 0139 Services V3 journal, including append-only no-delete/rewrite guarantees. */
export function assertServicesV3Auto0139Schema(schema){
  const sql=readFileSync(path.join(repoRoot,"drizzle/0139_services_catalog_notion_auto_attempts.sql"),"utf8");
  assertApproved0139Target("psipedia-sk-db",createHash("sha256").update(sql).digest("hex"));
  return assert0139SchemaExact(schema,sql);
}

/** Exact D1 editorial writeback recovery journal; no content writes or flag activation. */
export function assertArticleOutbox0138Schema(schema) {
  const sql = readFileSync(path.join(repoRoot, "drizzle/0138_article_editorial_outbox.sql"), "utf8");
  assertApproved0138Target("psipedia-sk-db", createHash("sha256").update(sql).digest("hex"));
  return assert0138SchemaExact(schema, sql);
}

/** Exact 0137 postflight with protected DDL verification. */
export function assertMediaReview0137Schema(schema) {
  const sql = readFileSync(path.join(repoRoot, "drizzle/0137_media_source_review_decisions.sql"), "utf8");
  assertApproved0137Target("psipedia-sk-db", createHash("sha256").update(sql).digest("hex"));
  return assert0137SchemaExact(schema, sql);
}

/** Exact 0136 postflight with protected DDL verification. */
export function assertGeminiStop0136Schema(schema) {
  const sql = readFileSync(path.join(repoRoot, "drizzle/0136_gemini_global_stop.sql"), "utf8");
  assertApproved0136Target("psipedia-sk-db", createHash("sha256").update(sql).digest("hex"));
  return assert0136SchemaExact(schema, sql);
}

/** Exact 0135 postflight, including new columns, retry bounds, and immutable audit triggers. */
export function assertFacebookRetry0135Schema(schema) {
  const source=readFileSync(path.join(repoRoot,"drizzle/0135_facebook_image_safe_retry.sql"),"utf8");
  assertApproved0135Target("psipedia-sk-db",createHash("sha256").update(source).digest("hex"));
  return assert0135SchemaExact(schema,source);
}

/** Exact 0134 postflight: enforce approved DDL and all append-only/receipt triggers. */
export function assertServicesAdminAudit0134Schema(schema) {
  const migration = readFileSync(path.join(repoRoot, "drizzle/0134_services_admin_change_audit.sql"), "utf8");
  assertApproved0134Target("psipedia-sk-db", createHash("sha256").update(migration).digest("hex"));
  const expected = expected0134Objects(migration);
  const observed = schema.objects ?? [];
  const required = new Set([...expected.keys(), AUTO_INDEX_0134]);
  for (const [name, want] of expected) {
    const matches = observed.filter(row => row.name === name);
    invariant(matches.length === 1, "0134 missing/duplicated canonical object: " + name);
    const row = matches[0];
    const parent = want.type === "table" ? name
      : want.type === "index" ? TABLES_0134[0]
      : name.startsWith("service_catalog_admin_option_") ? "service_catalog_admin_options"
      : name.startsWith("service_catalog_admin_choice_") ? "service_profile_option_choices"
      : name.startsWith("service_catalog_admin_receipt_") ? TABLES_0134[1] : TABLES_0134[0];
    invariant(row.type === want.type && row.tbl_name === parent &&
      normalize0134Ddl(row.sql) === want.sql, "0134 canonical DDL mismatch: " + name);
  }
  const implicit = observed.filter(row => row.name === AUTO_INDEX_0134);
  invariant(implicit.length === 1 && implicit[0].type === "index" &&
    implicit[0].tbl_name === TABLES_0134[1] && implicit[0].sql === null,
    "0134 receipt UNIQUE index missing/modified");
  for (const row of observed) {
    if (TABLES_0134.includes(row.tbl_name) ||
        (row.type === "trigger" && ["service_catalog_admin_options", "service_profile_option_choices"].includes(row.tbl_name))) {
      invariant(required.has(row.name), "0134 unexpected related DDL object");
    }
  }
  return true;
}

/** Production integrity gate for manually-enqueued, one-at-a-time Gemini jobs. */
export function assertGeminiManualQueueSchema(schema, runningOnly = false) {
  const names=objectMap(schema.objects);
  const table=names.get("gemini_manual_background_jobs");
  invariant(table?.type==="table","Missing Gemini manual queue table");
  for(const key of ["idx_gemini_manual_queue","idx_gemini_manual_active_category",
    ...(runningOnly
      ? ["idx_gemini_manual_only_one_running","idx_gemini_manual_external_pending"]
      : ["idx_gemini_manual_only_one_active"])])
    invariant(names.get(key)?.type==="index","Missing Gemini queue index: "+key);
  if (runningOnly) {
    invariant(!names.has("idx_gemini_manual_only_one_active"), "0129 retained obsolete global waiting-job index");
    const running = String(names.get("idx_gemini_manual_only_one_running")?.sql ?? "");
    const pending = String(names.get("idx_gemini_manual_external_pending")?.sql ?? "");
    invariant(running.includes("ON gemini_manual_background_jobs ((1))") &&
      running.includes("WHERE status = 'RUNNING'"), "0129 running-only uniqueness drift");
    invariant(pending.includes("ON gemini_manual_background_jobs(status, error_code, id)"),
      "0129 FIFO waiting index drift");
  }
  const sql=String(table.sql??"");
  for(const column of ["setting_id","stable_key","status","run_id","error_code","claimed_at","completed_at"])
    invariant(sql.includes(column),"Missing Gemini queue column: "+column);
}
export function assertGeminiBridgeSchema(schema) {
  const names = objectMap(schema.objects);
  const table = names.get("gemini_automation_concepts");
  invariant(table?.type === "table", "Missing Gemini bridge linkage table");
  for (const name of ["idx_gemini_concepts_status", "idx_gemini_concepts_directory"])
    invariant(names.get(name)?.type === "index", "Missing Gemini bridge index: "+name);
  const sql = String(table.sql ?? "");
  for (const field of ["stable_key","discovery_key","canonical_entity_type","canonical_entity_id","notion_page_id","status","source_urls_json"])
    invariant(sql.includes(field), "Missing Gemini bridge field: "+field);
  invariant(sql.includes("UNIQUE(stable_key, discovery_key)"), "Gemini bridge identity uniqueness missing");
  invariant(sql.includes("UNIQUE(canonical_entity_type, canonical_entity_id)"), "Gemini bridge canonical uniqueness missing");
}

/** Dedupe migration verification: schema, scope, and uniqueness must survive production apply. */
export function assertGeminiRejectionSchema(schema) {
  const names = objectMap(schema.objects);
  const table = names.get("gemini_automation_rejections");
  invariant(table?.type === "table", "Missing Gemini rejection memory table");
  invariant(names.get("idx_gemini_rejections_scope_recent")?.type === "index", "Missing Gemini rejection lookup index");
  const tableSql = String(table.sql ?? "");
  for (const column of ["stable_key", "identity_kind", "identity_hash", "candidate_name", "reason_code", "rejected_at", "updated_at"]) {
    invariant(tableSql.includes(column), "Missing Gemini rejection field: " + column);
  }
  invariant(tableSql.includes("UNIQUE(stable_key, identity_kind, identity_hash)"), "Gemini rejection uniqueness constraint is missing");
  invariant(tableSql.includes("length(identity_hash) = 64"), "Gemini rejection hash policy is missing");
}

function migrationHistory(databaseName, configPath) {
  return d1Execute(databaseName, configPath, "SELECT id,name,applied_at FROM d1_migrations ORDER BY id");
}

/** No captions, media URLs or access tokens are persisted in rollout reports. */
function facebookRetryPreservationSnapshot(databaseName, configPath) {
  const posts = d1Execute(databaseName, configPath,
    "SELECT id,status,version,scheduled_at,approval_status,facebook_post_id,published_at,notion_page_id FROM facebook_image_posts ORDER BY id");
  const attempts = d1Execute(databaseName, configPath,
    "SELECT post_id,snapshot_version,state,remote_id,started_at,completed_at,error_code FROM facebook_image_publish_attempts ORDER BY post_id");
  const settings = d1Execute(databaseName, configPath,
    "SELECT id,enabled,updated_at,updated_by FROM facebook_image_publisher_settings ORDER BY id");
  return {posts:posts.length,attempts:attempts.length,settings:settings.length,
    postsSha:stableHash(posts),attemptsSha:stableHash(attempts),settingsSha:stableHash(settings)};
}
export function assertFacebookRetryPreserved(before, after) {
  invariant(before && after, "0135 Facebook data snapshots are required");
  for (const field of ["posts","attempts","settings","postsSha","attemptsSha","settingsSha"])
    invariant(before[field] === after[field], "0135 changed existing Facebook publisher data: " + field);
}
function dataSnapshot(databaseName, configPath) {
  const directoryProfiles = scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM directory_profiles");
  const helpOrganizations = scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM help_organizations");
  const partnerResources = scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM partner_resources");
  const partnerMemberships = scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM partner_memberships");
  const missingDirectoryAnchors = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM directory_profiles d WHERE NOT EXISTS (SELECT 1 FROM partner_resources r WHERE r.directory_profile_id=d.id)");
  const missingOrganizationAnchors = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM help_organizations o WHERE NOT EXISTS (SELECT 1 FROM partner_resources r WHERE r.help_organization_id=o.id)");
  const duplicateDirectoryAnchors = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM (SELECT directory_profile_id FROM partner_resources WHERE directory_profile_id IS NOT NULL GROUP BY directory_profile_id HAVING COUNT(*)>1)");
  const duplicateOrganizationAnchors = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM (SELECT help_organization_id FROM partner_resources WHERE help_organization_id IS NOT NULL GROUP BY help_organization_id HAVING COUNT(*)>1)");
  const orphanedResources = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM partner_resources r WHERE (r.directory_profile_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM directory_profiles d WHERE d.id=r.directory_profile_id)) OR (r.help_organization_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM help_organizations o WHERE o.id=r.help_organization_id)) OR (r.managed_event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM managed_events e WHERE e.id=r.managed_event_id))");
  const typeCounts = d1Execute(databaseName, configPath,
    "SELECT entity_type,COUNT(*) AS count FROM partner_resources GROUP BY entity_type ORDER BY entity_type");
  const resourceRows = d1Execute(databaseName, configPath,
    "SELECT id,entity_type,directory_profile_id,help_organization_id,managed_event_id FROM partner_resources ORDER BY id");
  const membershipRows = d1Execute(databaseName, configPath,
    "SELECT id,resource_id,role,revoked_at FROM partner_memberships ORDER BY id");

  return {
    directoryProfiles,
    helpOrganizations,
    partnerResources,
    partnerMemberships,
    missingDirectoryAnchors,
    missingOrganizationAnchors,
    duplicateDirectoryAnchors,
    duplicateOrganizationAnchors,
    orphanedResources,
    typeCounts,
    resourceRows,
    membershipRows,
    resourceDigest: stableHash(resourceRows),
    membershipDigest: stableHash(membershipRows),
  };
}


function additiveRolloutPreservationSnapshot(databaseName, configPath, schema, originalColumns = null) {
  const columns = originalColumns ?? Object.fromEntries(ROLLOUT_TABLES.map(([table, key]) =>
    [table, (schema[key] ?? []).map(row => String(row.name))]));
  const tables = {};
  for (const [table] of ROLLOUT_TABLES) {
    invariant(columns[table]?.includes("id") && columns[table].length > 0,
      `Cannot snapshot canonical ${table} rows`);
    const current = new Set((schema[table === "managed_events" ? "managedEventColumns" : "organizationLocationColumns"] ?? [])
      .map(row => String(row.name)));
    invariant(columns[table].every(name => current.has(name)), `Original ${table} columns disappeared`);
    const quoted = columns[table].map(name => `"${name.replace(/"/g, '""')}"`).join(", ");
    const rows = d1Execute(databaseName, configPath,
      `SELECT ${quoted} FROM "${table}" ORDER BY "id"`);
    tables[table] = { count: rows.length, digest: stableHash(rows) };
  }
  return { columns, tables };
}

export function assertAdditiveRolloutPreserved(before, after) {
  invariant(before && after, "Additive rollout preservation snapshots required");
  for (const [table] of ROLLOUT_TABLES) {
    invariant(before.tables?.[table]?.count === after.tables?.[table]?.count
      && before.tables?.[table]?.digest === after.tables?.[table]?.digest,
      `Pre-existing ${table} data changed during additive D1 migration`);
  }
}

/** Snapshot all pre-existing scheduler settings (including enablement, cadence, category and due dates). */
function geminiSchedulerSettingsSnapshot(databaseName, configPath, schema, originalColumns = null) {
  const columns = originalColumns ?? (schema.geminiAutomationSettingsColumns ?? [])
    .map(column => String(column.name)).filter(name => name !== "weekly_day");
  const required = ["id", "stable_key", "section", "subcategory", "enabled",
    "cadence_minutes", "max_new_concepts", "last_run_at", "next_run_at", "created_at", "updated_at"];
  for (const name of required) invariant(columns.includes(name), `Scheduler snapshot lacks ${name}`);
  const currentColumns = new Set((schema.geminiAutomationSettingsColumns ?? []).map(column => String(column.name)));
  invariant(columns.every(name => currentColumns.has(name)) && !columns.includes("weekly_day"),
    "Original scheduler columns changed during 0126 rollout");
  const names = columns.map(name => '"' + name.replace(/"/g, '""') + '"').join(", ");
  const rows = d1Execute(databaseName, configPath,
    `SELECT ${names} FROM gemini_automation_settings ORDER BY id`);
  return { columns, count: rows.length, digest: stableHash(rows) };
}

export function assertGeminiSchedulerSettingsPreserved(before, after) {
  invariant(before && after, "0126 scheduler preservation snapshots required");
  invariant(JSON.stringify(before.columns) === JSON.stringify(after.columns)
    && before.count === after.count && before.digest === after.digest,
    "Pre-existing Gemini scheduler settings, enabled categories, cadence or due dates changed during 0126 rollout");
}

function safeCounts(snapshot) {
  return {
    directoryProfiles: snapshot.directoryProfiles,
    helpOrganizations: snapshot.helpOrganizations,
    partnerResources: snapshot.partnerResources,
    partnerMemberships: snapshot.partnerMemberships,
    missingDirectoryAnchors: snapshot.missingDirectoryAnchors,
    missingOrganizationAnchors: snapshot.missingOrganizationAnchors,
    duplicateDirectoryAnchors: snapshot.duplicateDirectoryAnchors,
    duplicateOrganizationAnchors: snapshot.duplicateOrganizationAnchors,
    orphanedResources: snapshot.orphanedResources,
    typeCounts: snapshot.typeCounts,
    resourceDigest: snapshot.resourceDigest,
    membershipDigest: snapshot.membershipDigest,
  };
}

function partnerRebuildSnapshot(databaseName, configPath) {
  const outboxRows = d1Execute(databaseName, configPath, `
    SELECT id,partner_account_id,notification_type,dedupe_key,status,encrypted_secret,expires_at,
      attempts,last_attempt_at,provider_message_id,last_error,sent_at,created_at,updated_at
    FROM partner_notification_outbox ORDER BY id
  `);
  const auditRows = d1Execute(databaseName, configPath, `
    SELECT id,actor_type,actor_ref,action,target_type,target_id,metadata_json,created_at
    FROM partner_audit_events ORDER BY id
  `);
  return {
    outboxCount: outboxRows.length,
    auditCount: auditRows.length,
    outboxDigest: stableHash(outboxRows),
    auditDigest: stableHash(auditRows),
  };
}

function partnerAuthPreservationSnapshot(databaseName, configPath) {
  const datasets = {
    partnerAccounts: d1Execute(databaseName, configPath, `
      SELECT id,email_ciphertext,email_hash,status,email_verified_at,suspended_at,deactivated_at,created_at,updated_at
      FROM partner_accounts ORDER BY id
    `),
    partnerSessions: d1Execute(databaseName, configPath, `
      SELECT id,resource_type,subject_id,session_hash,permissions_json,expires_at,created_at,last_used_at,revoked_at
      FROM resource_management_sessions
      WHERE resource_type='PARTNER_ACCOUNT'
      ORDER BY id
    `),
    partnerAccessTokens: d1Execute(databaseName, configPath, `
      SELECT id,resource_type,subject_id,purpose,token_hash,expires_at,used_at,revoked_at,created_at
      FROM resource_access_tokens
      WHERE resource_type='PARTNER_ACCOUNT'
      ORDER BY id
    `),
    partnerAccountProfiles: d1Execute(databaseName, configPath, `
      SELECT account_id,contact_name_ciphertext,phone_ciphertext,relationship_ciphertext,completed_at,created_at,updated_at
      FROM partner_account_profiles ORDER BY account_id
    `),
    partnerMemberships: d1Execute(databaseName, configPath, `
      SELECT id,account_id,resource_id,role,created_at,created_by,updated_at,revoked_at,revoked_by
      FROM partner_memberships ORDER BY id
    `),
    partnerClaims: d1Execute(databaseName, configPath, `
      SELECT id,account_id,resource_id,status,request_message,created_at,updated_at,reviewed_at,reviewed_by,decision_note,cancelled_at
      FROM partner_claims ORDER BY id
    `),
    partnerNotificationOutbox: d1Execute(databaseName, configPath, `
      SELECT id,partner_account_id,notification_type,dedupe_key,status,encrypted_secret,expires_at,
        attempts,last_attempt_at,provider_message_id,last_error,sent_at,created_at,updated_at
      FROM partner_notification_outbox ORDER BY id
    `),
    partnerAuditEvents: d1Execute(databaseName, configPath, `
      SELECT id,actor_type,actor_ref,action,target_type,target_id,metadata_json,created_at
      FROM partner_audit_events ORDER BY id
    `),
  };
  return Object.fromEntries(Object.entries(datasets).map(([name, rows]) => [
    name,
    { count: rows.length, digest: stableHash(rows) },
  ]));
}

export function assertPartnerAuthPreserved(before, after) {
  invariant(before && after, "Partner auth preservation snapshots are required");
  for (const [name, expected] of Object.entries(before)) {
    const actual = after[name];
    invariant(actual, `Missing postflight preservation snapshot: ${name}`);
    invariant(
      actual.count === expected.count && actual.digest === expected.digest,
      `${name} data changed unexpectedly`,
    );
  }
}

export function requiresExactPartnerAuthPreservation(targetMigration, targetApplied = false) {
  return migrationIndex(targetMigration) === 70 && !targetApplied;
}

function partnerH3IntegritySnapshot(databaseName, configPath) {
  return {
    passwordCredentialCount: scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM partner_password_credentials"),
    googleIdentityCount: scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM partner_auth_identities"),
    orphanPasswordCredentials: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM partner_password_credentials c WHERE NOT EXISTS (SELECT 1 FROM partner_accounts a WHERE a.id=c.account_id)"),
    orphanAuthIdentities: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM partner_auth_identities i WHERE NOT EXISTS (SELECT 1 FROM partner_accounts a WHERE a.id=i.account_id)"),
    invalidHashVersions: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM partner_password_credentials WHERE hash_version<>1"),
    invalidIdentityProviders: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM partner_auth_identities WHERE provider<>'GOOGLE'"),
    duplicateProviderSubjects: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM (SELECT provider,provider_subject FROM partner_auth_identities GROUP BY provider,provider_subject HAVING COUNT(*)>1)"),
    duplicateAccountProviders: scalarCount(databaseName, configPath,
      "SELECT COUNT(*) AS count FROM (SELECT account_id,provider FROM partner_auth_identities GROUP BY account_id,provider HAVING COUNT(*)>1)"),
  };
}

function assertPartnerH3Integrity(snapshot) {
  invariant(snapshot.orphanPasswordCredentials === 0, "Orphan partner_password_credentials rows detected");
  invariant(snapshot.orphanAuthIdentities === 0, "Orphan partner_auth_identities rows detected");
  invariant(snapshot.invalidHashVersions === 0, "Invalid partner password hash_version detected");
  invariant(snapshot.invalidIdentityProviders === 0, "Invalid Partner auth identity provider detected");
  invariant(snapshot.duplicateProviderSubjects === 0, "Duplicate Google provider_subject identity detected");
  invariant(snapshot.duplicateAccountProviders === 0, "Duplicate account/provider identity detected");
}

export function assertPendingTargetSchemaClean(targetMigration, targetObjects) {
  invariant(
    !targetObjects?.partial,
    `Migration ${String(migrationIndex(targetMigration)).padStart(4, "0")} is not recorded, but target schema objects already exist; possible partial/manual drift`,
  );
}

export function assertRevisionHistory0151Prerequisite(schema) {
  const objects = objectMap(schema.objects ?? []);
  const signatures = {
    admin_content_revision_history: "table",
    admin_content_revision_entity_idx: "index",
    admin_section_revision_update: "trigger",
    admin_visual_revision_insert: "trigger",
    admin_visual_revision_update: "trigger",
    admin_visual_revision_delete: "trigger",
    admin_content_revision_no_update: "trigger",
    admin_content_revision_no_delete: "trigger",
  };
  for (const [name, type] of Object.entries(signatures)) {
    invariant(objects.get(name)?.type === type, "0152 requires deployed 0151 schema object: " + name);
  }
  return true;
}

function targetState(history, schema, targetMigration, expectedHistory) {
  const targetIndex = migrationIndex(targetMigration);
  const historicalProfileSync = requiresHistoricalProfileSyncSchema(targetMigration);
  if (targetIndex >= 152) assertRevisionHistory0151Prerequisite(schema);
  const historyNames = history.map((row) => String(row.name));
  const historyState = validateProductionTargetHistory(historyNames, expectedHistory, targetMigration);
  const targetObjects = targetSchemaObjects(schema, targetMigration);
  assertRolloutChainSchema(schema, targetMigration);
  if (targetIndex >= 134) assertServicesCanonicalAdminSchema(schema);
  if (targetIndex >= 136) assertFacebookRetry0135Schema(schema);
  if (targetIndex >= 138) assertArticleOutbox0138Prerequisites(schema);
  if (targetIndex >= 139){
    // Prerequisite 0138 MUST actually have its exact canonical schema,
    // not merely an optimistic history entry or migration number.
    assertArticleOutbox0138Schema(schema);
    assertServicesV3Auto0139Prerequisites(schema);
  }
  // The missing-data automation requires the real 0140 relation schema before 0141.
  if (historicalProfileSync && targetIndex >= 141) assertDirectoryServiceNotionRelations0140Schema(schema);
  if (targetIndex >= 142) assertQualityMissingHourly0141Schema(schema);
  if (targetIndex >= 144) assertQualityManual0143Schema(schema);
  if (targetIndex >= 151) assertContentHistory0151Prerequisites(schema);

  if (!historyState.targetApplied) {
    assertPendingTargetSchemaClean(targetMigration, targetObjects);
    if (targetIndex > 62) assertFoundationSchema(schema);
    if (targetIndex > 63) assertPartnerClaimsSchema(schema);
    if (targetIndex > 64) assertGeoFoundationSchema(schema);
    if (targetIndex > 65) assertPartnerProfileChangesSchema(schema);
    if (targetIndex > 66) assertPartnerNewProfileSchema(schema);
    if (targetIndex > 67) assertPartnerEventsSchema(schema, historicalProfileSync);
    if (targetIndex > 68) assertPartnerCommercialSchema(schema);
    if (targetIndex > 69) assertPartnerAuthCompatibilitySchema(schema);
    if (targetIndex > 70) {
      assertPartnerMultimethodAuthSchema(schema);
      assertAdminNotificationPrerequisites(schema);
    }
    if (targetIndex > 71) {
      assertAdminUniversalNotificationsSchema(schema);
      assertPartnerMediaPrerequisites(schema);
    }
    if (targetIndex > 72) {
      assertPartnerMediaSchema(schema);
      assertAutomationEntityResolutionPrerequisites(schema);
    }
    if (targetIndex > 100) assertEshopRatingSchema(schema);
    if (targetIndex > 101) assertEshopProfilePresentationSchema(schema);
    if (historicalProfileSync && targetIndex > 102) assertEshopNotionSyncSchema(schema);
    if (targetIndex > 103) assertAdminEntityReviewSchema(schema);
    if (targetIndex > 104) assertArticleTopicSchema(schema);
    if (targetIndex > 105) assertArticlePopularitySchema(schema);
    if (targetIndex > 106) assertSectionVisualSchema(schema);
    if (targetIndex > 107) assertSectionHeroConfigSchema(schema);
    if (historicalProfileSync && targetIndex > 108) assertNotionEventsHelpBidirectionalSchema(schema);
    if (targetIndex > 109) assertDynamicEntityIdentitySchema(schema);
    if (targetIndex > 115) {
      assertGeminiRejectionSchema(schema);
      assertGeminiBridgeSchema(schema);
      assertAdminUniversalNotificationsSchema(schema);
    }
  } else {
    assertTargetSchema(schema, targetMigration);
  }

  return { historyNames, latestIndex: historyState.latestIndex, targetApplied: historyState.targetApplied };
}

function assertExactMigrationHistory(historyNames, expectedNames, phase) {
  invariant(
    historyNames.length === expectedNames.length
      && historyNames.every((name, index) => name === expectedNames[index]),
    `${phase} production migration history does not exactly match the repository chain through ${expectedNames.at(-1) ?? "<none>"}`,
  );
}

function assertProductionIdentity(resources, generated, infoPayload) {
  invariant(generated.name === "psipedia-sk", `Unexpected Worker name: ${generated.name ?? "<missing>"}`);
  const serialized = JSON.stringify(infoPayload);
  invariant(serialized.includes(resources.d1.database_id), "D1 info does not match canonical database_id");
  invariant(serialized.includes(resources.d1.database_name), "D1 info does not match canonical database_name");
}

async function remoteInfo(databaseName, configPath) {
  const output = runWrangler(["d1", "info", databaseName, "--config", configPath, "--json"], { capture: true });
  return parseJsonOutput(output, "wrangler d1 info");
}

async function recoveryBookmark(databaseName, configPath) {
  const output = runWrangler(["d1", "time-travel", "info", databaseName, "--config", configPath, "--json"], { capture: true });
  const payload = parseJsonOutput(output, "wrangler d1 time-travel info");
  const bookmark = findStringByKey(payload, "bookmark");
  invariant(bookmark, "D1 Time Travel did not return a recovery bookmark; refusing production mutation");
  return bookmark;
}

async function writeJson(relativePath, value) {
  const target = path.join(repoRoot, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function preflight(targetMigration) {
  const prepared = await prepareScopedMigration({ targetMigration });
  assertCredentialContract(prepared.resources);
  const databaseName = prepared.resources.d1.database_name;
  const [info, history] = await Promise.all([
    remoteInfo(databaseName, prepared.configPath),
    Promise.resolve(migrationHistory(databaseName, prepared.configPath)),
  ]);
  assertProductionIdentity(prepared.resources, prepared.generated, info);
  const schema = schemaState(databaseName, prepared.configPath);
  const state = targetState(history, schema, targetMigration, prepared.selection.selected);
  assert0127NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0128NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0129NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0130NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0131NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0132NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0133NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0134NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0135NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0136NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0137NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0138NotAlreadyApplied(targetMigration, state.targetApplied);
  assert0139NotAlreadyApplied(targetMigration, state.targetApplied);
  assertContentHistory0151NotApplied(targetMigration, state.targetApplied);
  const expectedPreflightHistory = state.targetApplied
    ? prepared.selection.selected
    : prepared.selection.selected.slice(0, -1);
  assertExactMigrationHistory(state.historyNames, expectedPreflightHistory, "Preflight");
  const snapshot = dataSnapshot(databaseName, prepared.configPath);
  const targetIndex = prepared.selection.targetIndex;
  let rolloutReadiness = null;
  if (targetIndex === 129) {
    // The index swap must not happen while a paid run or legacy queued job exists.
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM gemini_manual_background_jobs WHERE status IN ('QUEUED','RUNNING')") === 0,
      "0129 requires an empty active Gemini queue before index migration");
  }
  if (targetIndex === 123 || targetIndex === 124) {
    // Re-evaluate the existing READ-ONLY classifier against live schema and ledger
    // within this protected, same-run preflight. A successful old workflow run is
    // not accepted as proof of READY_0123.
    const files = (await migrationFileNames()).filter(name => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
      .sort((a, b) => migrationIndex(a) - migrationIndex(b));
    const objects = objectMap(schema.objects);
    const result = classifyPreparedMigrations({
      historyNames: state.historyNames, expectedNames: files,
      columnsByTable: {
        managed_events: schema.managedEventColumns,
        organization_locations: schema.organizationLocationColumns,
        gemini_notion_review_locks: schema.geminiNotionReviewLockColumns,
      },
      tableSql: Object.fromEntries(["managed_events", "organization_locations", "gemini_notion_review_locks"]
        .map(name => [name, String(objects.get(name)?.sql ?? "")])),
    });
    const expected = targetIndex === 123
      ? (state.targetApplied ? "READY_0124" : "READY_0123")
      : (state.targetApplied ? "COMPLETE" : "READY_0124");
    invariant(result.classification === expected,
      `Read-only audit blocked production migration: ${result.classification}; required ${expected}`);
    rolloutReadiness = result.classification;
  } else if (targetIndex === 125) {
    rolloutReadiness = state.targetApplied ? "APPLIED_0125" : "READY_0125";
  } else if (targetIndex === 126) {
    rolloutReadiness = state.targetApplied ? "APPLIED_0126" : "READY_0126";
  } else if (targetIndex === 127) {
    rolloutReadiness = "READY_0127";
  } else if (targetIndex === 128) {
    rolloutReadiness = "READY_0128";
  } else if (targetIndex === 129) {
    rolloutReadiness = "READY_0129";
  } else if (targetIndex === 130) {
    rolloutReadiness = "READY_0130";
  } else if (targetIndex === 131) {
    rolloutReadiness = "READY_0131";
  } else if (targetIndex === 132) {
    rolloutReadiness = "READY_0132";
  }
  const additivePreservationBefore = targetIndex >= 123
    ? additiveRolloutPreservationSnapshot(databaseName, prepared.configPath, schema)
    : null;
  const geminiSchedulerBefore = targetIndex === 126
    ? geminiSchedulerSettingsSnapshot(databaseName, prepared.configPath, schema)
    : null;
  const facebookRetryBefore = targetIndex === 135
    ? facebookRetryPreservationSnapshot(databaseName, prepared.configPath)
    : null;
  if (targetIndex === 135) invariant(
    scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_publish_attempts WHERE state='SENDING'") === 0,
    "0135 requires no in-flight Facebook publisher claims");
  const facebookPostsBefore = (targetIndex >= 130 && targetIndex <= 132 || targetIndex === 144)
    ? scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM facebook_image_posts")
    : null;
  const articleRowsBefore = targetIndex === 144
    ? scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM managed_articles")
    : null;
  const reviewCountBefore = targetIndex >= 63
    ? scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM profile_reviews")
    : null;
  const partnerRebuildBefore = targetIndex >= 63
    ? partnerRebuildSnapshot(databaseName, prepared.configPath)
    : null;
  const geoCountBefore = targetIndex > 64
    ? scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM geo_points")
    : null;
  const partnerAuthBefore = requiresExactPartnerAuthPreservation(targetMigration, state.targetApplied)
    ? partnerAuthPreservationSnapshot(databaseName, prepared.configPath)
    : null;

  invariant(snapshot.duplicateDirectoryAnchors === 0, "Duplicate directory canonical resources detected");
  invariant(snapshot.duplicateOrganizationAnchors === 0, "Duplicate organization canonical resources detected");
  invariant(snapshot.orphanedResources === 0, "Orphaned canonical resources detected");

  const bookmark = await recoveryBookmark(databaseName, prepared.configPath);
  const pending = runWrangler([
    "d1", "migrations", "list", databaseName,
    "--remote",
    "--config", prepared.configPath,
  ], { capture: true }).trim();

  const internal = {
    targetMigration,
    targetIndex: prepared.selection.targetIndex,
    targetApplied: state.targetApplied,
    latestAppliedIndex: state.latestIndex,
    historyNames: state.historyNames,
    databaseName,
    databaseId: prepared.resources.d1.database_id,
    accountId: prepared.resources.account_id,
    workerName: prepared.generated.name,
    recoveryBookmark: bookmark,
    targetMigrationSha256: prepared.targetMigrationSha256,
    reviewCountBefore,
    partnerRebuildBefore,
    geoCountBefore,
    partnerAuthBefore,
    rolloutReadiness,
    additivePreservationBefore,
    geminiSchedulerBefore,
    facebookPostsBefore,
    articleRowsBefore,
    facebookRetryBefore,
    before: snapshot,
  };
  await writeJson(".production-d1/preflight-internal.json", internal);
  await writeJson(".production-d1/preflight-report.json", {
    targetMigration,
    targetMigrationSha256: prepared.targetMigrationSha256,
    targetApplied: state.targetApplied,
    latestAppliedMigration: state.historyNames.at(-1) ?? null,
    repositoryExcludedFutureMigrations: prepared.selection.excludedFuture,
    databaseName,
    databaseId: prepared.resources.d1.database_id,
    accountId: prepared.resources.account_id,
    workerName: prepared.generated.name,
    recoveryMechanism: "D1 Time Travel",
    recoveryBookmark: bookmark,
    counts: safeCounts(snapshot),
    reviewCountBefore,
    partnerRebuildBefore,
    geoCountBefore,
    partnerAuthBefore,
    rolloutReadiness,
    additivePreservationCounts: additivePreservationBefore ? Object.fromEntries(Object.entries(additivePreservationBefore.tables).map(([table, value]) => [table, value.count])) : null,
    geminiSchedulerSettingsCount: geminiSchedulerBefore?.count ?? null,
    facebookPostsBefore,
    facebookRetryCountsBefore: facebookRetryBefore ? {posts:facebookRetryBefore.posts,
      attempts:facebookRetryBefore.attempts,settings:facebookRetryBefore.settings} : null,
    pendingScopedMigrations: pending.split(/\r?\n/).filter(Boolean),
    schemaDrift: false,
  });

  console.log(`[production-d1] preflight PASS — target=${targetMigration}; applied=${state.targetApplied}; latest=${state.historyNames.at(-1) ?? "<none>"}; readiness=${rolloutReadiness ?? "legacy"}`);
  console.log(`[production-d1] target DB — account=${prepared.resources.account_id}; name=${databaseName}; id=${prepared.resources.d1.database_id}; worker=${prepared.generated.name}`);
  console.log(`[production-d1] recovery bookmark — ${bookmark}`);
  console.log(`[production-d1] counts — directory=${snapshot.directoryProfiles}; organizations=${snapshot.helpOrganizations}; resources=${snapshot.partnerResources}; memberships=${snapshot.partnerMemberships}; missingDirectory=${snapshot.missingDirectoryAnchors}; missingOrganizations=${snapshot.missingOrganizationAnchors}`);
}

async function apply(targetMigration) {
  const prepared = await prepareScopedMigration({ targetMigration });
  assertCredentialContract(prepared.resources);
  const internal = await readJson(".production-d1/preflight-internal.json");
  invariant(internal.targetMigration === targetMigration, "Preflight target does not match requested target");
  invariant(internal.databaseId === prepared.resources.d1.database_id, "Preflight database does not match canonical target");
  invariant(internal.targetMigrationSha256 === prepared.targetMigrationSha256, "Target migration content changed after preflight");
  // Guard against ledger/schema drift between the protected read-only preflight
  // and the only remote mutation. Never blindly trust a stored preflight report.
  const liveHistory = migrationHistory(prepared.resources.d1.database_name, prepared.configPath);
  const liveSchema = schemaState(prepared.resources.d1.database_name, prepared.configPath);
  const liveState = targetState(liveHistory, liveSchema, targetMigration, prepared.selection.selected);
  invariant(JSON.stringify(liveState.historyNames) === JSON.stringify(internal.historyNames)
    && liveState.targetApplied === internal.targetApplied,
    "Production D1 changed after preflight; refusing apply");
  if (prepared.selection.targetIndex === 126) {
    const latest = geminiSchedulerSettingsSnapshot(prepared.resources.d1.database_name, prepared.configPath,
      liveSchema, internal.geminiSchedulerBefore?.columns);
    assertGeminiSchedulerSettingsPreserved(internal.geminiSchedulerBefore, latest);
  }
  assert0127NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0128NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0129NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0130NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0131NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0132NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0133NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0134NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0135NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0136NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0137NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0138NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assert0139NotAlreadyApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  assertContentHistory0151NotApplied(targetMigration, internal.targetApplied || liveState.targetApplied);
  if (prepared.selection.targetIndex === 135) {
    invariant(scalarCount(prepared.resources.d1.database_name, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_publish_attempts WHERE state='SENDING'") === 0,
      "0135 in-flight publisher claim appeared since preflight");
    assertFacebookRetryPreserved(internal.facebookRetryBefore,
      facebookRetryPreservationSnapshot(prepared.resources.d1.database_name, prepared.configPath));
  }
  if (prepared.selection.targetIndex === 129) {
    invariant(scalarCount(prepared.resources.d1.database_name, prepared.configPath,
      "SELECT COUNT(*) AS count FROM gemini_manual_background_jobs WHERE status IN ('QUEUED','RUNNING')") === 0,
      "0129 active queue changed after preflight; refusing APPLY");
  }
  if (internal.targetApplied) {
    console.log(`[production-d1] ${targetMigration} is already applied; apply is a no-op`);
    return;
  }
  runWrangler([
    "d1", "migrations", "apply", prepared.resources.d1.database_name,
    "--remote",
    "--config", prepared.configPath,
  ]);
}

function assertPreservedResources(beforeRows, afterRows) {
  const after = new Map(afterRows.map((row) => [row.id, row]));
  for (const row of beforeRows) {
    invariant(after.has(row.id), `Existing canonical resource disappeared: ${row.id}`);
    invariant(JSON.stringify(after.get(row.id)) === JSON.stringify(row), `Existing canonical resource identity changed: ${row.id}`);
  }
}


/**
 * 0144 is a schema-only migration. The public website and background jobs can
 * legitimately edit unrelated D1 tables between preflight and postflight.
 * Instead of comparing mutable cross-domain snapshots, verify the approved
 * DDL-only SQL, exact migration history and complete live schema.
 */
export function assert0144AdditiveOnlySql(source) {
  const statements = String(source).replace(/--[^\n]*/g, "")
    .split(";").map(statement => statement.trim().replace(/\s+/g, " ")).filter(Boolean);
  const expected = [
    /^ALTER TABLE managed_articles ADD COLUMN social_caption TEXT NOT NULL DEFAULT ''$/i,
    /^ALTER TABLE facebook_image_posts ADD COLUMN article_id INTEGER REFERENCES managed_articles\(id\) ON DELETE SET NULL$/i,
    /^CREATE UNIQUE INDEX IF NOT EXISTS facebook_image_posts_article_idx ON facebook_image_posts\(article_id\) WHERE article_id IS NOT NULL$/i,
    /^ALTER TABLE facebook_image_posts ADD COLUMN article_image_mode TEXT NOT NULL DEFAULT 'photo' CHECK\(article_image_mode IN \('photo','graphic'\)\)$/i,
    /^ALTER TABLE facebook_image_posts ADD COLUMN article_include_link INTEGER NOT NULL DEFAULT 1 CHECK\(article_include_link IN \(0,1\)\)$/i,
  ];
  invariant(statements.length === expected.length && statements.every((statement,index) => expected[index].test(statement)),
    "0144 verification requires exact additive-only canonical DDL, without table writes");
  return true;
}

async function verify(targetMigration) {
  const prepared = await prepareScopedMigration({ targetMigration });
  assertCredentialContract(prepared.resources);
  const internal = await readJson(".production-d1/preflight-internal.json");
  invariant(internal.targetMigration === targetMigration, "Preflight target does not match verification target");
  invariant(internal.targetMigrationSha256 === prepared.targetMigrationSha256, "Target migration content changed after preflight");
  const databaseName = prepared.resources.d1.database_name;
  const history = migrationHistory(databaseName, prepared.configPath);
  const schema = schemaState(databaseName, prepared.configPath);
  const state = targetState(history, schema, targetMigration, prepared.selection.selected);
  invariant(state.targetApplied, `Target migration is still not recorded as applied: ${targetMigration}`);
  assertExactMigrationHistory(state.historyNames, prepared.selection.selected, "Postflight");
  assertTargetSchema(schema, targetMigration);
  const targetIndex = migrationIndex(targetMigration);
  if (targetIndex === 144) {
    // 0144's five DDL-only statements cannot change legacy row values. The
    // production site remains live: unrelated events, partners, and directory
    // records may change while the migration workflow is running.
    const sql = await fs.readFile(path.join(repoRoot, "drizzle", targetMigration), "utf8");
    assert0144AdditiveOnlySql(sql);
    const orphanCount = scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_posts p WHERE p.article_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM managed_articles a WHERE a.id=p.article_id)");
    invariant(orphanCount === 0, "0144 found orphaned Facebook article links");
    const invalidOptions = scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_posts WHERE article_image_mode NOT IN ('photo','graphic') OR article_include_link NOT IN (0,1)");
    invariant(invalidOptions === 0, "0144 found invalid article image or link flags");
    if (!internal.targetApplied) {
      const newHistory = state.historyNames.filter(name => !new Set(internal.historyNames).has(name));
      invariant(newHistory.length === 1 && newHistory[0] === targetMigration,
        "0144 postflight must record exactly its own migration");
    }
    await writeJson(".production-d1/postflight-report.json", {
      targetMigration,
      targetMigrationSha256: prepared.targetMigrationSha256,
      databaseName,
      databaseId: prepared.resources.d1.database_id,
      verifiedAt: new Date().toISOString(),
      targetApplied: true,
      latestAppliedMigration: state.historyNames.at(-1),
      postflight: "PASS",
      verificationMode: "schema-and-live-integrity",
      sourceRunTargetApplied: internal.targetApplied,
      orphanedArticleLinks: orphanCount,
      invalidFacebookOptions: invalidOptions,
      note: "0144 modifies only schema. Mutable unrelated tables are not compared across time.",
    });
    console.log("[production-d1] 0144 postflight PASS — canonical history, exact schema, additive DDL and live article-link integrity");
    return;
  }
  if (targetIndex === 136) {
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM gemini_global_control WHERE id=1 AND state='RUNNING' AND revision=0") === 1,
      "0136 singleton control row is not in safe initial RUNNING state");
  }
  if (targetIndex === 138 && !internal.targetApplied)
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM article_notion_editorial_outbox") === 0,
      "0138 must initialize an empty writeback recovery journal");
  if (targetIndex === 139 && !internal.targetApplied)
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM service_catalog_notion_auto_attempts") === 0,
      "0139 must initialize an empty Services V3 auto attempt journal");
  if (targetIndex === 141) {
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM quality_missing_cursors WHERE area IN ('services','events','help')") === 3,
      "0141 must initialize one durable cursor for each quality-data area");
  }
  if (targetIndex === 142) {
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM quality_missing_scans WHERE status NOT IN ('UNKNOWN','RUNNING','SUCCESS','FAILED','SKIPPED')") === 0,
      "0142 scan history contains invalid states");
  }
  if (targetIndex === 144) {
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM managed_articles") === internal.articleRowsBefore,
      "0144 must preserve all existing article rows");
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_posts") === internal.facebookPostsBefore,
      "0144 must preserve all existing Facebook image posts");
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM facebook_image_posts WHERE article_id IS NOT NULL OR article_image_mode <> 'photo' OR article_include_link <> 1") === 0,
      "0144 must start with no linked Facebook articles and safe default photo/link values");
  }
  if (targetIndex === 135)
    assertFacebookRetryPreserved(internal.facebookRetryBefore,
      facebookRetryPreservationSnapshot(databaseName, prepared.configPath));
  let geminiSchedulerSettingsCount = null;
  if (targetIndex === 126) {
    const snapshot = geminiSchedulerSettingsSnapshot(databaseName, prepared.configPath,
      schema, internal.geminiSchedulerBefore?.columns);
    assertGeminiSchedulerSettingsPreserved(internal.geminiSchedulerBefore, snapshot);
    geminiSchedulerSettingsCount = snapshot.count;
    invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM gemini_automation_settings WHERE weekly_day IS NOT NULL AND (typeof(weekly_day) != 'integer' OR weekly_day NOT BETWEEN 1 AND 7)") === 0,
      "weekly_day contains a value outside NULL or ISO 1-7");
    if (!internal.targetApplied) invariant(scalarCount(databaseName, prepared.configPath,
      "SELECT COUNT(*) AS count FROM gemini_automation_settings WHERE weekly_day IS NOT NULL") === 0,
      "0126 must initialize weekly_day to NULL for every existing setting");
  }
  if (targetIndex >= 123) {
    const afterPreservation = additiveRolloutPreservationSnapshot(databaseName, prepared.configPath,
      schema, internal.additivePreservationBefore?.columns);
    assertAdditiveRolloutPreserved(internal.additivePreservationBefore, afterPreservation);
    if (!internal.targetApplied && targetIndex === 123) {
      for (const [table, columns] of Object.entries(ROLLOUT_ADDRESS_FIELDS)) {
        const changed = scalarCount(databaseName, prepared.configPath,
          `SELECT COUNT(*) AS count FROM "${table}" WHERE ${columns.map(column => `"${column}" <> ''`).join(" OR ")}`);
        invariant(changed === 0, `0123 is additive only; nonempty structured address values found in ${table}`);
      }
    }
    if (!internal.targetApplied && targetIndex === 124)
      invariant(scalarCount(databaseName, prepared.configPath,
        "SELECT COUNT(*) AS count FROM gemini_notion_review_locks") === 0,
        "0124 lock table must be empty immediately after first apply");
    if (!internal.targetApplied && targetIndex === 125)
      invariant(scalarCount(databaseName, prepared.configPath,
        "SELECT COUNT(*) AS count FROM gemini_category_prompts") === 0,
        "0125 prompt table must be empty immediately after first apply");
    if (!internal.targetApplied && targetIndex === 127)
      invariant(scalarCount(databaseName, prepared.configPath,
        "SELECT COUNT(*) AS count FROM gemini_notion_created_pages") === 0,
        "0127 receipt table must be empty immediately after first apply");
    if (!internal.targetApplied && targetIndex === 128)
      invariant(scalarCount(databaseName, prepared.configPath,
        "SELECT COUNT(*) AS count FROM facebook_image_posts") === 0,
        "0128 Facebook image posts table must be empty immediately after first apply");
    if (targetIndex >= 130 && targetIndex <= 132) {
      invariant(scalarCount(databaseName, prepared.configPath,
        "SELECT COUNT(*) AS count FROM facebook_image_posts") === internal.facebookPostsBefore,
        `0${targetIndex} unexpectedly changed existing Facebook image posts count`);
      if (targetIndex === 132 && !internal.targetApplied) {
        invariant(scalarCount(databaseName, prepared.configPath,
          "SELECT COUNT(*) AS count FROM facebook_image_posts WHERE direct_publish_consent<>0 OR direct_consent_at IS NOT NULL OR direct_consent_by IS NOT NULL") === 0,
          "0132 must initialize every owner consent to DENY with empty audit fields");
      }
      if (targetIndex === 131 && !internal.targetApplied) {
        invariant(scalarCount(databaseName, prepared.configPath,
          "SELECT COUNT(*) AS count FROM facebook_image_posts WHERE deleted_at IS NOT NULL OR deleted_by IS NOT NULL") === 0,
          "0131 must initialize new trash fields to NULL for all existing posts");
      }
      if (targetIndex === 130 && !internal.targetApplied) {
        for (const table of ["facebook_image_publisher_settings", "facebook_image_publish_attempts"])
          invariant(scalarCount(databaseName, prepared.configPath,
            `SELECT COUNT(*) AS count FROM ${table}`) === 0,
            "0130 new Facebook publisher tables must start empty: " + table);
      }
    }
  }

  if (targetIndex === 133 && !internal.targetApplied) {
    for (const table of ["service_catalog_admin_options", "service_profile_option_choices", "service_profile_property_values"])
      invariant(scalarCount(databaseName, prepared.configPath, `SELECT COUNT(*) AS count FROM "${table}"`) === 0,
        "0133 new service catalog table must begin empty: " + table);
  }

  const after = dataSnapshot(databaseName, prepared.configPath);
  const before = internal.before;
  invariant(after.directoryProfiles === before.directoryProfiles, "directory_profiles count changed unexpectedly");
  invariant(after.helpOrganizations === before.helpOrganizations, "help_organizations count changed unexpectedly");
  invariant(after.partnerMemberships === before.partnerMemberships, "partner_memberships count changed unexpectedly");
  invariant(after.membershipDigest === before.membershipDigest, "Partner memberships changed unexpectedly");
  invariant(after.missingDirectoryAnchors === 0, "Directory profiles without canonical resource anchor remain");
  invariant(after.missingOrganizationAnchors === 0, "Help organizations without canonical resource anchor remain");
  invariant(after.duplicateDirectoryAnchors === 0, "Duplicate directory canonical resources detected after migration");
  invariant(after.duplicateOrganizationAnchors === 0, "Duplicate organization canonical resources detected after migration");
  invariant(after.orphanedResources === 0, "Orphaned canonical resources detected after migration");
  const expectedResourceCount = before.partnerResources + before.missingDirectoryAnchors + before.missingOrganizationAnchors;
  invariant(after.partnerResources === expectedResourceCount,
    `partner_resources count mismatch: expected ${expectedResourceCount}, got ${after.partnerResources}`);
  assertPreservedResources(before.resourceRows, after.resourceRows);

  if (!internal.targetApplied) {
    const beforeNames = new Set(internal.historyNames);
    const newlyApplied = state.historyNames.filter((name) => !beforeNames.has(name));
    invariant(
      newlyApplied.length === 1 && newlyApplied[0] === targetMigration,
      `Unexpected migrations applied with target: ${newlyApplied.join(", ") || "<none>"}`,
    );
  }

  const reviewCount = scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM profile_reviews");
  if (targetIndex === 62 && !internal.targetApplied) {
    invariant(reviewCount === 0, "profile_reviews must remain empty on first 0062 foundation rollout");
  }
  if (targetIndex >= 63) {
    invariant(
      reviewCount === internal.reviewCountBefore,
      `profile_reviews count changed unexpectedly: before=${internal.reviewCountBefore}, after=${reviewCount}`,
    );
    const partnerRebuildAfter = partnerRebuildSnapshot(databaseName, prepared.configPath);
    invariant(
      partnerRebuildAfter.outboxCount === internal.partnerRebuildBefore.outboxCount
        && partnerRebuildAfter.outboxDigest === internal.partnerRebuildBefore.outboxDigest,
      "partner_notification_outbox data changed unexpectedly",
    );
    invariant(
      partnerRebuildAfter.auditCount === internal.partnerRebuildBefore.auditCount
        && partnerRebuildAfter.auditDigest === internal.partnerRebuildBefore.auditDigest,
      "partner_audit_events data changed unexpectedly",
    );
  }

  
  let geoFoundation = null;
  if (targetIndex >= 64) {
    const geoCount = scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM geo_points");
    if (targetIndex === 64 && !internal.targetApplied) {
      invariant(geoCount === 0, "0064 is schema-only; geo_points must remain empty immediately after migration");
    }
    if (targetIndex > 64) {
      invariant(
        geoCount === internal.geoCountBefore,
        `geo_points count changed unexpectedly: before=${internal.geoCountBefore}, after=${geoCount}`,
      );
    }
    geoFoundation = {
      geoCount,
      schemaOnlyMigration: targetIndex === 64,
      preservedFromPreflight: targetIndex > 64 ? geoCount === internal.geoCountBefore : null,
    };
  }

  let partnerAuthPreservation = null;
  let partnerH3Integrity = null;
  if (targetIndex >= 70) {
    if (requiresExactPartnerAuthPreservation(targetMigration, internal.targetApplied)) {
      const partnerAuthAfter = partnerAuthPreservationSnapshot(databaseName, prepared.configPath);
      assertPartnerAuthPreserved(internal.partnerAuthBefore, partnerAuthAfter);
      partnerAuthPreservation = partnerAuthAfter;
    }
    partnerH3Integrity = partnerH3IntegritySnapshot(databaseName, prepared.configPath);
    assertPartnerH3Integrity(partnerH3Integrity);
  }

  let tavilyEventRoot = null;
  if (targetIndex >= 86) {
    tavilyEventRoot = tavilyEventRootState(databaseName, prepared.configPath);
    assertTavilyEventCadenceState(tavilyEventRoot);
  }

  let partnerContactProfileCount = null;
  if (targetIndex >= 69) {
    partnerContactProfileCount = scalarCount(databaseName, prepared.configPath, "SELECT COUNT(*) AS count FROM partner_account_profiles");
    if (targetIndex === 69 && !internal.targetApplied) {
      invariant(partnerContactProfileCount === 0, "0069 is schema/onboarding foundation only; partner_account_profiles must be empty immediately after migration");
    }
  }

  await writeJson(".production-d1/postflight-report.json", {
    targetMigration,
    targetMigrationSha256: prepared.targetMigrationSha256,
    applied: true,
    latestAppliedMigration: state.historyNames.at(-1) ?? null,
    databaseName,
    databaseId: prepared.resources.d1.database_id,
    accountId: prepared.resources.account_id,
    workerName: prepared.generated.name,
    verifiedTargetIndex: targetIndex,
    archivedAt: true,
    reviewTables: REVIEW_TABLES,
    reviewIndexes: REVIEW_INDEXES,
    reviewTriggers: REVIEW_TRIGGERS,
    reviewCount,
    reviewCountPreserved: targetIndex >= 63 ? reviewCount === internal.reviewCountBefore : true,
    partnerRebuildPreserved: targetIndex >= 63,
    partnerClaims: targetIndex >= 63 ? {
      tables: PARTNER_CLAIM_TABLES,
      indexes: PARTNER_CLAIM_INDEXES,
      triggers: PARTNER_CLAIM_TRIGGERS,
    } : null,
    partnerProfileChanges: targetIndex >= 65 ? {
      table: "partner_profile_change_metadata",
      indexes: PARTNER_PROFILE_CHANGE_INDEXES,
    } : null,
    partnerNewProfiles: targetIndex >= 66 ? {
      table: "partner_new_profile_metadata",
      indexes: PARTNER_NEW_PROFILE_INDEXES,
    } : null,
    partnerEvents: targetIndex >= 67 ? {
      table: "partner_event_submission_metadata",
      indexes: PARTNER_EVENT_INDEXES,
      notionSyncColumns: ["inbound_locked_at", "inbound_lock_reason"],
    } : null,
    partnerCommercial: targetIndex >= 68 ? {
      tables: ["partner_commercial_agreements", "partner_entitlements"],
      indexes: PARTNER_COMMERCIAL_INDEXES,
    } : null,
    partnerContactProfile: targetIndex >= 69 ? {
      table: "partner_account_profiles",
      indexes: PARTNER_CONTACT_PROFILE_INDEXES,
      count: partnerContactProfileCount,
      encryptedColumns: ["contact_name_ciphertext", "phone_ciphertext", "relationship_ciphertext"],
      auditActions: ["CONTACT_PROFILE_COMPLETED", "CONTACT_PROFILE_UPDATED"],
    } : null,
    partnerMultimethodAuth: targetIndex >= 70 ? {
      tables: PARTNER_MULTIMETHOD_AUTH_TABLES,
      uniqueIndexes: PARTNER_MULTIMETHOD_AUTH_INDEXES,
      notificationTypes: ["AUTH_MAGIC_LINK", "PASSWORD_RESET"],
      resetTokenStorage: {
        table: "resource_access_tokens",
        purpose: "PARTNER_PASSWORD_RESET",
        uniqueIndex: "resource_access_tokens_hash_unique",
        lookupIndex: "resource_access_tokens_subject_purpose_idx",
      },
      auditActions: ["PASSWORD_SET", "PASSWORD_CHANGED", "PASSWORD_RESET_COMPLETED", "GOOGLE_IDENTITY_LINKED"],
      preservation: partnerAuthPreservation,
      integrity: partnerH3Integrity,
    } : null,
    historyVerifiedThrough: targetMigration,
    rolloutReadinessBeforeApply: internal.rolloutReadiness ?? null,
    additiveRolloutPreservation: targetIndex >= 123 ? "PASS" : null,
    structuredAddressSchema: targetIndex >= 123 ? "PASS" : null,
    geminiNotionReviewLocksSchema: targetIndex >= 124 ? "PASS" : null,
    geminiCategoryPromptsSchema: targetIndex >= 125 ? "PASS" : null,
    geminiSchedulerWeeklyDaySchema: targetIndex >= 126 ? "PASS" : null,
    geminiSchedulerSettingsPreserved: targetIndex === 126 ? "PASS" : null,
    facebookImagePostsSchema: targetIndex >= 128 ? "PASS" : null,
    facebookImagePublisherSchema: targetIndex >= 130 ? "PASS" : null,
    geminiSchedulerSettingsCount,
    dynamicEntityIdentity: targetIndex >= 109 ? {
      indexes: DYNAMIC_ENTITY_IDENTITY_INDEXES,
    } : null,
    tavilyEventRoot: targetIndex >= 86 ? {
      rootKey: "tavily-sk-dog-events",
      enabled: false,
      reviewStatus: "PENDING",
      cadenceMinutes: 2880,
      queryCooldownMinutes: 2880,
      invariantsVerified: true,
    } : null,
    geoFoundation,
    counts: safeCounts(after),
    dataIntegrity: "PASS",
    canonicalResourcesPreserved: "PASS",
    resourceBackfill: targetIndex === 62 ? "PASS" : "NOT_APPLICABLE",
    unexpectedMigrationsApplied: false,
  });

  console.log(`[production-d1] verification PASS — ${targetMigration} applied; archived_at=yes; reviewTables=${REVIEW_TABLES.length}; reviewCount=${reviewCount}`);
  if (geoFoundation) console.log(`[production-d1] geo schema PASS — geo_points=${geoFoundation.geoCount}; schemaOnly=${geoFoundation.schemaOnlyMigration}`);
  console.log(`[production-d1] canonical resources PASS — missingDirectory=0; missingOrganizations=0; resources=${after.partnerResources}; memberships preserved=${after.partnerMemberships}`);
}


function geoReadinessSnapshot(databaseName, configPath) {
  const geoTotal = scalarCount(databaseName, configPath, "SELECT COUNT(*) AS count FROM geo_points");
  const geoByTarget = d1Execute(databaseName, configPath,
    "SELECT target_type,COUNT(*) AS count FROM geo_points GROUP BY target_type ORDER BY target_type");
  const geoByStatus = d1Execute(databaseName, configPath,
    "SELECT geocode_status,COUNT(*) AS count FROM geo_points GROUP BY geocode_status ORDER BY geocode_status");
  const geoByVisibility = d1Execute(databaseName, configPath,
    "SELECT COALESCE(public_visibility,'UNCLASSIFIED') AS public_visibility,COUNT(*) AS count FROM geo_points GROUP BY COALESCE(public_visibility,'UNCLASSIFIED') ORDER BY public_visibility");
  const publicResolvedCurrent = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count FROM geo_points
    WHERE public_visibility IN ('EXACT_PUBLIC','APPROXIMATE_PUBLIC')
      AND geocode_status='RESOLVED'
      AND latitude IS NOT NULL AND longitude IS NOT NULL
      AND resolved_source_fingerprint IS NOT NULL
      AND source_fingerprint=resolved_source_fingerprint
  `);
  const publicDirectoryEligible = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count
    FROM geo_points g JOIN directory_profiles d ON d.id=g.directory_profile_id
    WHERE g.target_type='DIRECTORY_PROFILE'
      AND g.public_visibility IN ('EXACT_PUBLIC','APPROXIMATE_PUBLIC')
      AND g.geocode_status='RESOLVED'
      AND g.latitude IS NOT NULL AND g.longitude IS NOT NULL
      AND g.resolved_source_fingerprint IS NOT NULL
      AND g.source_fingerprint=g.resolved_source_fingerprint
      AND d.status='published' AND d.archived_at IS NULL AND d.online=0
  `);
  const publicOrganizationEligible = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count
    FROM geo_points g
    JOIN organization_locations l ON l.id=g.organization_location_id
    JOIN help_organizations o ON o.id=l.organization_id
    WHERE g.target_type='ORGANIZATION_LOCATION'
      AND g.public_visibility IN ('EXACT_PUBLIC','APPROXIMATE_PUBLIC')
      AND g.geocode_status='RESOLVED'
      AND g.latitude IS NOT NULL AND g.longitude IS NOT NULL
      AND g.resolved_source_fingerprint IS NOT NULL
      AND g.source_fingerprint=g.resolved_source_fingerprint
      AND o.status='PUBLISHED' AND o.archived_at IS NULL
  `);
  const publicEventEligible = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count
    FROM geo_points g JOIN managed_events e ON e.id=g.managed_event_id
    WHERE g.target_type='MANAGED_EVENT'
      AND g.public_visibility IN ('EXACT_PUBLIC','APPROXIMATE_PUBLIC')
      AND g.geocode_status='RESOLVED'
      AND g.latitude IS NOT NULL AND g.longitude IS NOT NULL
      AND g.resolved_source_fingerprint IS NOT NULL
      AND g.source_fingerprint=g.resolved_source_fingerprint
      AND e.status='published' AND e.cancelled=0 AND e.region<>'Online'
      AND COALESCE(e.end_date,e.start_date) >= date('now')
  `);
  const publicMapEligible = {
    directoryProfiles: publicDirectoryEligible,
    organizationLocations: publicOrganizationEligible,
    activePhysicalEvents: publicEventEligible,
    total: publicDirectoryEligible + publicOrganizationEligible + publicEventEligible,
  };

  const sensitiveExactPublic = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count
    FROM geo_points g JOIN directory_profiles d ON d.id=g.directory_profile_id
    WHERE g.target_type='DIRECTORY_PROFILE'
      AND g.public_visibility='EXACT_PUBLIC'
      AND g.geocode_status='RESOLVED'
      AND d.category IN ('${SENSITIVE_DIRECTORY_CATEGORIES.join("','")}')
  `);
  const legalSeatExactPublic = scalarCount(databaseName, configPath, `
    SELECT COUNT(*) AS count
    FROM geo_points g JOIN organization_locations l ON l.id=g.organization_location_id
    WHERE g.target_type='ORGANIZATION_LOCATION'
      AND l.role='LEGAL_SEAT'
      AND g.public_visibility='EXACT_PUBLIC'
      AND g.geocode_status='RESOLVED'
  `);
  const hiddenWithCoordinates = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM geo_points WHERE public_visibility='HIDDEN' AND (latitude IS NOT NULL OR longitude IS NOT NULL)");
  const unclassifiedWithCoordinates = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM geo_points WHERE public_visibility IS NULL AND (latitude IS NOT NULL OR longitude IS NOT NULL)");

  const sourceDirectory = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM directory_profiles WHERE status='published' AND archived_at IS NULL AND online=0");
  const sourceOrganizationLocations = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM organization_locations l JOIN help_organizations o ON o.id=l.organization_id WHERE o.status='PUBLISHED' AND o.archived_at IS NULL");
  const sourceEvents = scalarCount(databaseName, configPath,
    "SELECT COUNT(*) AS count FROM managed_events WHERE status='published' AND cancelled=0 AND region<>'Online' AND COALESCE(end_date,start_date) >= date('now')");

  return {
    schemaReady: true,
    geoTotal,
    geoByTarget,
    geoByStatus,
    geoByVisibility,
    publicResolvedCurrent,
    publicMapEligible,
    privacy: {
      sensitiveExactPublic,
      legalSeatExactPublic,
      hiddenWithCoordinates,
      unclassifiedWithCoordinates,
    },
    sources: {
      directoryProfiles: sourceDirectory,
      organizationLocations: sourceOrganizationLocations,
      activePhysicalEvents: sourceEvents,
      total: sourceDirectory + sourceOrganizationLocations + sourceEvents,
    },
  };
}

async function geoReadiness(targetMigration) {
  invariant(migrationIndex(targetMigration) >= 64, "Geo readiness requires target migration 0064 or later");
  const prepared = await prepareScopedMigration({ targetMigration });
  assertCredentialContract(prepared.resources);
  const databaseName = prepared.resources.d1.database_name;
  const history = migrationHistory(databaseName, prepared.configPath);
  const schema = schemaState(databaseName, prepared.configPath);
  const historyNames = history.map((row) => String(row.name));
  const schemaRecorded = historyNames.includes("0064_geo_foundation.sql");
  const schemaObjectPresent = objectMap(schema.objects).get("geo_points")?.type === "table";

  if (!schemaRecorded || !schemaObjectPresent) {
    const report = {
      checkedAt: new Date().toISOString(),
      targetMigration: "0064_geo_foundation.sql",
      databaseName,
      databaseId: prepared.resources.d1.database_id,
      schemaReady: false,
      latestAppliedMigration: historyNames.at(-1) ?? null,
      historyRecorded: schemaRecorded,
      geoTablePresent: schemaObjectPresent,
      dataReady: false,
      dataReadinessReason: "GEO_SCHEMA_NOT_APPLIED",
    };
    await writeJson(".production-d1/geo-readiness-report.json", report);
    console.log(`[production-d1] geo readiness — schemaReady=false; latest=${report.latestAppliedMigration ?? "<none>"}`);
    return report;
  }

  assertTargetSchema(schema, "0064_geo_foundation.sql");
  const snapshot = geoReadinessSnapshot(databaseName, prepared.configPath);
  invariant(snapshot.privacy.sensitiveExactPublic === 0, "P1 privacy blocker: sensitive directory category has EXACT_PUBLIC resolved coordinates");
  invariant(snapshot.privacy.legalSeatExactPublic === 0, "P1 privacy blocker: LEGAL_SEAT has EXACT_PUBLIC resolved coordinates");
  invariant(snapshot.privacy.hiddenWithCoordinates === 0, "P1 privacy blocker: HIDDEN geo rows contain coordinates");
  invariant(snapshot.privacy.unclassifiedWithCoordinates === 0, "P1 privacy blocker: unclassified geo rows contain coordinates");

  const report = {
    checkedAt: new Date().toISOString(),
    targetMigration: "0064_geo_foundation.sql",
    databaseName,
    databaseId: prepared.resources.d1.database_id,
    latestAppliedMigration: historyNames.at(-1) ?? null,
    ...snapshot,
    dataReady: snapshot.publicMapEligible.total > 0,
    dataReadinessReason: snapshot.publicMapEligible.total > 0 ? "PUBLIC_CANONICAL_MAP_ROWS_AVAILABLE" : "NO_PUBLIC_CANONICAL_MAP_ROWS",
  };
  await writeJson(".production-d1/geo-readiness-report.json", report);
  console.log(`[production-d1] geo readiness — sources=${snapshot.sources.total}; geoRows=${snapshot.geoTotal}; publicResolved=${snapshot.publicResolvedCurrent}; publicCanonical=${snapshot.publicMapEligible.total}; dataReady=${report.dataReady}`);
  return report;
}

async function runCli() {
  const command = process.argv[2];
  const targetMigration = process.env.TARGET_MIGRATION || DEFAULT_TARGET_MIGRATION;
  if (command === "prepare") {
    const prepared = await prepareScopedMigration({ targetMigration });
    console.log(`[production-d1] prepared ${prepared.selection.selected.length} migrations through ${targetMigration}; excluded future: ${prepared.selection.excludedFuture.join(", ") || "<none>"}`);
    return;
  }
  if (command === "preflight") return preflight(targetMigration);
  if (command === "apply") return apply(targetMigration);
  if (command === "verify") return verify(targetMigration);
  if (command === "geo-readiness") return geoReadiness(targetMigration);
  throw new Error("Usage: node scripts/production-d1-migrate.mjs <prepare|preflight|apply|verify|geo-readiness>");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runCli();
}
