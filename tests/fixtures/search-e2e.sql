DELETE FROM directory_profiles WHERE slug LIKE 'search-e2e-%';

WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 505
)
INSERT INTO directory_profiles (
  slug, name, category, status, excerpt, description, services_json,
  city, district, region, search_text,
  created_at, updated_at, published_at, created_by, updated_by
)
SELECT
  'search-e2e-vet-' || printf('%03d', n),
  'SEARCH E2E Ambulancia ' || printf('%03d', n),
  'veterinari',
  'published',
  'Lokálny SEARCH-1 testovací veterinárny profil.',
  'Deterministický profil používaný iba v izolovanej lokálnej CI databáze.',
  '["Preventívna starostlivosť"]',
  'Trnava',
  'Trnava',
  'Trnavský kraj',
  'search e2e ambulancia ' || printf('%03d', n) || ' veterinar veterina trnava preventivna starostlivost',
  '2026-09-28T12:00:00.000Z',
  '2026-09-28T12:00:00.000Z',
  '2026-09-28T12:00:00.000Z',
  'search-e2e@psipedia.local',
  'search-e2e@psipedia.local'
FROM seq;

INSERT INTO directory_profiles (
  slug, name, category, status, excerpt, description, services_json,
  city, district, region, search_text,
  created_at, updated_at, published_at, created_by, updated_by
) VALUES (
  'search-e2e-target-506',
  'SEARCH E2E Zzz Veterina 506',
  'veterinari',
  'published',
  'Profil za historickou 500-položkovou hranicou.',
  'Musí zostať nájditeľný presným názvom bez ohľadu na poradie v adresári.',
  '["Pohotovosť"]',
  'Trnava',
  'Trnava',
  'Trnavský kraj',
  'search e2e zzz veterina 506 veterinar trnava pohotovost',
  '2026-09-28T12:00:00.000Z',
  '2026-09-28T12:00:00.000Z',
  '2026-09-28T12:00:00.000Z',
  'search-e2e@psipedia.local',
  'search-e2e@psipedia.local'
);


INSERT INTO directory_profiles (
  slug, name, category, status, excerpt, description, services_json,
  city, district, region, search_text,
  created_at, updated_at, published_at, created_by, updated_by
) VALUES
(
  'search-e2e-trainer-trnava',
  'SEARCH E2E Tréner Trnava',
  'treneri',
  'published',
  'Lokálny SEARCH-2 testovací tréner.',
  'Deterministický profil pre zmenu typu a lokalitného filtra.',
  '["Základný výcvik","Socializácia"]',
  'Trnava',
  'Trnava',
  'Trnavský kraj',
  'search e2e trener trnava zakladny vycvik socializacia',
  '2026-09-29T20:00:00.000Z',
  '2026-09-29T20:00:00.000Z',
  '2026-09-29T20:00:00.000Z',
  'search-e2e@psipedia.local',
  'search-e2e@psipedia.local'
),
(
  'search-e2e-trainer-nitra',
  'SEARCH E2E Tréner Nitra',
  'treneri',
  'published',
  'Lokálny SEARCH-2 testovací tréner.',
  'Deterministický profil pre históriu URL filtrov.',
  '["Základný výcvik","Privolanie"]',
  'Nitra',
  'Nitra',
  'Nitriansky kraj',
  'search e2e trener nitra zakladny vycvik privolanie',
  '2026-09-29T20:00:00.000Z',
  '2026-09-29T20:00:00.000Z',
  '2026-09-29T20:00:00.000Z',
  'search-e2e@psipedia.local',
  'search-e2e@psipedia.local'
);

INSERT INTO directory_profiles (slug,name,category,status,excerpt,description,services_json,city,district,region,search_text,created_at,updated_at,published_at,created_by,updated_by) VALUES
('search-e2e-scope-city','ScopeQA Mestská ambulancia','veterinari','published','Preventívna veterinárna starostlivosť o psy.','ScopeQA','[]','Trnava','Trnava','Trnavský kraj','scopeqa',datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci'),
('search-e2e-scope-district','ScopeQA Okresná ambulancia','veterinari','published','Veterinárna ambulancia pre psy.','ScopeQA','[]','Biely Kostol','Trnava','Trnavský kraj','scopeqa',datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci'),
('search-e2e-scope-region','ScopeQA Hospodárske zvieratá','veterinari','published','Veterinárne služby pre farmy a veľkochovy hospodárskych zvierat.','ScopeQA','[]','Veľký Meder','Dunajská Streda','Trnavský kraj','scopeqa',datetime('now'),datetime('now'),datetime('now'),'local-ci','local-ci');


-- The review-catalog UI test uses the real section route. SEARCH-1's clean
-- local D1 has no production-managed sections, so seed the public landing.
INSERT OR IGNORE INTO portal_section_settings (
  slug,label,eyebrow,description,intro,subpages_json,position,visible,updated_at,updated_by
) VALUES (
  'recenzie','Recenzie a testy','Skúsenosti používateľov','Recenzie služieb a produktov.',
  'Vyberte službu podľa skúseností.','[]',9,1,datetime('now'),'local-ci'
);
