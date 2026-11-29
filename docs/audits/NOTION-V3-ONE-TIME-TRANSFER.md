# Notion → D1 V3: jednorazové vyrovnanie údajov (kroky 6–8)

## Rozsah a stav

Príprava, nie schválenie produkčného zápisu. D1 je jediný kanonický zdroj webu. Použiť iba existujúce V3 field transporty. Historický Directory one-time importer z 20.11.2026 nepoužiť: má odlišnú politiku prázdnych hodnôt a historický SQL kontrakt.

Poradie: directory, breeds, events, organizations, adoptions, lost-found, help-cases, eshops. Organizácie a plemená pred adopciami. Články, katalóg služieb ako samostatná agenda, FB obrázky a všetky nemapované polia mimo rozsahu. Mapované služby profilu sú súčasťou Adresára.

## 1. Predbežná inventúra (iba čítanie)

V produkčnej D1 konzole spustiť jednotlivo:

```sql
WITH inventory AS (
 SELECT 'directory' agenda,p.id,p.status,m.notion_page_id page
 FROM directory_profiles p LEFT JOIN directory_notion_sync m ON m.directory_profile_id=p.id
 UNION ALL SELECT 'breeds',p.id,p.status,m.work_notion_page_id
 FROM managed_breeds p LEFT JOIN breed_notion_workcopy_links m ON m.breed_id=p.id AND m.status='ACTIVE'
 UNION ALL SELECT 'events',p.id,p.status,m.notion_page_id
 FROM managed_events p LEFT JOIN event_notion_sync m ON m.event_id=p.id
 UNION ALL SELECT 'eshops',p.id,p.status,m.notion_page_id
 FROM managed_eshops p LEFT JOIN eshop_notion_sync m ON m.eshop_id=p.id
 UNION ALL SELECT 'organizations',p.id,p.status,m.notion_page_id
 FROM help_organizations p LEFT JOIN notion_agenda_sync m ON m.entity_id=p.id AND m.agenda='organizations'
 UNION ALL SELECT 'adoptions',p.id,p.status,m.notion_page_id
 FROM adoption_dogs p LEFT JOIN notion_agenda_sync m ON m.entity_id=p.id AND m.agenda='adoptions'
 UNION ALL SELECT 'lost-found',p.id,p.status,m.notion_page_id
 FROM lost_found_dog_reports p LEFT JOIN notion_agenda_sync m ON m.entity_id=p.id AND m.agenda='lost-found'
 UNION ALL SELECT 'help-cases',p.id,p.status,m.notion_page_id
 FROM help_cases p LEFT JOIN notion_agenda_sync m ON m.entity_id=p.id AND m.agenda='help-cases'
)
SELECT agenda,COUNT(*) total,COUNT(DISTINCT id) unique_ids,
 SUM(lower(status)='archived') archived,
 SUM(page IS NULL OR trim(page)='') unmapped,
 COUNT(DISTINCT NULLIF(trim(page),'')) distinct_pages
FROM inventory GROUP BY agenda ORDER BY agenda;
```

```sql
SELECT agenda,entity_id,started_at
FROM notion_unified_manual_fence ORDER BY agenda,entity_id;

SELECT agenda,status,COALESCE(reason,'BEZ_DOVODU') reason,COUNT(*) n
FROM notion_unified_field_state GROUP BY agenda,status,reason
ORDER BY agenda,status,reason;

SELECT entity_type,COUNT(*) reviewed
FROM admin_entity_reviews GROUP BY entity_type;

SELECT SUM(length(trim(COALESCE(reviewed_at,'')))>0) reviewed,
 SUM(unlock_pending=1) unlocking
FROM directory_profile_review_state;
```

Samostatne načítať úplný živý inventár Notionu zo všetkých ôsmich kanonických data sources (vrátane všetkých stránkovaných výsledkov), porovnať dvojice ID/Notion page ID, identifikovať duplicity, chýbajúce a nesprávne mapovanie, archív a tombstone. Len počty nestačia. Unmapped riešiť samostatným existujúcim create/identity workflow, bez automatického zmazania či vytvorenia počas tohto importu.

### Živý Notion predbežný inventár 29.11.2026 (read-only)

| Agenda | Počet | Bez ID | Unikátne neprázdne ID | Checkbox Odkontrolované |
|---|---:|---:|---:|---:|
| Adresár | 1844 | 2 | 1842 | 9 |
| Plemená | 345 | 0 | 345 | 1 |
| Podujatia | 226 | 0 | 226 | 0 |
| Organizácie | 163 | 1 | 162 | 0 |
| Adopcie | 48 | 0 | 48 | 0 |
| Stratené a nájdené | 21 | 0 | 21 | 1 |
| Ostatná pomoc | 238 | 0 | 238 | 1 |
| E-shopy | 6 | 0 | 6 | 1 |
| Spolu | 2891 | 3 | 2888 | 13 |

Notion SQL agregáty, nie úplné porovnanie identity s D1. Žiadna duplicita neprázdneho ID v rámci jednotlivých načítaných zdrojov; platnosť ID a mapovanie ešte nie sú overené. Checkbox je iba Notion mirror, skutočné locky určuje D1. Pri Pomoci psom a Stratených a nájdených sa kanonické data sources overili cez parent reálnych QA profilov (nie prázdny zdroj s jediným Name). D1 inventár ešte čaká na operátora.

## 2. Záloha a kontrola prostredia

Operátor pred apply overí správny Cloudflare účet, produkčné D1 ID, presný nasadený commit a migrácie. V autorizovanom termináli s produkčným wrangler configom:

```sh
umask 077
npx wrangler d1 time-travel info psipedia-sk-db --json > v3-pre-apply-bookmark.json
npx wrangler d1 export psipedia-sk-db --remote --output=v3-pre-apply.sql
sha256sum v3-pre-apply.sql > v3-pre-apply.sha256
```

Ak repo vyžaduje explicitný --config, použiť overenú produkčnú konfiguráciu ako pri existujúcom production-d1-migrate.mjs. Skontrolovať neprázdny bookmark a export, hash, čas, účet a DB. Uchovať bezpečne mimo Git, logov a verejných artefaktov. SQL export ani bookmark zatiaľ neboli vytvorené. Time Travel je obnovovací bod, nie nezávislá záloha. Samotný restore vyžaduje nové rozhodnutie; databázový rollback môže vrátiť nesúvisiace nové zmeny. R2 objekty nie sú súčasťou D1 zálohy; počas vyrovnania nemažeme staré objekty, prípadné nové uploady evidovať.

## 3. Simulácia

Po nasadení a schválení CI použiť autorizované Admin GET:
`/api/admin/notion-sync-overview?v3Preview=directory&id=0&offset=0`.
Pre každú agendu spracovať odpoveď a opakovať s presným next.id, next.offset a next.catalog (ak existuje), až po done=true. Nezamieňať done s úspechom; review a observation failures sumarizovať. Pri zmene katalógu/revízie, HTTP 409 alebo zlyhaní, nepreskakovať chybný profil; obnoviť od začiatku profilu. Jeden request max 4 polia. Výsledky sú len klasifikácie a interné ID, bez raw hodnôt. Štatistiku zapisovať mimo D1, do súkromného lokálneho reportu. Overiť pokrytie voči inventúre, nielen žurnálu. Dry-run neoveruje úspech budúceho SQL zápisu, downloadu alebo normalizátora. Nezapína V3 trvalo. Nezamknuté mapované profily využijú existujúce V3 validačné pravidlá; reviewed, partner, archív, tombstone a manuálne fence sa vylúčia. Ak akýkoľvek adapter potrebuje nepovolený SQL alebo Notion write, ide o REVIEW, nie o zhodu.

## 4. Podmienky začatia kroku 7

- Úspešné povinné CI a produkčná skúška malej vzorky (vrátane legitímneho vymazania, zachovania susedných polí, partner/review a chybného vstupu).
- Vyriešené alebo explicitne vylúčené staré manuálne rezervácie. Nikdy DELETE všetkých fence.
- Kompletný dry-run report: eligible, unchanged, pull, clear, review, unmapped, locked, orphaned/duplicate. Nulové neobjasnené rozdiely identity.
- Čerstvý bookmark a nezávislý export. Pozastaviť iba kolidujúce profilové automatizácie a plánovanie zmien v dotknutých agendách; články nie sú cieľom. Pred vypnutím/obnovením automatizácií zaznamenať pôvodný stav. Samostatný súhlas operátora pre produkčný apply.

## 5. Apply a pokračovanie po prerušení (krok 7, zatiaľ nespustené)

Použiť tie isté field transporty s novým pozorovaním, aktuálnou D1 revíziou, mapovaním, owner/fence kontrolou a reservation CAS. Žiadne SQL UPDATE generované z dry-run reportu. Pred každým zápisom znovu overiť aktuálny Notion a D1 stav. Zmenená identita alebo nová review/partner ochrana = preskočiť a zaznamenať. Platné prázdne polia preniesť, absent/wrong type/partial nie. Limity a backoff pre 429/5xx, sekvenčne na profile, s uloženým kurzorom a reportom mimo produkčných obsahových tabuliek. Po prerušení nový read-only audit posledného rozpracovaného profilu, žiadne replay payloadu. Neexistuje ešte samostatný produkčný apply runner; dopracovanie a autorizácia patria do kroku 7.

## 6. Postflight (krok 8)

Opakovať live field dry-run a porovnať skutočné hodnoty, nie iba status SYNCED. Samostatne reportovať chránené polia, výnimky a neúplné čítania. Porovnať inventúru ID a vlastníkov pred/po, žiadna neplánovaná zmena stavu alebo slugu. Overiť konkrétne pôvodné QA prípady a článok #2449 samostatne. Obnoviť schválené automatizácie až po kontrole, že bežná V3 synchronizácia nemá regresiu.
