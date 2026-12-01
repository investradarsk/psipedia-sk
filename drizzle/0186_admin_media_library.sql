-- Central admin media catalogue; existing content URLs and R2 objects are untouched.
CREATE TABLE admin_media_library_items (
  object_key TEXT PRIMARY KEY NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','image/avif')),
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  uploaded_at TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  alt_text TEXT NOT NULL DEFAULT '',
  credit TEXT NOT NULL DEFAULT '',
  credit_url TEXT NOT NULL DEFAULT '',
  width INTEGER CHECK (width > 0),
  height INTEGER CHECK (height > 0),
  sha256 TEXT,
  archived_at TEXT
);
CREATE INDEX admin_media_library_recent_idx ON admin_media_library_items(archived_at, uploaded_at DESC, object_key);
CREATE INDEX admin_media_library_hash_idx ON admin_media_library_items(sha256);
CREATE TABLE admin_media_library_galleries (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  source_prefix TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE admin_media_library_members (
  gallery_id TEXT NOT NULL REFERENCES admin_media_library_galleries(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL REFERENCES admin_media_library_items(object_key) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  PRIMARY KEY (gallery_id, object_key)
);
CREATE INDEX admin_media_library_members_order_idx ON admin_media_library_members(gallery_id,sort_order,object_key);
CREATE INDEX admin_media_library_members_key_idx ON admin_media_library_members(object_key);
INSERT INTO admin_media_library_galleries(id,name,source_prefix) VALUES
 ('articles','Články','articles'),('authors','Autori','authors'),('breeds','Plemená','breeds'),
 ('events','Podujatia','events'),('directory','Adresár služieb','directory'),('help','Pomoc psom','help'),
 ('lost-found','Stratené a nájdené psy','lost-found'),('eshops','E-shopy','eshops'),
 ('section-visuals','Bannery a grafika','section-visuals'),('facebook-images','Facebook','facebook-images'),
 ('infographics','Infografiky',NULL);
