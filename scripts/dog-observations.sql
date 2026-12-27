-- Local research database only. Never run as a production D1 migration.
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS observation_v2(
 id INTEGER PRIMARY KEY,
 pipeline TEXT NOT NULL,
 duration_ms INTEGER NOT NULL CHECK(duration_ms BETWEEN 1 AND 60000),
 offset_ms INTEGER NOT NULL CHECK(offset_ms>=0),
 context TEXT NOT NULL,
 reported_dogs INTEGER CHECK(reported_dogs BETWEEN 0 AND 99),
 partition TEXT NOT NULL DEFAULT 'review' CHECK(partition IN ('review','reference')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE IF NOT EXISTS measurement_v2(
 id INTEGER PRIMARY KEY,
 observation INTEGER NOT NULL REFERENCES observation_v2 ON DELETE CASCADE,
 start_ms INTEGER NOT NULL CHECK(start_ms>=0),
 end_ms INTEGER NOT NULL CHECK(end_ms>=start_ms),
 kind TEXT NOT NULL CHECK(kind IN ('body','sound','scene','reaction')),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 UNIQUE(observation,start_ms,kind)
) STRICT;
CREATE TRIGGER IF NOT EXISTS observation_clock BEFORE INSERT ON measurement_v2
WHEN NEW.end_ms>(SELECT duration_ms FROM observation_v2 WHERE id=NEW.observation)
BEGIN SELECT RAISE(ABORT,'outside observation'); END;
CREATE TABLE IF NOT EXISTS annotation_v2(
 id INTEGER PRIMARY KEY,
 measurement INTEGER NOT NULL REFERENCES measurement_v2 ON DELETE CASCADE,
 provenance TEXT NOT NULL CHECK(provenance IN ('user','reviewer')),
 reviewer TEXT NOT NULL CHECK(length(reviewer) BETWEEN 1 AND 80),
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 512),
 revision INTEGER NOT NULL CHECK(revision>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(measurement,provenance,reviewer,revision)
) STRICT;
CREATE VIEW IF NOT EXISTS quality_v2 AS
WITH latest AS (
 SELECT *,row_number() OVER(PARTITION BY measurement,reviewer ORDER BY revision DESC) AS position
 FROM annotation_v2 WHERE provenance='reviewer'
)
SELECT m.id,count(l.id) AS reviewers,
 CASE WHEN count(l.id)<2 THEN 'pending'
      WHEN count(DISTINCT l.label)>1 THEN 'disagreement'
      ELSE 'agreement' END AS status
 FROM measurement_v2 m LEFT JOIN latest l ON m.id=l.measurement AND l.position=1 GROUP BY m.id;
PRAGMA user_version=2;
