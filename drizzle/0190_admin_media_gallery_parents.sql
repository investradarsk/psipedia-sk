ALTER TABLE admin_media_library_galleries
  ADD COLUMN parent_id TEXT REFERENCES admin_media_library_galleries(id) ON DELETE RESTRICT
  CHECK (parent_id IS NULL OR (id <> 'favorites' AND parent_id <> 'favorites' AND parent_id <> id));

CREATE INDEX admin_media_library_galleries_parent_idx ON admin_media_library_galleries(parent_id);
