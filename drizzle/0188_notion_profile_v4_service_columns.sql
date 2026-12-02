-- V4 step 3: manual rollout only. Existing static bindings remain in the contract.
CREATE TABLE notion_profile_v4_service_columns (
  service_id TEXT PRIMARY KEY NOT NULL,
  property_id TEXT NOT NULL UNIQUE
);
