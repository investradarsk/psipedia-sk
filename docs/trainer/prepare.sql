-- Apply once through the reviewed production migration procedure. No legacy tables changed.
CREATE TABLE IF NOT EXISTS trainer_versions (
  slug TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),
  state TEXT NOT NULL CHECK(state IN ('draft','verified','approved','published','withdrawn')),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  evidence TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(slug,revision)
);
CREATE INDEX IF NOT EXISTS trainer_state ON trainer_versions(state,slug,revision);
CREATE TABLE IF NOT EXISTS trainer_accounts (
  account TEXT PRIMARY KEY REFERENCES partner_accounts(id) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(substr(payload,1,3)='v1.' AND length(payload)<=700000)
);
CREATE TABLE IF NOT EXISTS trainer_queue (
  day TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL,
  proposal TEXT NOT NULL CHECK(json_valid(proposal)),
  handled INTEGER NOT NULL DEFAULT 0
);
