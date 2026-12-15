-- Anonymous aggregate entry channels for Psipedia. Additive only.
-- Separately reviewed and applied on an authorized deployment; never run through generic production backlogs.
-- No visitor/session rows, no raw referrer or query data, no history backfill.

CREATE TABLE site_analytics_entry_channels_hourly (
  bucket_hour TEXT NOT NULL,
  path TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('google', 'facebook', 'facebook-tagged', 'other', 'direct-unknown')),
  entry_views INTEGER NOT NULL DEFAULT 0 CHECK (entry_views >= 0),
  PRIMARY KEY (bucket_hour, path, channel)
);
