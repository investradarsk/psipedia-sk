-- Isolated local SEARCH-1 fixtures, never apply to production.
DELETE FROM managed_articles WHERE slug LIKE 'search-scope-e2e-%';
INSERT INTO managed_articles (
  slug,title,excerpt,category,portal_section,portal_subpage,status,accent,author,intro,takeaway,
  created_at,updated_at,published_at,created_by,updated_by
) VALUES
('search-scope-e2e-dental','ScopeArticleQA zúbky šteniatka','Zubná hygiena šteniatka','Zdravie','steniatka','hygiena','published','forest','Redakcia Psipedia','Test hygieny','Test', '2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','local-ci','local-ci'),
('search-scope-e2e-feeding','ScopeArticleQA krmivo šteniatka','Kŕmenie šteniatka','Výživa','steniatka','krmenie','published','forest','Redakcia Psipedia','Test kŕmenia','Test','2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','local-ci','local-ci'),
('search-scope-e2e-adult','ScopeArticleQA zúbky dospelého psa','Zubná hygiena dospelého psa','Zdravie','starostlivost','srst-a-hygiena','published','forest','Redakcia Psipedia','Test zdravia','Test','2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','2026-09-28T12:00:00.000Z','local-ci','local-ci');
