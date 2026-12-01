# Profile sync retirement — step 1/10

Base: merged PR #1643 (43327929f2ae27976d156a155a9684b36fee470f).
This inventory is a code audit, not a live D1 inspection or authorization to execute SQL.

## Runtime changes
- Canonical local draft deletion no longer checks directory_notion_sync, event_notion_sync or notion_agenda_sync. Existing local lifecycle receipts, atomic deletes, partner and media checks are retained.
- Partner event moderation and partner canonical workflow no longer update event_notion_sync.
- Admin record lifecycle no longer queries/cleans old profile mappings; article mappings and breed mapping cleanup remain.
- Four unused V2 profile transport contracts removed (adoption, eshop, help case, lost found).
- Migration tooling distinguishes historical migrations through 0185 from future migrations for retired profile-specific schema checks. Historical numbered SQL files are untouched; future migration dispatch and full compatibility remain to be verified against a cleaned schema.
- Worker, article sync, Facebook integration, catalog sync, Gemini direct-D1 path, canonical SQL and partner review state are not replaced.

## Candidate SQL objects for a later step (not approved for DROP)
| Table | Remaining references / status |
|---|---|
| directory_notion_sync | Historical directory audits, one-time import, breeder cutover/reset scripts; inspect remaining foreign keys and historical tooling |
| event_notion_sync | Removed from partner and local deletion paths; historical migration checks and editorial audit |
| eshop_notion_sync | Historical migration checks and editorial audit |
| notion_agenda_sync | Removed from runtime lifecycle; historical Help preflight, editorial audit, one-time cleanup |
| notion_agenda_targets | Historical profile mapping metadata and historical migration/cleanup scripts |
| directory_service_notion_relation_sync | Historical directory backfill audit and migration 0140; distinct from retained service catalog mirror |

These candidates are based on the earlier inventory and repository references. Confirm current existence and dependencies with a read-only D1 schema inventory before any future deletion. No DROP statements are supplied or executed in this PR.

## Retain
- article_notion_sync, article_notion_editorial_outbox, notion_webhook_inbox, notion_discovery_cursor, notion_field_authority and notion_transfer_audit: surviving article / shared integrations.
- breed_notion_sync and breed_notion_workcopy_links: article-to-breed relation identity. breed_notion_extra_fields and breed_notion_controlled_values: local typed content.
- gemini_notion_review_locks: also used by service-catalog durable lease; gemini_notion_created_pages: existing Gemini attribution/editor origin.
- admin_record_tombstones and admin_record_publication_guards: shared lifecycle.
- All canonical content, partner membership/claims/review, service catalog and selections, Facebook data, Gemini direct-D1 data.

## Open audit items
The following historical/manual tools still reference retired objects or removed JSON columns; they are not certified runnable against today's cleaned production schema:
- scripts/production-editorial-storage-readonly.mjs and scripts/production-editorial-cleanup-readiness.mjs
- lib/help-sql-schema-preflight.mjs and lib/help-sql-cutover-readiness.mjs
- scripts/directory-0170-backfill-readonly.mjs
- scripts/production-d1-breeder-link-reset.mjs and scripts/production-d1-breeder-cutover.mjs
- scripts/production-directory-onetime-notion-import.mjs and historical maintenance/help-legacy-140.sql
- Remaining historical tests, CI references, review-lock helper naming and shared NOTION_PROFILE_AUTHORITY_MODE references require separation of active article/content/partner behavior from retired transport code.

Step 1 is partially implemented; full repo cleanup and green CI are not yet established. No production D1 or Notion changes, no merge, no new sync mechanism.
