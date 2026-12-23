-- Isolated admin test records; no real customer accounts or checkout contacts.
-- Apply only after reviewed deployment approval.
CREATE TABLE IF NOT EXISTS admin_shop_test_records (
  owner_key TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
