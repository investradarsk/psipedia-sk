# Psipedia – plán súkromného e-shopu

Príprava výhradne v autorizovanom Admine. E-shop nesmie byť dostupný pre zákazníkov ani vytvárať reálne objednávky, kým majiteľ nepotvrdí predajcu, platby a podmienky predaja.

| Etapa                           | Výstup                                                                                                                                                                         | Stav / limit                                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Katalóg                      | Import skutočných produktov, vlastné kategórie, názvy, popisy, ceny EUR, veľkosti, farby a veľkostné tabuľky                                                                   | Printify + správa katalógu nasadené v #1844; Printful čaká na výslovné povolenie čítania šablón.                                                                                                            |
| 2. Produkt a personalizácia     | Galéria reálnych náhľadov dodávateľa, filter, výber farby/veľkosti, mená, počet kusov, údaje o produkte                                                                        | Galéria používa len skutočné dodávateľské náhľady. Neznámy variant nesmie dostať falošný zodpovedajúci obrázok. Mená nie sú súčasťou finálneho mockupu; tlačový náhľad sa musí pripraviť a overiť osobitne. |
| 3. Košík                        | Zmena variantu, mien a množstva, výpočet ceny, odstránenie, kontrolná objednávka                                                                                               | Len lokálny test. Neodosiela sa adresa, objednávka ani žiadosť o platbu.                                                                                                                                    |
| 4. Dodávatelia                  | Bezpečný prenos skutočných variantov, výrobných cien, krajiny výroby a dopravy. Pri objednávke neskôr pripraviť presné tlačové podklady, kontrolu a jednoznačné párovanie SKU. | Najprv doplniť Printful prístup na čítanie. Neskôr samostatne schválené oprávnenia na zápis a testovacie objednávky.                                                                                        |
| 5. Platby, predajca a spustenie | Potvrdený predajca, obchodné a reklamačné podmienky, ochrana údajov, účtovanie, doprava, Stripe test mode a webhooky, následne verejný e-shop.                                 | Neaktivovať bez rozhodnutia majiteľa; nesimulovať úspešnú reálnu platbu.                                                                                                                                    |

Akceptácia súkromného náhľadu: kategória → produkt → reálna fotografia/variant → vlastná personalizácia → množstvo → upraviť v košíku → testovacie zhrnutie. Overiť desktop aj mobil, nedostupné varianty a zachovanie vlastných údajov pri obnovení dodávateľa. Pri neznámych údajoch zobraziť jasné vysvetlenie, nevymýšľať ceny alebo dostupnosť.

## Etapa objednávky a dopravy

Používame už zavedené open-source balíčky React Hook Form a Zod pre validáciu testovacieho formulára; TanStack Query pre ručné načítanie sadzieb v Admine. Žiadne nové externé služby ani automatické pravidelné požiadavky.

- V neverejnom košíku je formulár výlučne pre fiktívne údaje, následná kontrola a simulácia. Údaje z formulára sa nikam neposielajú a neukladajú do databázy.
- Admin načíta náklady na dopravu na Slovensko z oficiálneho katalógu Printify iba na kliknutie. Každý variant má prvý a ďalší kus s pôvodnou menou. Nezistená cena ostáva neznáma; konečnú cenu zákazníkovi neurčujeme. Prístup vyžaduje oprávnenie catalog.read; doterajší read-only kľúč sa bez výslovného súhlasu nerozširuje.
- Ďalšia etapa pred ostrou prevádzkou: potvrdí sa predajca a testovací účet platobnej brány, spôsob doručenia a predajná cena dopravy, pravidlá reklamácií a vrátenia, reálne tlačové podklady, overenie variantu a úplná kontrola objednávky. Public launch ostáva vypnutý.

## Predajné sadzby dopravy (nezávislé od výrobcu)

- V Admine možno vytvoriť slovenské a české spôsoby dopravy, určiť cenu v EUR, poradie, povolenie a voliteľnú hranicu medzisúčtu pre dopravu zdarma.
- Hodnoty sú trvalo uložené v súkromných nastaveniach. Testovacia pokladňa použije iba povolenú metódu pre zvolenú krajinu a prepočíta sumu z aktuálneho medzisúčtu. Bez nastavenia neuvádza nulové poštovné ani falošnú konečnú cenu.
- Sadzby nákladu Printify a Printful sú oddelené od sadzby pre zákazníka. Nie je aktivované účtovanie DPH, Stripe, skutočné objednávky ani verejný obchod.

## Súkromný objednávkový prehľad

- Dokončením simulácie sa vytvorí jednoznačne označený DEMO záznam v pamäti stránky s nemenným snímkom cien, variantov, množstva a textu na personalizáciu; neobsahuje kontaktné, dodacie ani fakturačné údaje.
- Prehľad má vyhľadávanie, stavy, kontrolu položiek rozdelených medzi Printify a Printful a odstránenie testu. Na ukončenie testu sa vyčistí košík. Záznamy sa po obnovení stránky zámerne stratia; nejde o evidenciu skutočných objednávok.
- Budúci ostrý objednávkový systém si vyžaduje samostatný návrh D1 schémy s autorizáciou a auditom, pravidlá uchovávania osobných údajov a potvrdenú platbu. Stavy testu nekomunikujú s dodávateľmi a nepredstierajú výrobu alebo doručenie.

## Zákaznícky náhľad a pracovná správa

- Dva oddelené režimy v chránenom Admine: čistý náhľad zákazníckeho obchodu a interný katalóg, doprava, dodávatelia a testovacie objednávky. Prepínanie zachová rozpracovaný testovací košík aj nastavenia.
- Zákaznícky náhľad používa jasný výber kategórie, počet výsledkov, vyhľadávanie s resetom a jednoduchú komunikáciu personalizácie. Nevymýšľa dostupnosť, výrobné termíny ani platobné možnosti.

## Zákaznícke konto a história

- Súkromný náhľad umožňuje vytvárať fiktívne kontá s adresou @example.invalid, prepínať medzi nimi, vybrať iba ukážkovú dodaciu adresu a zobraziť vlastnú históriu testovacích objednávok. Bez registrácie je naďalej možné vyskúšať nákup. Žiadne konto, e-mail, heslo ani údaje sa neodosielajú alebo neukladajú.
- Ostrá verzia musí mať samostatnú zákaznícku identitu, nie partnerský účet. Prednostne preveriť existujúce generické overovacie tokeny, zabezpečené cookies, ochranu CSRF a obmedzenie pokusov; overiť e-mail, prístup k objednávke len vlastníkovi a oddelenie zákazníckej a administrátorskej oblasti. Neprezentovať klientsky filter ako autorizáciu. Samostatne navrhnúť trvalé objednávky a bezpečnú registráciu, obnovu prístupu a mazanie údajov.
- Ďalšie etapy: obľúbené produkty, grafické a tlačové podklady, marže, akcie a kupóny, trvalé objednávky/faktúry, zasielanie potvrdení, sledovanie zásielok, reklamácie a postpredajný servis, analýza tržieb, nákladov a zisku. Použiť overené open-source knižnice naraz iba tam, kde pomáhajú a zapadajú do existujúcej architektúry.
- Pred verejným spustením: overená identita predajcu, obchodné podmienky, zásady ochrany osobných údajov a cookies, reklamačný poriadok, platby, doprava, kontakt, reálna integrácia dodávateľov a end-to-end bezpečnostné testovanie. Dokumenty neoznačiť za schválené ani nevymýšľať právne identifikačné údaje.

## Právna a obchodná príprava

- Admin má pracovný panel údajov predajcu, piatich návrhov dokumentov (VOP, reklamácie/odstúpenie, GDPR, cookies, doprava a platba), exportu a kontrolného zoznamu. Texty sú iba súkromné návrhy s označenými chýbajúcimi údajmi; nič nezverejňujú, nespúšťajú predaj a nemajú stav právneho schválenia.
- Podklady: Zákon č. 108/2024 Z. z. v znení účinnom 12.11.2026, zákon č. 22/2004 Z. z., Občiansky zákonník, GDPR, zákon č. 452/2021 Z. z., informácie SOI o ARS a GPSR (EU) 2023/988. Odkazy sú v paneli; pred spustením sa skontroluje účinné znenie a skutočné údaje predajcu.
- Osobitne vyriešiť online funkciu odstúpenia tam, kde sa právo uplatňuje; nezamieňať výnimku z odstúpenia pri skutočnej individualizácii so zákonnými právami pri vadách. Overiť údaje o výrobcovi, zodpovednej osobe v EÚ a bezpečnostnom označení výrobkov.

## Živá personalizácia a pracovný tlačový podklad

- Interný editor priradí čistý PNG/JPG ku konkrétnemu produktu, nastaví umiestnenie, farbu, veľkosť a písmo mien. Zákaznícky náhľad vykreslí zvolený podklad a aktuálny text; originálne fotografie od dodávateľa sa nemenia. Bez podkladu je jasne označený iba náhľad textu.
- Náhľad aj PNG sa vykreslia rovnakou funkciou Canvas, pričom export zachová pôvodné rozmery podkladu. Overenie skutočnej výrobnej plochy, kvality, fontu, farebnosti a finálneho súboru musí nasledovať samostatne. Súbory a nastavenia sú len dočasne v prehliadači; žiadny upload do R2 alebo dodávateľom.
- Tri presne identifikované tričká Printify (Ja, pes a pivo; Môj osobný tréner; Jazvečík) majú východiskové nízkorozlíšené náhľady z vlastných originálnych motívov. Neobsahujú predtlačené mená. Ide iba o náhľady, bez výrobných zdrojov v kóde; export sa odomkne až po nahratí čistého podkladu v Admine.

## Trvalé súkromné skúšobné záznamy (návrh migrácie)

- Samostatná tabuľka 0195 ukladá iba skúšobné objednávky (snímok variantov, súm a vymyslených mien), syntetické účty @example.invalid a krajinu ukážkovej adresy. Kontaktné, fakturačné ani dodacie údaje formulára neposielame. Žiadne skutočné platby, objednávky, e-maily alebo prenos dodávateľom.
- API je výlučne v Admine; identita správcu sa určuje serverovo, záznamy sú oddelené podľa správcu, zápisy používajú prísnu kontrolu pôvodu a revíziu proti súbežným zmenám. Schéma sa nikdy nevytvára len návštevou stránky. Chýbajúca migrácia blokuje ukladanie. Používateľ môže potvrdením odstrániť všetky svoje testovacie dáta.
- Pri obnovení stránky zostanú záznamy, ale žiadne skúšobné konto nie je prihlásené. Výber fiktívneho účtu nie je autentifikácia. Skutočná zákaznícka registrácia, vlastníctvo objednávok, bezpečné overenie e-mailu a uchovávanie/mazanie reálnych údajov musia byť samostatne navrhnuté a otestované pred verejným spustením.
- Migráciu schváliť výslovne pred zlúčením a kontrolovaným nasadením, nikdy ju nespúšťať ručne na produkcii. Bez autorizácie zostáva implementácia v PR.
- Produkčný postup 0195: po schválení a zelených kontrolách zlúčiť PR, spustiť z aktuálneho main chránený workflow „Production D1 Private Shop Test Records 0195 (manual)“ najprv s AUDIT-0195-psipedia-sk-db, potom APPLY-0195-psipedia-sk-db. Workflow overí kanonické D1, presný SHA-256 SQL, recovery bookmark, schému a nezmenený ledger; nikdy nespúšťa celý backlog ani iné migrácie. Overiť súkromný Admin po úspešnej migrácii.

## Zákaznícka navigácia a obľúbené

- Kategórie s fotografiou skutočného produktu obsahujú len neprázdne kategórie a ich aktuálne počty. Výber otvorí príslušnú časť katalógu; ručné filtre zostávajú dostupné. Vyhľadávanie funguje aj bez slovenskej diakritiky.
- Srdiečko na karte aj v detaile prepína obľúbený produkt; prehľad obľúbených vždy používa aktuálny katalóg. V súkromnom náhľade sa identifikátory uchovávajú len v sessionStorage v rámci jednej karty prehliadača (aj po obnovení), bez serverového prenosu, účtu, mena alebo analytického sledovania. Po zatvorení karty sa stratia.
- Žiadne nové produkčné tabuľky, integrácie, platby alebo verejné trasy.

## Zákaznícka navigácia a samostatný detail

- Obchod má navigačný panel kategórií použiteľný aj na mobile, vstup k obľúbeným a častým otázkam. Navigácia vedie do aktuálneho katalógu; nikde nepridáva falošný sortiment, zľavy ani hodnotenia.
- Detail má vlastný adresovateľný fragment v chránenom náhľade, funguje návrat aj obnovenie stránky. Zväčšenie zobrazuje skutočnú fotografiu dodávateľa v prístupnom dialógu, varianty a personalizácia zostali zachované. Related sekcia uprednostňuje rovnakú kategóriu a čerpá len z aktuálnych produktov.
- Košík a konto zostávajú v samostatných skúšobných dialógoch. Verejná trasa, reálne objednávky, účty a platby ostávajú vypnuté.

## Testovacie kupóny (len súkromný náhľad)

- V testovacom košíku možno vyskúšať dva jasne označené DEMO kupóny: `PSIPEDIA10` (10 % z produktov, najviac 20 €) a `VITAJ5` (−5 € pri produktoch od 30 €). Nie sú to reálne akcie a nikde sa neodosielajú.
- Zľava sa počíta len z produktov, nikdy z dopravy a nikdy pod nulu; hranica dopravy zdarma sa posudzuje z medzisúčtu po zľave. Ak košík klesne pod minimum kupónu, zľava sa prestane uplatňovať a simulácia sa zablokuje, kým sa kupón neodstráni alebo košík nedoplní.
- Snímok testovacej objednávky ukladá kód kupónu a výšku zľavy; serverová validácia uložených test záznamov zľavu prepočíta a odmietne upravené hodnoty. Záznamy uložené pred kupónmi sa naďalej načítajú bez zľavy.
- Pred verejným spustením musí majiteľ schváliť skutočné pravidlá akcií (platnosť, kombinovanie, limity použitia, vrátenie tovaru so zľavou); demo kódy sa nesmú stať verejnými kupónmi.

## Verejný web obchodu (vypnutý predvolene)

- Rozhodnutie majiteľa 24. 12. 2026: obchod bude fungovať výhradne cez Printify a Printful, bez vlastného skladu a iných dodávateľov. Predaj, živnosť a Stripe sa riešia až keď bude e-shop kompletne hotový.
- Verejné trasy `/obchod` a `/obchod/[slug]` (katalóg a detail produktu) sú v kóde, ale predvolene vracajú 404. Zapnú sa až výslovným nastavením `PSIPEDIA_PUBLIC_SHOP=1` po rozhodnutí majiteľa o predajcovi a platbách; dovtedy nie sú v navigácii ani v indexe vyhľadávačov.
- Verejný katalóg zobrazí len produkty so živými údajmi dodávateľa, nastavenou cenou EUR, skutočnou fotkou a aspoň jedným variantom s potvrdenou dostupnosťou. Náklady dodávateľov sa do verejnej podoby produktov nedostanú.
- Košík, pokladňa a platby na verejnom webe zatiaľ nie sú; ďalšia etapa je verejný košík napojený na rovnaké varianty Printify/Printful a až potom platobná brána v testovacom režime.

## Verejný košík za gate

- Za rovnakým gate `PSIPEDIA_PUBLIC_SHOP=1` (predvolene 404, noindex) pribudol verejný košík `/obchod/kosik`: pridanie z detailu produktu, výber variantu Printify/Printful, množstvo, odstránenie, nepovinné meno na personalizáciu a medzisúčet v EUR.
- Košík žije len v prehliadači návštevníka (localStorage), nič sa neodosiela na server, dodávateľom ani platobnej bráne. Pri otvorení sa zosúladí s aktuálnym katalógom — nedostupné produkty/varianty vypadnú a ceny sa obnovia z katalógu.
- Checkout, platby a reálne objednávky ostávajú vypnuté, kým majiteľ nedokončí e-shop a nerozhodne o predaji, živnosti a Stripe.

## Marže a cenotvorba (interný admin náhľad)

- Panel „Marže a cenotvorba“ v `/admin/eshop` počíta pre každý povolený Printify variant: predajná cena − výrobná cena − voliteľne odhad dopravy na Slovensko (prvý kus, načítaný na kliknutie cez existujúce admin API). Výsledok v mene obchodu s orientačným prepočtom na EUR podľa ECB, marža v € aj % z predajnej ceny.
- Upozornenie: záporná marža, nízka marža pod 15 %, neznáma pri chýbajúcej cene/náklade (nikdy sa nedosadzuje nula). Panel je len na čítanie, nemení verejné ani dodávateľské ceny; Printful zatiaľ nemá v feede ceny variantov, marže sa počítajú len z Printify.

## Návrh prvých produktov (po povolení write scope, zatiaľ nevytvárať)

1. Printify: tričko „Ja, pes a pivo“, „Môj osobný tréner“ a „Jazvečík“ (existujúce originálne motívy), varianty S–XXL, predajná cena nastaviť tak, aby marža po výrobe a doprave SK bola aspoň 30 %.
2. Printful: hrnček „Môj parťák“ a plátená taška „Všetko pre psa“ ako sync produkty (nepublikované), overiť mockupy, varianty a výrobné ceny.
3. Postup: Martin povolí write scope tokenov (pozri stav v hidden_files), vytvorí sa vždy najprv jeden testovací návrh u dodávateľa, skontrolujú sa mockupy/ceny/marže v admine a až potom ďalšie produkty. Žiadne reálne objednávky ani publikovanie do predajného kanála.

## Verejná pokladňa (príprava, bez platby)

- Trasa `/obchod/pokladna` za rovnakým gate `PSIPEDIA_PUBLIC_SHOP=1` (predvolene 404, noindex): súhrn košíka, kupón, formulár dodacích údajov SK/CZ s validáciou a výber dopravy zo sadzieb nastavených v Admine.
- Platba nie je aktívna, objednávka sa nevytvára a údaje sa nikam neodosielajú ani neukladajú; formulár len skontroluje vyplnenie. Ostrý checkout až po rozhodnutí o predajcovi, živnosti a Stripe.

## Tlačové podklady a párovanie SKU

- Admin panel „Tlačové podklady a párovanie SKU“ eviduje pre každý povolený variant Printify a Printful tlačový súbor (názov, rozmery v px, umiestnenie), stav súboru (chýba/návrh/pripravený/overený) a SKU dodávateľa. Evidencia je zatiaľ len v prehliadači správcu (localStorage), bez serverového úložiska a bez nahrávania k dodávateľom.
- Kontrola pripravenosti na spustenie: variant je pripravený, keď je súbor overený, dlhšia strana má aspoň 1 500 px, umiestnenie je vyplnené a SKU je v rámci dodávateľa spárované práve raz. Panel hlási chýbajúce súbory/SKU, duplicitné SKU, nízke rozlíšenie a súhrnné percento pripravenosti.
- Pred ostrým predajom treba evidenciu presunúť do schváleného serverového úložiska a overiť skutočné tlačové plochy, kvalitu a finálne súbory u dodávateľov; panel sám nič neobjednáva ani nezverejňuje.

## Verejné informačné stránky obchodu (príprava, za gate)

- Trasy `/obchod/doprava-a-platba`, `/obchod/vratenie-tovaru`, `/obchod/caste-otazky` a `/obchod/kontakt` za rovnakým gate `PSIPEDIA_PUBLIC_SHOP=1` (predvolene 404, noindex, title + meta description pripravené na spustenie).
- Obsah vychádza z pracovných právnych návrhov v Admine, ale je písaný pre zákazníka a jasne označený ako príprava pred spustením. Nevymýšľa údaje predajcu, ceny dopravy ani platobné metódy; záväzné obchodné podmienky a kontakty sa zverejnia až pri spustení predaja po právnej kontrole.
- Pätička obchodu s odkazmi na informačné stránky je na katalógu, detaile produktu, košíku, pokladni aj samotných informačných stránkach.

## Zákaznícke konto vo verejnom obchode (príprava, za gate)

- Trasa `/obchod/konto` za gate `PSIPEDIA_PUBLIC_SHOP=1` (predvolene 404, noindex): prihlásenie a registrácia len ako návrh formulárov — odoslanie ukáže upozornenie, že konto zatiaľ nie je aktívne, a nič sa neodosiela ani neukladá. Žiadne heslá sa nespracúvajú.
- História objednávok je prázdny stav; skutočné objednávky a vlastníctvo účtu sa navrhnú samostatne pred predajom (samostatná zákaznícka identita, overenie e-mailu, ochrana CSRF, mazanie údajov).
- Obľúbené produkty: srdiečko v katalógu aj detaile ukladá slugy len do localStorage prehliadača; konto ich vykreslí z aktuálneho katalógu, nedostupné produkty vypadnú.
- Uložené adresy len ako návrh: formulár s validáciou SK/CZ, návrh zostáva v prehliadači a nikam sa neodosiela.

## Prehľad pripravenosti spustenia

- Admin `/admin/eshop` má na vrchu panel „Pripravenosť spustenia“: jeden kontrolný zoznam spája stav katalógov Printify a Printful, marže, tlačové podklady/SKU, povolené sadzby dopravy SK/CZ, demo kupóny, právne návrhy a gate verejného obchodu. Ukazuje percento hotových bodov a blokátory.
- Len čítanie existujúcich údajov (vrátane lokálnej evidencie tlačových podkladov v prehliadači); nič nemení, nezapína verejný obchod ani ceny a nevolá dodávateľov navyše.
- Predajca/živnosť a Stripe sú označené ako rozhodnutia majiteľa po dokončení e-shopu, nie ako chyby. Demo kupóny a právne návrhy zostávajú „pozor“, kým nebudú schválené pravidlá, vyplnené údaje a právna kontrola.

## Konkrétny návrh prvých produktov (admin panel)

- Panel „Návrh prvých produktov“ v `/admin/eshop` (`lib/shop-first-products.ts`) drží päť pripravených produktov: Printify tričká „Ja, pes a pivo“, „Môj osobný tréner“ a „Jazvečík“ (Oblečenie, S–XXL, nepovinné meno psa, návrh 24,90 €) a Printful hrnček „Môj parťák“ (Domov, návrh 14,90 €) a plátená taška „Všetko pre psa“ (Doplnky, návrh 16,90 €), každý s popisom pre zákazníka a motívom.
- Cieľová marža aspoň 30 % po výrobe a doprave SK; panel pre každý produkt ukazuje najvyšší prípustný súčet výroba + doprava pri navrhovanej cene (tričko 17,43 €, hrnček 10,43 €, taška 11,83 €) na porovnanie so skutočnými cenami dodávateľa.
- Produkty sa vytvoria až po uložení tokenov s write scope, najprv jeden testovací nepublikovaný návrh u každého dodávateľa, kontrola mockupov/variantov/marží v admine, potom zvyšok. Pre Printful motívy treba najprv čisté tlačové podklady; Printify motívy majú zatiaľ len nízkorozlíšené náhľady.

## Vyhľadávanie a filtrovanie verejného katalógu (24. 12.)

- `/obchod` (stále za gate `PSIPEDIA_PUBLIC_SHOP`, predvolene 404/noindex) má vyhľadávanie bez diakritiky, filter kategórií a triedenie (odporúčané/cena/názov) v prehliadači nad zákazníckou projekciou produktov; počet výsledkov sa oznamuje cez aria-live, prázdny výsledok má vysvetlenie a zrušenie filtra.
- Žiadne náklady dodávateľov ani marže do verejného katalógu nejdú; predaj, platby a objednávky zostávajú vypnuté do rozhodnutia o predajcovi/živnosti a Stripe.

### Customer photo personalization (private proof)

The catalogue editor has a per-product opt-in for a local photo proof, off by default for legacy and new products. The detail accepts JPEG/PNG/WebP up to 8 MB, checks decoded dimensions, supports square crop, zoom, horizontal/vertical position and a named circular print-design preview. Photo pixels never leave the browser; removing the file, leaving the detail or reloading discards them. The photo-enabled product cannot be added to the test cart until a reviewed production artwork/fulfillment pipeline exists. Existing name-only products are unaffected. No new dependency, migration, public route or supplier permission.

### Separate private storefront URLs

The Admin shop has actual protected nested routes for catalogue, stable category ID and supplier/product ID, favorites, help, cart, checkout, account and shop management. The same catalogue shell preserves the in-memory test cart across in-tab navigation and handles Back/Forward. Reloading retains the address, but deliberately does not retain private cart or photo data. Old product hash links are upgraded to paths. Missing products/categories show an unavailable state, invalid route shapes 404. The public domain and DNS are unchanged. This establishes routes for a future storefront, not a public launch.

### Integration with current private shop

The public catalogue and detail apply the administrator's saved categories, prices, variants, visibility and descriptions through a read-only settings query. Missing settings storage keeps the public route closed rather than exposing supplier defaults. Photo-enabled products remain excluded until reviewed production proof and fulfillment exist. The gated public shop also has stable category URLs `/obchod/kategoria/[id]`; the protected Admin paths and photo preview remain unchanged. The public gate is not enabled and no migration, payment or order is introduced by this integration.

## Ďalšie prípravné etapy (24. 12., všetko za gate alebo len admin návrh)

- Prístupnosť a mobil verejného obchodu: dotykové ciele min. 44 px, viditeľný fokus klávesnice, aria popisy košíka a pokladne, správny autocomplete, prázdne stavy s vysvetlením.
- Šablóny e-mailov objednávky v admine (potvrdenie, odoslanie, vrátenie) len ako náhľad s ukážkovými údajmi a miestami [DOPLNIŤ: ...]; nič sa neodosiela.
- Analytika obchodu ako návrh bez osobných údajov: udalosti katalóg/produkt/košík/pokladňa/kupón, sanitizácia zahodí osobné polia vrátane mena psa; meranie nie je zapnuté, zapnutie až po predaji a kontrole GDPR/cookies.
- Recenzie produktov: zobrazujú sa len skutočné schválené recenzie z overeného nákupu (zoznam je zámerne prázdny), formulár aj moderovanie v admine sú návrhy, nič sa neodosiela ani nezverejňuje.
- Darčekové poukazy a akcie ako návrh v admine a informačná stránka `/obchod/darcekove-poukazy` za gate; žiadne skutočné kódy sa negenerujú ani nepredávajú.
- Sledovanie zásielky `/obchod/sledovanie-zasielky` za gate a reklamácie ako návrh; formulár nič neodosiela, stavy výroby Printify/Printful bez sľubovaných termínov.
- Prepojenie s obsahom: blok vlastného obchodu na homepage a pod článkami len pri otvorenom gate, detail produktu odkazuje na súvisiace články; žiadna reklama na cudzie produkty.
- Veľkostný sprievodca v detaile oblečenia: len skutočné veľkosti z variantov, rozmery sa nevymýšľajú („Doplní sa od dodávateľa“), tabuľka z adminu sa zobrazí bez zmeny.
- Oznámenie o spustení `/obchod/oznamenie-o-spusteni` za gate ako návrh formulára (žiadne e-maily sa nezbierajú) a pripravené sociálne texty v admine bez cien, zliav a dátumu.

## Detail produktu: meta údaje, breadcrumbs a súvisiace produkty (24. 12.)

- Detail `/obchod/[slug]` za gate `PSIPEDIA_PUBLIC_SHOP` má vlastný title a meta description z produktu (skrátené na 160 znakov, fallback bez vymyslených tvrdení), Open Graph obrázok produktu a stále `noindex`; štruktúrované údaje o ponuke (cena/dostupnosť) sa zámerne nepridávajú, kým nie je spustený predaj so skutočným predajcom a podmienkami.
- Drobčeková navigácia Obchod › kategória › produkt a sekcia „Mohlo by sa vám páčiť“ (najprv rovnaká kategória, max 4 produkty) len zo zákazníckej projekcie katalógu Printify/Printful; náklady ani marže sa nezobrazujú.

## Čo zostáva do kompletného e-shopu (stav 24. 12. 2026)

Hotové v kóde (Draft PR #1856, verejný obchod za gate `PSIPEDIA_PUBLIC_SHOP`, predvolene 404/noindex): katalóg a detail, vyhľadávanie/filter/triedenie, košík, pokladňa bez platieb, informačné stránky, konto ako návrh, obľúbené, recenzie, poukazy, sledovanie, oznámenie o spustení, prepojenie s obsahom, veľkostný sprievodca; v admine kupóny, marže, tlačové podklady/SKU, pripravenosť spustenia, návrh prvých produktov, šablóny e-mailov, analytika ako návrh, moderovanie recenzií a reklamácie ako návrhy. Celý shop test set 191/191, lint zmenených súborov čistý, náklady dodávateľov do verejného webu neunikajú.

Zostáva, v poradí:

1. Tokeny: overiť aktuálny read-only prístup Printify a Printful; ďalšie oprávnenia a produkčné nastavenia len po výslovnom schválení majiteľa.
2. Produkty: po uložení tokenov vytvoriť najprv jeden testovací nepublikovaný návrh u každého dodávateľa, overiť mockupy, varianty, ceny a marže; doplniť čisté tlačové podklady, veľkostné tabuľky a SKU evidenciu skutočnými údajmi; potom zvyšné navrhnuté produkty.
3. Predajca a živnosť: rozhodnutie majiteľa po dokončení e-shopu; doplniť skutočné údaje predajcu do právnych dokumentov, informačných stránok a e-mailových šablón.
4. Stripe: test mode, webhooky a ostrý checkout až po rozhodnutí o predaji; nahradiť demo kupóny skutočnými pravidlami.
5. Právna kontrola: obchodné podmienky, reklamácie/odstúpenie, GDPR, cookies, doprava a platba; údaje o výrobcovi a zodpovednej osobe v EÚ (GPSR); online funkcia odstúpenia.
6. Serverové úložisko a skutočné funkcie namiesto návrhov: zákaznícke konto a história objednávok, recenzie s moderovaním, poukazy s maskovanými kódmi, sledovanie zásielok, evidencia tlačových podkladov (presun z localStorage), zoznam záujemcov o spustenie, odosielanie e-mailov a zapnutie analytiky po kontrole GDPR/cookies.
7. Spustenie: vizuálna kontrola za gate, nastavenie `PSIPEDIA_PUBLIC_SHOP=1`, odstránenie noindex, end-to-end test objednávky a až potom verejný predaj.

## Filter podľa ceny vo verejnom katalógu (26. 12.)
- `/obchod` za gate `PSIPEDIA_PUBLIC_SHOP` má filter Cena (do 20 € / 20–30 € / nad 30 €); ponúkajú sa len pásma, ktoré sa v skutočnom katalógu Printify/Printful vyskytujú, s počtom produktov. Ak je celé pásmo jedno, filter sa nezobrazí. Kombinuje sa s vyhľadávaním a kategóriou, aktívny filter sa dá zrušiť jednotlivo aj naraz. Len zákaznícka projekcia, žiadne náklady/marže; predaj a platby zostávajú vypnuté.

## Checklist dorobenie (26. 12. 2026, lokálne, za gate)

- Právne návrhy v admine dopísané: presný postup a lehoty reklamácií (potvrdenie, 30 dní, 24 mesiacov zodpovednosť za vady) a odstúpenia (14 + 14 dní, vrátenie platieb), vznik zmluvy, nedostupnosť/neúspešná platba/omeškanie/neprevzatie, verziovanie podmienok, príjemcovia Printify/Printful a prenosy mimo EHP, návrh lehôt uchovávania, práva dotknutých osôb vrátane dozorného orgánu, mechanizmus súhlasu s cookies a rozdelené zásielky so sledovaním. Ako [DOPLNIŤ] zostávajú len údaje predajcu/živnosti, platby, dopravy a kontaktov.
- Verejné stránky za gate: vrátenie tovaru s presným postupom a lehotami, nové `/obchod/obchodne-podmienky` a `/obchod/ochrana-osobnych-udajov` (príjemcovia Printify/Printful, uchovávanie, práva); bez vymyslených údajov predajcu.
- Pokladňa: povinný súhlas s obchodnými podmienkami a ochranou údajov, samostatný nepovinný marketingový súhlas (predvolene vypnutý), súhrn chýb s fokusom a odkazmi na polia, fieldset/legend pre dopravu a súhlasy.
- Prístupnosť: galéria detailu ako zoznam s popismi fotografií a návodom pre klávesnicu/čítačku, filtre katalógu s aria-controls/aria-describedby a pomenovanými tlačidlami na odstránenie filtra.
- Evidencia licencií: tlačový register v admine vyžaduje pôvod grafiky, poznámku o licencii a potvrdenú kontrolu práv; bez nich variant nie je pripravený na spustenie.
- Analytika: prísna kontrola hodnôt (slug, deň, krajina SK/CZ, dodávateľ, rozsahy), udalosť len so súhlasom s analytikou, nákup až po spustení predaja, agregácia počtov podľa dňa bez identifikátorov. Meranie stále nie je zapnuté.

## Príprava objednávok (26. 12. 2026, lokálne, za gate)

- Serverový checkout: `lib/shop-server-checkout.ts` prepočítava ceny výhradne zo serverového katalógu (klientské ceny/totály sa ignorujú), validuje množstvo 1–99, dostupnosť variantu, kupón a dopravu, DPH extrahuje z ceny s DPH v celých centoch (HALF_UP), B2B IČO (kontrolná číslica)/DIČ/IČ DPH a snapshot kupujúceho. Endpoint `POST /api/obchod/checkout-quote` je 404 pri zatvorenom gate a má rate limit (`lib/shop-rate-limit.ts`).
- Dátový model objednávok: `db/shop-orders-schema.ts` + migrácia `drizzle/0197_shop_orders.sql` (zatiaľ neaplikovaná na produkciu) – unique order number a idempotency key, snapshoty cien/kupujúceho, consent verzia+timestamp, coupon redemptions, payment events s unique provider event id, indexy status/email + created_at. Prechody stavov ako atomické conditional UPDATE (`lib/shop-order-store.ts`).
- Odložené integrácie: `lib/shop-payment-invoice.ts` – `PaymentProvider` manual-transfer stub (nikdy netvrdí „paid“) a `InvoiceService` deferred hook, oboje označené `PENDING_LICENSE_INTEGRATION`; skutočná brána a fiskálna fakturácia až po živnosti.
- SEO: `lib/shop-structured-data.ts` Product/Offer/BreadcrumbList len pri otvorenom gate, bez AggregateRating (žiadne overené recenzie).
- E2E: `tests/e2e/shop-checkout.spec.ts` (gate 404, guest checkout/neplatný kupón/nedostupný variant na gated preview cez `E2E_SHOP_OPEN=1`, mobilný viewport 375×812, analytika až po cookie súhlase).

Pri kontrole pokladne sa overia položky, kupón, krajina a doprava oproti serveru. Meno, adresa, kontakty, personalizácia a súhlasy zostávajú v prehliadači. Objednávka sa nevytvorí. Pred spustením treba doplniť a overiť právne texty a daňové nastavenia.

## Nočné vylepšenia 29. 12. 2026 (lokálna vetva feat/shop-overnight-2912)

- Katalóg: cenový filter, triedenie a cena na karte používajú cenu variantu zvolenej veľkosti (nie najlacnejší variant).
- Košík: „Uložiť na neskôr“ vrátane variantu, personalizácie a množstva; uložené položky nie sú v súčte ani pokladni.
- Detail: súvisiace produkty radené podľa spoločných plemien, plemená s odkazom do filtrovaného katalógu, odkaz na obľúbené s počtom a čistenie zastaraných obľúbených.
- SEO: JSON-LD Product/AggregateOffer na detaile a ItemList v katalógu, vždy len za otvoreným gate.
- Pokladňa: serverová validácia kupujúceho je typovo bezpečná voči nedôveryhodnému JSON (krajina explicitne SK/CZ, limity, normalizácia telefónu a PSČ).
- Admin: panel „Kontrola kvality produktov“ (chýbajúca fotka/cena/popis/variant, duplicitné názvy) a marže s filtrom problémov, hľadaním, triedením a stránkovaním.
- Gate, predaj, Stripe a živnosť bez zmeny; nič sa nepushovalo bez schválenia majiteľa.
- SEO/prístupnosť/dodávatelia: canonical a OG na katalógu, kategórii, detaile a info stránkach; mobilná navigácia s aktívnym stavom a počtom v košíku, focus po odstránení položiek, množstvo sa nemaže vymazaním poľa; admin diagnostika Printify aj Printful po slovensky vrátane 429 a chýbajúceho kanála.
- Printify katalóg: strop čítania zvýšený z 500 na 1 500 produktov s paralelným stránkovaním a fail-closed kontrolami.

### Photo supply handoff (private draft only)
The private cart now holds two independent, memory-only artifacts: the small
thumbnail and a high-resolution PNG rendered from the selected source crop at
add-to-cart time. The PNG is downloadable from the test cart. A 48 MiB aggregate
limit bounds the working files; neither image is written to the demo order, local
storage, analytics or a supplier. Photo-personalized variants must be recreated
if changed; an existing photo artifact must not silently be reused on another
variant.

In the authenticated Admin detail, **Overiť tlačovú plochu** reads Printify's
merchant product, exact enabled/available variant, matching catalogue placeholder
and provider. All calls are GET, fixed API host and server credential. The
private link never receives supplier credentials or raw variant mapping.
Only an unambiguous single printable position with a single artwork is eligible
for the exact-dimension draft. The user can move the whole motif inside an
illustrative inset on that rectangle; the export is a transparent PNG with
the actual width and height, without enlarging the source photo. A provider's
return-address country does not establish its production country; an arbitrary
inset does not establish a safe area. The mockup overlay remains illustrative.
Printful's authenticated template, exact catalogue variant, selected technique
and matching printfile are checked separately via the official Printful read
API. Only confirmed template rows are eligible; sync IDs are not mistaken for
template IDs. Unknown or multi-placement templates remain generic working
drafts. The user can download a local manifest with SHA-256, exact variant
binding and dimensions alongside the PNG; it is explicitly blocked for
production. The guest catalogue hides ambiguous variant labels, and supported
large phone photos are downsampled locally to the bounded working resolution.

Remaining gates before automatic forwarding after verified payment: confirm
per-variant safe/bleed area, placement/render equivalence in the vendor's
Product Creator, manufacturing in the EU without non-EU routing, appropriate
file/order permission, private durable upload with customer consent,
server-side validated order/variant/artifact binding, idempotent post-payment
job and reconciliation. Upload the immutable per-order artifact, not the
thumbnail and never modify the shared catalogue product's artwork. The live
sale gate remains closed; no supplier uploads, real orders, charges or
production requests are sent by this change.

### Admin catalogue resource-limit mitigation (29 December)
Cloudflare's request log matched the owner's reported Ray ID to a GET
`/admin/eshop` returning 503, and Workers logs showed two CPU-limit errors
on that route. The Admin entry route now authenticates and returns a small
client shell without fetching or serializing catalogue/cost data. The client
uses an authenticated no-store preview-data request backed by the same
bounded private catalogue snapshot as the signed preview. A supplier/API
failure stays in the Admin shell with an explicit retry. The separate live
internal diagnostics request is made only on operator action, and expensive
diagnostic tables are mounted only on opening their panels. The catalogue
management list also uses bounded batches and a full-catalogue search.
Supplier mutation validation remains live and the public shop gate is unchanged.

### Stropy zosúladené s katalógom 1 500 produktov (29. 12. 2026, lokálne)
Printify katalóg číta do 1 500 produktov a v Printify je už vyše 600 produktov (cieľ ~1 000), ale niekoľko stropov zostalo na starších hodnotách a potichu by odrezalo dáta: ephemeral mockup cache 500 záznamov → 1 500 (snapshot 1 → 2 M znakov), durable R2 mockup snapshot 1 000 → 1 500, preview katalógový snapshot 1 250 → 1 750 (1 500 Printify + 250 Printful), Admin obnova fotiek offset/dávky 1 000 → 1 500 produktov, úpravy produktov v nastaveniach katalógu 1 000 → 1 750 a uložený payload nastavení 250 k → 1,5 MB (merané v bajtoch, pod limitom D1 riadku). Mockup snapshoty pri prekročení veľkosti degradujú postupne (menej galériových fotiek, predvolená vždy zostáva, potom najstaršie záznamy) namiesto tichého nezapísania/zlyhania obnovy. Rate limiter verejných shop endpointov má ohraničený počet bucketov (10 000, expirované sa mažú prvé), aby dlho žijúci isolate nerástol bez limitu; zdieľaný store (KV/Durable Object) zostáva úlohou pred spustením predaja. Gate `PSIPEDIA_PUBLIC_SHOP`, predaj, Stripe a živnosť bez zmeny.
