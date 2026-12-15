-- Additive anonymous counts of selected link clicks. Not purchase or registration outcomes.
-- Separately reviewed and applied on an authorized deployment; never run through generic production backlogs.
-- No visitor/session rows, no link destination or query data, no history backfill.

CREATE TABLE site_analytics_actions_hourly (
  bucket_hour TEXT NOT NULL,
  path TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('event-registration', 'related-content', 'affiliate')),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  PRIMARY KEY (bucket_hour, path, action)
);
