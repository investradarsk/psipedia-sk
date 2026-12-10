-- MANUAL PROPOSAL ONLY: assign a numbered migration after checking main.
-- Do not run during step 4. Install paused, seed in step 5, enable only
-- after new worker deploy, body migration, identity recovery and smoke tests.
CREATE TABLE IF NOT EXISTS article_full_snapshot_control (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1))
);
INSERT OR IGNORE INTO article_full_snapshot_control(id,enabled) VALUES(1,0);

-- Transaction-local echo marker. The internal D1 writer inserts and removes
-- this single marker in the SAME D1 batch as article + relation writes.
-- It is never committed or shared across independent transactions.
CREATE TABLE IF NOT EXISTS article_full_snapshot_inbound_context (
  id INTEGER PRIMARY KEY CHECK(id=1)
);
CREATE TABLE IF NOT EXISTS article_full_snapshot_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  direction TEXT NOT NULL CHECK(direction IN('admin','notion')),
  identity_key TEXT NOT NULL,
  article_id INTEGER,
  notion_page_id TEXT,
  event_key TEXT UNIQUE,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','running','done')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL,
  lease_until INTEGER,
  lease_token TEXT,
  last_error TEXT,
  completed_at INTEGER,
  CHECK((direction='admin' AND article_id IS NOT NULL) OR (direction='notion' AND notion_page_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS article_full_snapshot_jobs_pending ON article_full_snapshot_jobs(state,available_at,id);
CREATE INDEX IF NOT EXISTS article_full_snapshot_jobs_identity ON article_full_snapshot_jobs(identity_key,state,id);
CREATE INDEX IF NOT EXISTS article_full_snapshot_jobs_article ON article_full_snapshot_jobs(article_id,direction,state);

CREATE TRIGGER IF NOT EXISTS article_snapshot_admin_insert
AFTER INSERT ON managed_articles
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||NEW.id,NEW.id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=NEW.id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=NEW.id AND state='pending');
END;
CREATE TRIGGER IF NOT EXISTS article_snapshot_admin_update
AFTER UPDATE OF slug,title,excerpt,category,portal_section,portal_subpage,news_category,status,accent,author,author_profile_id,intro,intro_rich_text_json,takeaway,takeaway_rich_text_json,sources_json,blocks_json,image_url,image_key,image_display,image_focus_x,image_focus_y,thumbnail_display_json,detail_display_json,image_alt,image_caption,image_credit,image_credit_url,reading_minutes,social_caption,published_at,content_updated_at,show_updated_label,seo_title,meta_description,canonical_url,noindex,focus_keyword,og_title,og_description,og_image_url,og_image_key ON managed_articles
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||NEW.id,NEW.id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=NEW.id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=NEW.id AND state='pending');
END;
CREATE TRIGGER IF NOT EXISTS article_snapshot_topics_insert
AFTER INSERT ON article_topic_assignments
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||NEW.article_id,NEW.article_id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=NEW.article_id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=NEW.article_id AND state='pending');
END;
CREATE TRIGGER IF NOT EXISTS article_snapshot_topics_delete
AFTER DELETE ON article_topic_assignments
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||OLD.article_id,OLD.article_id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=OLD.article_id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=OLD.article_id AND state='pending');
END;
CREATE TRIGGER IF NOT EXISTS article_snapshot_breeds_insert
AFTER INSERT ON breed_article_relations
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||NEW.article_id,NEW.article_id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=NEW.article_id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=NEW.article_id AND state='pending');
END;
CREATE TRIGGER IF NOT EXISTS article_snapshot_breeds_delete
AFTER DELETE ON breed_article_relations
WHEN (SELECT enabled FROM article_full_snapshot_control WHERE id=1)=1
 AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_inbound_context WHERE id=1)
BEGIN
  INSERT INTO article_full_snapshot_jobs(direction,identity_key,article_id,available_at)
  SELECT 'admin','a:'||OLD.article_id,OLD.article_id,unixepoch()
  WHERE EXISTS (SELECT 1 FROM managed_articles WHERE id=OLD.article_id)
    AND NOT EXISTS (SELECT 1 FROM article_full_snapshot_jobs WHERE direction='admin' AND article_id=OLD.article_id AND state='pending');
END;


-- One verified, complete baseline per identity, independent of status.
-- No baseline is established by an unverified import or a queued job.
CREATE TABLE IF NOT EXISTS article_full_snapshot_verified (
  article_id INTEGER PRIMARY KEY,
  notion_page_id TEXT NOT NULL UNIQUE,
  admin_digest TEXT NOT NULL,
  notion_digest TEXT NOT NULL,
  verified_at TEXT NOT NULL
);
-- Append-only recovery records. Save both full editor snapshots BEFORE
-- any destructive transfer. A conflict is recoverable, not silent loss.
CREATE TABLE IF NOT EXISTS article_full_snapshot_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  notion_page_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN('admin','notion','concurrent','unseeded')),
  admin_digest TEXT NOT NULL,
  notion_digest TEXT NOT NULL,
  admin_snapshot_json TEXT NOT NULL,
  notion_snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(article_id,notion_page_id,admin_digest,notion_digest)
);
CREATE INDEX IF NOT EXISTS article_full_snapshot_revisions_article ON article_full_snapshot_revisions(article_id,id);
