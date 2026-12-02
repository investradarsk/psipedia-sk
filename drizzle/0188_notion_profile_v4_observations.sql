-- V4 step 3: manual rollout only. No content writes, no automatic activation.
-- The old profile sync state does not establish a V4 Notion observation.
-- Hashes only, to distinguish a changed remote property from pre-existing differences.
CREATE TABLE notion_profile_v4_observed (
  page_id TEXT NOT NULL,
  property_id TEXT NOT NULL,
  value_hash TEXT NOT NULL,
  PRIMARY KEY (page_id, property_id)
);
--> statement-breakpoint
-- Static mappings remain in the existing contract. This is only for future
-- service columns; immutable ID survives renaming and retirement.
CREATE TABLE notion_profile_v4_service_columns (
  service_id TEXT PRIMARY KEY NOT NULL,
  property_id TEXT NOT NULL UNIQUE
);
