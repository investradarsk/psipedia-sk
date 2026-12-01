# Profile sync retirement — step 1/10 (PR #1646)

Base: merged PR #1643 (43327929f2ae27976d156a155a9684b36fee470f). Work only on `notion-profile-sync-v4-cleanup`. No production D1 / Notion operation, merge, or V4 implementation is authorized by this audit.

## Runtime separation

- Local draft deletion and Admin lifecycle no longer read or delete the six obsolete profile mapping tables. Existing atomic lifecycle receipts, canonical relations, media handling and partner checks remain.
- Partner event moderation and canonical partner workflow no longer write event_notion_sync.
- Old V2 adoption, e-shop, generic Help and lost-found transport contracts, breed field-delta/presence/safe-patch helpers and standalone Directory Notion review lock removed; existing local partner-review SQL, content fields and canonical breed helpers remain.
- Removed retired Directory/Event/E-shop data-source binding declarations from runtime types and Wrangler configuration. Article and both breed identity source IDs remain; Facebook and service catalog configuration remain.
- Removed misleading remote review/unlock/writeback messages, the legacy breed/e-shop review-clear confirmation, and stale profile sync display fields in Admin. Local Odkontrolované and partner ownership are not replaced.
- Kept article publication, writeback, webhook, and shared Notion request helpers, including the legacy-named NOTION_PROFILE_AUTHORITY_MODE compatibility option. Some existing local duplicate/publication/review/media features also consult that compatibility option. It is not a profile transport or a dependency on any of the retired tables; do not activate or rename it indiscriminately.
- No new sync mechanism, protection, scheduling or production data write.

## Six candidate tables: exact historical DDL and known remaining references

| Table | Historical migrations and SQL dependencies | Non-runtime references retained |
|---|---|---|
| directory_notion_sync | 0098; FK directory_profile_id -> directory_profiles(id) ON DELETE CASCADE; indexes directory_notion_sync_last_synced_idx and directory_notion_sync_psipedia_updated_idx; 0181 unified_scope_directory_notion_sync_insert/delete/update | Historical production migration verification; offline editorial inventory/cleanup assessment; Directory 0170 backfill and one-time import fixtures |
| event_notion_sync | 0047; FK event_id -> managed_events(id) ON DELETE CASCADE; 0067 added inbound lock columns; 0108 added psipedia_updated_at and event_notion_sync_psipedia_updated_idx; 0179 notion_event_admin_field_receipt; 0181 unified_scope_event_notion_sync_insert/delete/update | Historical production migration verification and offline editorial inventory/cleanup assessment |
| eshop_notion_sync | 0102; FK eshop_id -> managed_eshops(id) ON DELETE CASCADE; indexes eshop_notion_sync_last_synced_idx and eshop_notion_sync_psipedia_updated_idx; 0181 unified_scope_eshop_notion_sync_insert/delete/update | Historical production migration verification and offline editorial inventory/cleanup assessment |
| notion_agenda_sync | 0108; PRIMARY KEY(agenda,notion_page_id), UNIQUE(agenda,entity_id); indexes notion_agenda_sync_last_synced_idx and notion_agenda_sync_psipedia_updated_idx; 0181 unified_scope_notion_agenda_sync_insert/delete/update | Historical production migration verification, offline editorial/Help cutover fixtures, historical scripts/maintenance/help-legacy-140.sql |
| notion_agenda_targets | 0108; agenda PRIMARY KEY, unique data_source_id | Historical migration checks and historical scripts/maintenance/help-legacy-140.sql |
| directory_service_notion_relation_sync | 0140; FK directory_profile_id -> directory_profiles(id) ON DELETE CASCADE; unique notion_page_id; index idx_directory_service_notion_relation_page | Historical migration verification and Directory 0170 backfill fixtures; NOT service_catalog_notion_auto_attempts or canonical service selections |

These are outbound FKs from the technical child tables, not authority to delete canonical records. The historical trigger definitions are retained; the owner reported their production removal before this PR. No live production D1 schema inventory was run here. Verify physical existence, inbound FKs, and remaining views/triggers separately before manual DROP.

## Historical tools versus current production

- Removed obsolete breeder reset/cutover scripts and their two dispatch workflows; removed the standalone Notion breed compact migration executable. Historical migration and local SQL tests remain.
- Removed all production dispatch inputs and credentialed jobs from production-editorial-storage-readonly.yml, production-help-sql-cutover.yml and directory-0170-backfill-readonly.yml; only historical offline fixtures remain.
- The historic scripts production-editorial-storage-readonly.mjs, production-editorial-cleanup-readiness.mjs, production-help-sql-cutover.mjs, directory-0170-backfill-readonly.mjs and production-directory-onetime-notion-import.mjs no longer have an executable CLI entrypoint; their fixture code is retained to verify earlier data migrations, not to operate on current D1.
- The historical Help cutover assessment describes the old mapping table explicitly. The current Help schema preflight no longer requires notion_agenda_sync.
- Historical maintenance/help-legacy-140.sql is evidence of a past one-time operation, not a numbered migration or current procedure. Do not execute it against the cleaned D1.
- Historical migrations are byte-for-byte unchanged. No new numbered migration is added. Existing production migration runner checks historical physical schema through 0185; post-0185 targets must not require retired profile-only tables. Future targets still need their own explicit migration approval/schema contract in the existing runner, not automatic production authorization.

## Offline verification

- tests/production-d1-migration.test.mjs checks the entire app/components/worker/lib/db source tree for dependencies on the 19 retired/candidate tables, excluding the specifically identified historical Help fixture; it also checks that the retired profile source IDs are absent from Wrangler.
- scripts/validate-clean-d1.mjs first validates the complete unchanged numbered chain on local D1. Then, only on that disposable local D1, it removes the 22 historical triggers, the 13 previously removed tables and the six candidates, checks retained schema objects and content/integration row counts, confirms the old migration ledger has not been changed and stages/applies a synthetic next migration to managed_events. It verifies the new column, migration history and retained row counts. The probe exists only under the local test staging directory; never apply to production.
- The 13 previous drops reproduced by this test: notion_manual_transfer_field_results, notion_manual_transfer_items, notion_manual_transfer_runs, notion_directory_admin_edit_intent, notion_event_admin_edit_intent, notion_help_admin_edit_intent, notion_help_admin_writeback_outbox, notion_unified_admin_field_edits, notion_unified_field_state, notion_unified_manual_fence, notion_unified_recovery_cursor, notion_unified_scope_invalidation, notion_profile_field_baselines.
- The 22 historical trigger names are derived from migrations 0179, 0181 and 0182: unified_scope_{directory_notion_sync,event_notion_sync,eshop_notion_sync,breed_notion_workcopy_links,notion_agenda_sync}_{insert,delete,update} (15), unified_scope_admin_review_insert/delete (2), unified_scope_directory_review_insert/delete/update (3), notion_event_admin_field_receipt (1), breed_workonly_publish_requires_known_values (1).
- GitHub Actions results are attached to the PR head; no production integration test or live D1 inspection is claimed.

## Later manual SQL — not executed, not a migration

First inspect the actual production schema with read-only SQL. The result should contain only the candidate table definitions and their indexes; inspect any view/trigger or foreign key from another table before proceeding.

```sql
WITH candidates(name) AS (
  VALUES ('directory_notion_sync'), ('event_notion_sync'), ('eshop_notion_sync'),
         ('notion_agenda_sync'), ('notion_agenda_targets'),
         ('directory_service_notion_relation_sync')
)
SELECT DISTINCT s.type, s.name, s.tbl_name, s.sql
FROM sqlite_schema AS s
JOIN candidates AS c ON s.tbl_name = c.name OR instr(lower(coalesce(s.sql,'')), c.name) > 0
ORDER BY s.type, s.name;

WITH candidates(name) AS (
  VALUES ('directory_notion_sync'), ('event_notion_sync'), ('eshop_notion_sync'),
         ('notion_agenda_sync'), ('notion_agenda_targets'),
         ('directory_service_notion_relation_sync')
)
SELECT s.name AS referencing_table, f."table" AS referenced_table, f."from" AS referencing_column
FROM sqlite_schema AS s JOIN pragma_foreign_key_list(s.name) AS f
JOIN candidates AS c ON f."table" = c.name
WHERE s.type = 'table'
ORDER BY s.name, f."table";
```

Only after owner approval, deployed code verification, recoverable backup/checkpoint, and confirmation that no remaining objects depend on these tables, a separately authorized manual D1 cleanup may use:

```sql
DROP TABLE IF EXISTS directory_service_notion_relation_sync;
DROP TABLE IF EXISTS directory_notion_sync;
DROP TABLE IF EXISTS event_notion_sync;
DROP TABLE IF EXISTS eshop_notion_sync;
DROP TABLE IF EXISTS notion_agenda_sync;
DROP TABLE IF EXISTS notion_agenda_targets;
```

Do not delete or alter historical migration ledger rows. Indexes belonging to the six tables disappear with their tables. Do not re-drop any unrelated trigger. Verify the table absence and preserved canonical/content/integration counts afterwards.

## Explicitly retained

Article sync/outbox, article publication lifecycle and breed relations; article and Facebook webhook handlers; catalog Services V3 and canonical profile choices; local Gemini D1 discovery/creation and historical attribution; admin review state, partner membership/claims/reviews, local publication and deletion lifecycle; canonical profile content and all numbered migrations. In particular retain article_notion_sync, article_notion_editorial_outbox, breed_notion_sync, breed_notion_workcopy_links, breed_notion_extra_fields, breed_notion_controlled_values, breed_article_relations, notion_webhook_inbox, notion_discovery_cursor, notion_field_authority, notion_transfer_audit, service_catalog_notion_auto_attempts, gemini_notion_review_locks, gemini_notion_created_pages, admin_record_tombstones and admin_record_publication_guards.

GEMINI_HTTP_402 is out of scope. Step 2/10 is out of scope. PR remains Draft and unmerged.
