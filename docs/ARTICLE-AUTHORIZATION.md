# Autorizácia článkov (0191)

- V detaile existujúceho konceptu Admin → Články je panel Autorizácia článku.
- Vytvorenie odkazu použije **poslednú uloženú verziu**, nie neuložené zmeny editora.
- Odkaz má 14-dňovú platnosť. Token má 256 bitov náhodnosti, v D1 sa ukladá iba jeho SHA-256. Token je vo fragmente URL, nie v request URL. Redakcia si ho musí skopírovať pri vytvorení.
- Príjemca nepotrebuje účet. Náhľad používa existujúce renderery obsahu, fotografií a blokov. Schválenie alebo pripomienky sú jednorazová odpoveď. Schválenie nič nepublikuje ani nemení v Notione. Ak sa uložená verzia zmení, predchádzajúci odkaz a schválenie už neautorizujú novú verziu.
- Nový odkaz zruší predchádzajúci čakajúci odkaz; aktívny čakajúci odkaz možno zrušiť ručne. História odpovedí je v Admine. E-mail sa neodosiela automaticky.
- Neverejný náhľad a API majú no-store a noindex. Stránka je vylúčená z analytiky a reklám. Odkaz je nositeľom oprávnenia, neposielať tretím osobám.
- Zatiaľ sa neposkytuje automatický publikačný zákaz: redaktor musí overiť aktuálny stav schválenia pred publikovaním. Netýka sa to ostatných článkov.

## Rollout

Migrácia 0191 je samostatná aditívna schéma. Nevykonávať historický reťazec D1 migrácií. Pred produkčným nasadením vyžadovať zelené CI, kontrolu najnovšieho main, samostatný audit, záložný Time Travel bookmark a autorizovaný apply presného súboru. Kým nie je tabuľka dostupná, API vráti bezpečnú chybu 503 a žiadny článok nesprístupní. V produkcii následne otestovať na internom koncepte: neplatný odkaz, načítanie, fotografie, pripomienky, schválenie, zrušenie, zmena konceptu a zachovanie draft stavu. Overiť noindex, no-store, absenciu reklám a analytiky na mobile aj desktope.
