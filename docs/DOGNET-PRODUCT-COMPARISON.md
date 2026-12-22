# Psipedia – porovnanie cien: bezpečný pilot (Dognet)

**Stav:** pripravená implementácia, bez overeného exportu, bez živých cien,
bez zapnutej verejnej funkcie. Reálne XML feedy kampaní sa nachádzajú v
prihlásenej administrácii podľa
[Dognet](https://www.dognet.sk/xml-feedy/). Verejné detaily
[Zoohit.sk](https://www.dognet.sk/kampane/kampan-zoohit-sk/) a
[ABC-ZOO.sk](https://www.dognet.sk/kampane/abc-zoo-sk/) uvádzajú XML feed,
nie automatické povolenie cenového porovnávača. Zdroj treba preveriť v účte,
vrátane aktuálnej aktivity, podmienok kampane, práva porovnávať, zobrazovať
ceny a používať produktové odkazy. Dognet
[vyžaduje aktuálne ceny v katalógoch](https://www.dognet.sk/vop/vop-sk.pdf)
a [odkazovanie podľa kampane](https://www.dognet.sk/magazin/publisher/xml-feed-affiliate/).

## Prevádzkový postup (nevykonaný)

1. Overiť konkrétne povolené kampane a získať autorizované slovenské EUR XML
   exporty. Nepoužívať náhodné verejné feedy, scraping ani vymyslené ceny.
2. V prostredí Workera nastaviť `PRODUCT_COMPARISON_SOURCES` na JSON
   zoznam schválených zdrojov. Každý obsahuje ID z existujúcich
   `AFFILIATE_BANNER_PARTNERS`, boolean hodnoty `campaignActive`,
   `feedApproved`, `comparisonApproved`, `deeplinksApproved` (všetky true
   iba po overení), `currency: "EUR"`, `format: "heureka" | "google"`,
   `approvedUntil` (UTC ISO, najviac rok v budúcnosti), `categoryPrefixes`
   (presné overené psie kategórie feedu), a podľa konkrétneho feedu
   `weightParamNames` / `quantityParamNames` (výlučne výslovná čistá
   hmotnosť balenia alebo počet kusov, nie hmotnosť psa, dopravy či odporúčania).
   Žiadna konfigurácia nie je v tomto PR prednastavená.
3. Admin → Recenzie a testy → Porovnanie cien. Nahrať UTF-8 XML do 8 MB a
   uviesť skutočný čas prevzatia. Import neťahá vzdialené URL a neukladá raw
   XML; normalizovaný privátny snapshot jedného e-shopu uloží pod
   `safe/product-comparison/v1/` (prefix `safe` blokuje /media).
   Neplatný XML, prekročený limit alebo starší export nesmú prepísať platný
   snapshot; zápis používa R2 podmienku ETag. Žiadna D1 migrácia ani cron.
4. Najprv s verejnou funkciou vypnutou skontrolovať počet aktuálnych
   normalizovaných ponúk, presné GTIN a balenia na reálnych vzorkách a
   potvrdiť oprávnenia. Feed nemusí obsahovať výslovný net-pack údaj, vtedy
   ponuku neporovnávame; pravidlá neuvoľňovať hádaním z názvu. Maximálne 30 000
   XML položiek, 8 000 porovnateľných ponúk, 3 MB normalizovaný obsah na zdroj;
   väčší export vyžaduje schválený užší feed alebo ďalšie škálovanie.
5. Až po overení najmenej dvoch zdrojov a reálnej čerstvej zhody, nastaviť
   `PRODUCT_COMPARISON_PUBLIC_ENABLED=true`. Predvolený stav bez tejto
   výslovnej hodnoty je vypnutý. Stránka /recenzie/porovnanie-cien a odkaz
   v recenziách sa sprístupnia iba pri existujúcich presných zhodách dvoch
   rôznych e-shopov; bez nich route vracia 404, nie prázdny katalóg.
   Po 24 hodinách od prevzatia feedu sa ponuky skryjú, rovnako pri expirácii
   či odobratí povolenia. Pilot je noindex; žiadna zmena sitemap alebo
   prehľadávača. Akýkoľvek budúci automatický refresh je samostatný návrh po
   získaní feedov a potvrdení podmienok, nie súčasť tejto implementácie.

## Pravidlá kvality a ochrany

- GTIN-8/12/13/14 s platnou kontrolnou číslicou, kanonicky 14 číslic; presný
  čistý net-pack kľúč (hmotnosť alebo výslovný počet kusov). Odlišné packy
  nepárujeme ani pri rovnakom GTIN. Duplicitné konfliktné ceny/URL
  jedného obchodníka vylučujeme. Žiadne SKU alebo fuzzy zhody.
- Iba EUR, pri Heureka PRICE_VAT, pri Google explicitná EUR cena. Cena v
  centoch; €/kg iba pri známych čistých gramoch. Doprava, kupóny a iné
  podmienky sa nezapočítavajú. Neaktuálne ponuky sa nezobrazujú. Neznáma
  skladovosť je označená „overte u predajcu“, explicitné vypredanie vylúčené.
- Affiliate odkaz len cez existujúci Dognet tracking channel a overený
  HTTPS host konkrétneho schváleného partnera; žiadna navigácia na URL s
  cudzou doménou alebo userinfo. Transparentné označenie, rel sponsored;
  poradie podľa ceny, nie provízie.
- Strict SAX parser (saxes 6.0.0 / ISC a xmlchars / MIT), DTD a deklarované
  entity odmietnuté, obmedzená hĺbka/veľkosť/počet položiek. Žiadny SSRF:
  import je lokálny autorizovaný súbor, nie ľubovoľná fetch URL.
- Testy sú syntetické fixture s neexistujúcimi doménami a cenami. Nie sú
  nasadené ako verejné dáta. Reálny feed, kampaň a konverziu affiliate
  nemožno potvrdiť pred získaním prístupu.
