-- Article review links: independent of article status and Notion synchronization.
CREATE TABLE article_authorizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL REFERENCES managed_articles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash) = 64),
  article_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','changes_requested','revoked')),
  responded_at TEXT,
  feedback TEXT NOT NULL DEFAULT '',
  CHECK(length(feedback) <= 5000)
);
CREATE INDEX article_authorizations_article_idx ON article_authorizations(article_id, id DESC);
CREATE UNIQUE INDEX article_authorizations_pending_idx ON article_authorizations(article_id) WHERE status = 'pending';
