-- Local public regression CI only. Never apply to remote D1.
-- Keep >1,000 real published profiles so sitemap size and pagination stay tested.
WITH RECURSIVE profiles(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM profiles WHERE n<1100)
INSERT OR REPLACE INTO directory_profiles
(slug,name,category,status,excerpt,description,city,region,created_at,updated_at,published_at,created_by,updated_by)
SELECT 'public-regression-'||n, 'Testovací profil '||n, CASE (n % 10) WHEN 0 THEN 'veterinari' WHEN 1 THEN 'treneri' WHEN 2 THEN 'kynologicke-kluby' WHEN 3 THEN 'chovatelske-kluby' WHEN 4 THEN 'chovatelske-stanice' WHEN 5 THEN 'salony-a-sluzby' WHEN 6 THEN 'hotely-a-opatrovanie' WHEN 7 THEN 'vencenie' WHEN 8 THEN 'fyzioterapia' WHEN 9 THEN 'dalsie-sluzby' END, 'published',
'Lokálny testovací profil', 'Lokálny testovací profil pre verejné regresné testy.',
'Bratislava', 'Bratislavský kraj', datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci'
FROM profiles;
INSERT OR REPLACE INTO managed_events
(slug,title,excerpt,event_type,status,start_date,end_date,city,region,organizer,description,cancelled,created_at,updated_at,published_at,created_by,updated_by)
VALUES ('public-regression-exhibition','Testovacia výstava psov','Lokálna výstava','Výstava','published',date('now','+30 days'),date('now','+31 days'),'Nitra','Nitriansky kraj','Testovací klub','Lokálna výstava pre regresné testy.',0,datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci'),
('public-regression-past','Minulá výstava psov','Lokálna výstava','Výstava','published',date('now','-30 days'),date('now','-29 days'),'Nitra','Nitriansky kraj','Testovací klub','Lokálna výstava pre regresné testy.',0,datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci');

-- Deterministic news archive: more than one 16-item page in the same category.
WITH RECURSIVE news(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM news WHERE n<20)
INSERT OR REPLACE INTO managed_articles
(slug,title,excerpt,category,portal_section,news_category,status,intro,takeaway,created_at,updated_at,published_at,created_by,updated_by)
SELECT 'public-regression-news-'||n, 'Testovacia správa Labrador '||n, 'Lokálna správa pre archív', 'Zdravie', 'novinky','veda-a-zdravie','published',
'Lokálny testovací článok.', 'Testovacia správa.', datetime('now'),datetime('now'),datetime('now','-'||n||' minutes'),'local-ci','local-ci'
FROM news;

-- More than the former 200-item cap; older published article must remain
-- searchable and reachable even when every newer page is filled.
WITH RECURSIVE archive(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM archive WHERE n<220)
INSERT OR REPLACE INTO managed_articles
(slug,title,excerpt,category,portal_section,portal_subpage,status,intro,takeaway,created_at,updated_at,published_at,created_by,updated_by)
SELECT 'public-regression-archive-'||n, 'Testovací článok zdravie '||n, 'Lokálny článok pre archív', 'Zdravie', 'starostlivost','zdravie','published',
'Lokálny testovací článok.', 'Testovacia správa.', datetime('now'),datetime('now'),datetime('now','-'||n||' minutes'),'local-ci','local-ci'
FROM archive;
INSERT OR REPLACE INTO managed_articles
(slug,title,excerpt,category,portal_section,news_category,status,intro,takeaway,created_at,updated_at,published_at,created_by,updated_by)
VALUES ('public-regression-jinny','Jinny – Čuchajúca fenka','Dávny príbeh s výrazným menom.','Život so psom','novinky','zo-sveta','published','Lokálny príbeh.','Testovacia správa.',datetime('now','-2 years'),datetime('now','-2 years'),datetime('now','-2 years'),'local-ci','local-ci');

WITH RECURSIVE shows(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM shows WHERE n<25)
INSERT OR REPLACE INTO managed_events
(slug,title,excerpt,event_type,status,start_date,end_date,city,region,organizer,description,cancelled,created_at,updated_at,published_at,created_by,updated_by)
SELECT 'public-regression-show-'||n, 'Testovacia budúca výstava '||n, 'Lokálna výstava','Výstava','published',date('now','+'||n||' days'),date('now','+'||n||' days'),'Nitra','Nitriansky kraj','Testovací klub','Lokálna výstava pre test stránkovania.',0,datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci'
FROM shows;
WITH RECURSIVE cases(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM cases WHERE n<25)
INSERT OR REPLACE INTO help_cases
(slug,title,category,status,excerpt,description,organization,city,region,action_label,resolved,created_at,updated_at,published_at,created_by,updated_by)
SELECT 'public-regression-help-'||n,'Testovacia dočasná opatera '||n,'docasna-opatera','published','Lokálny prípad','Lokálny prípad pre stránkovanie.','Testovací útulok','Nitra','Nitriansky kraj','Pomôcť',0,datetime('now'),datetime('now','-'||n||' minutes'),datetime('now'),'local-ci','local-ci'
FROM cases;
