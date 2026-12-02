-- V4 step 4: manual rollout only. Stable identity, no content or history.
CREATE TABLE notion_profile_v4_identity_links (
  agenda TEXT NOT NULL CHECK (agenda IN ('directory','breeds','events','adoptions','lost-found','organizations','other-help','eshops')),
  profile_id INTEGER NOT NULL CHECK (profile_id > 0),
  notion_page_id TEXT NOT NULL COLLATE NOCASE CHECK (length(notion_page_id)=36),
  PRIMARY KEY (agenda, profile_id),
  UNIQUE (notion_page_id)
);
