-- Optional beta labels only; no media, original filename, free text or identity.
-- Apply only after reviewed deployment approval.
CREATE TABLE IF NOT EXISTS dog_voice_feedback (
  id TEXT PRIMARY KEY NOT NULL,
  deletion_hash TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dog_voice_feedback_created_at ON dog_voice_feedback(created_at);
