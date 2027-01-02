-- Isolated D1 fixtures only. Never apply to remote D1.
INSERT INTO directory_profiles(
  slug,name,category,status,excerpt,description,city,district,region,search_text,
  created_at,updated_at,published_at,created_by,updated_by
) VALUES
 ('e2e-emergency-scope-yes','E2E Emergency Scope YES','veterinari','published','Lokálny test pohotovosti.','Výlučne syntetický test.','Sabinov','Sabinov','Prešovský kraj','e2e emergency scope yes','2027-01-01','2027-01-01','2027-01-01','e2e@psipedia.local','e2e@psipedia.local'),
 ('e2e-emergency-scope-no','E2E Emergency Scope NO','veterinari','published','Lokálny test pohotovosti.','Výlučne syntetický test.','Trnava','Trnava','Trnavský kraj','e2e emergency scope no','2027-01-01','2027-01-01','2027-01-01','e2e@psipedia.local','e2e@psipedia.local'),
 ('e2e-emergency-scope-missing','E2E Emergency Scope MISSING','veterinari','published','Lokálny test pohotovosti.','Výlučne syntetický test.','Trnava','Trnava','Trnavský kraj','e2e emergency scope missing','2027-01-01','2027-01-01','2027-01-01','e2e@psipedia.local','e2e@psipedia.local');

INSERT INTO service_profile_option_choices(profile_id,option_id,choice,created_at,updated_at,created_by,updated_by)
SELECT id,'attr.vet.emergency',CASE slug WHEN 'e2e-emergency-scope-yes' THEN 'yes' ELSE 'no' END,
'2027-01-01','2027-01-01','e2e@psipedia.local','e2e@psipedia.local'
FROM directory_profiles WHERE slug IN('e2e-emergency-scope-yes','e2e-emergency-scope-no');

INSERT INTO directory_profile_filter_values(profile_id,category,filter_id,value_text,updated_at,updated_by)
SELECT id,'veterinari','veterinari.emergency',CASE slug WHEN 'e2e-emergency-scope-yes' THEN 'no' ELSE 'yes' END,
'2027-01-01','e2e@psipedia.local'
FROM directory_profiles WHERE slug IN('e2e-emergency-scope-yes','e2e-emergency-scope-no','e2e-emergency-scope-missing');
