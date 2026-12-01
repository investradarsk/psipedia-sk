-- Add ordered media keys while keeping the legacy cover columns intact.
ALTER TABLE facebook_image_posts ADD COLUMN gallery_keys_json TEXT NOT NULL DEFAULT '[]';
