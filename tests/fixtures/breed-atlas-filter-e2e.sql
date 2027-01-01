-- Synthetic records only for a disposable local D1 CI environment.
INSERT INTO managed_breeds (
  slug,name,status,fci_number,fci_group,fci_section,fci_section_number,origin,group_name,import_key,
  size,weight,lifespan,coat,intro,character,needs,created_at,updated_at,published_at,created_by,updated_by
) VALUES
  ('ci-atlas-cuvac','CI Atlas Čuvač','published',900001,1,'Ovčiarske psy','1','Slovensko','Ovčiarske','ci-atlas-900001','veľký','','','','Fixture CI','','','2026-01-01','2026-01-01','2026-01-01','ci','ci'),
  ('ci-atlas-kopov','CI Atlas Kopov','published',900002,6,'Duriče','1','Slovensko','Duriče','ci-atlas-900002','stredný','','','','Fixture CI','','','2026-01-01','2026-01-01','2026-01-01','ci','ci'),
  ('ci-atlas-retriever','CI Atlas Retriever','published',900003,8,'Retrievery','1','Spojené kráľovstvo','Retrievery','ci-atlas-900003','stredný','','','','Fixture CI','','','2026-01-01','2026-01-01','2026-01-01','ci','ci'),
  ('ci-atlas-waterdog','CI Atlas Waterdog','published',900004,8,'Vodné psy','3','Portugalsko','Retrievery','ci-atlas-900004','stredný','','','','Fixture CI','','','2026-01-01','2026-01-01','2026-01-01','ci','ci');
