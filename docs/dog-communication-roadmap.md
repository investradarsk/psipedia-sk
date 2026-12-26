# Psí hlas a reč tela • plán a podmienky overenia

Východiskom je c592f01d (#1896). Ostávajú cesty /autorizacia/psi-hlas a /admin/nastroje/psi-hlas. Pracovné kritériá nižšie sú ciele na schválenie, nie nameraná úspešnosť. Žiadne platené generatívne služby. Kód, licencie, merania a používateľské dáta sa kontrolujú oddelene.

## 0. Zmraziť referenciu

- [x] Overiť main, otvorené PR, 17 bodov DINOv2 + AP-10K, MediaPipe, COCO-SSD, YAMNet, výber úseku, prehrávač, SRT, WebM a existujúci súhlas D1 v1.
- [ ] Zopakovať rovnaký protokol pre základ a kandidáta. Uložiť verziu, vstupný manifest, spôsob anotácie, chyby, pokrytie, čas a rozsah hardvéru.
- [ ] Oddeliť vývojové dáta od zapečatenej sady podľa psa, pôvodného videa i odvodených súborov. Nulový prienik. Súkromné klipy nepatria do repozitára ani do učenia.

## 1. Obraz

- [ ] Spájať iba jednoznačné detekcie naprieč susednými snímkami. Pri krížení, zmiznutí alebo strihu ukončiť stopu. Žiadne dopočítané kĺby pri zakrytí.
- [ ] Merať polohu hlavy, os trupu a labky relatívne k telu. Pri meraní vzájomného pohybu kontrolovať posun aj mierku. Samostatne overiť panorámu, zoom, perspektívu a strih. Na statickej scéne s pohybom kamery nula interpretácií pohybu psa.
- [ ] Pred trvalou identitou požadovať anotované videá najmenej 50 rôznych dvojíc, vyhodnotiť IDF1, počet zámen a prípadov bez priradenia na 100 sledovaných sekúnd.
- [ ] Pre každý nový bod overiť licenciu dát, softvéru aj váh, súhlas s distribúciou v prehliadači, latenciu a pamäť. Hodnotiť PCK pri 0,1 veľkosti výrezu, viditeľnosť, presnosť a pokrytie podľa typu uší, papule, farby, veku, srsti, pohľadu a svetla. Hranica pre nové vrstvy je aspoň 90 % správnych zobrazených bodov a 70 % pokrytie viditeľných bodov na nezávislej sade. Osobitne sledovať chyby pri zakrytí.
- [ ] Uši, oči, pysky, jazyk, čeľusť, symetriu a špičku chvosta uvoľniť po samostatnej validácii. Vzdialenosť bodov sama nepreukazuje svalové napätie. Výšku chvosta porovnať s individuálnou bežnou polohou.

## 2. Zvuk a čas

- [ ] Oddeliť dominantnú frekvenciu, základnú frekvenciu tónu, digitálnu úroveň a trvanie okna. Pri tónoch s jasnou periodicitou požadovať chybu do 3 %, pri tichu bez F0. Zmerať citlivosť na šum, tiché a krátke zvuky. Prekryv s ľuďmi, hudbou a inými zvieratami explicitne označiť.
- [ ] Pre každú triedu najmenej 100 nezávislých príkladov, negatíva vrátane reči, spevu, ruchov a iných zvierat. Vyhodnotiť precision, recall, F1 pri časovom prieniku IoU ≥ 0,5, chybu začiatku, falošné udalosti za hodinu a presnosť mrnčania. Pre separáciu zdrojov porovnať zmes a oddelené stopy na rovnakom teste.
- [ ] Vyhodnotiť spoločný čas pohybu a zvuku. Pri chýbajúcej čeľusti, iných zvieratách alebo mimozáberovom zdroji zatajiť identitu. Pred určením pôvodcu vyžadovať aspoň 300 anotovaných prípadov s viacerými psami, hornú 95 % hranicu zámen do 2 % a zverejniť pokrytie. Negatívna kontrola s časovo posunutým zvukom.
- [ ] Porovnať YAMNet s licenčne overeným kompaktným modelom psích zvukov na identických rozdeleniach podľa psov. Bez preukázaného prínosu a mobilného testu nemeníme váhy.

## 3. Situácia, hypotézy a prehrávač

- [ ] Časové úseky pred, počas a po zvuku, aj samostatný priebeh bez hlasu. Viditeľní aktéri a predmety s časom. Pri zmene počtu aktérov nevydávať následnosť za príčinu.
- [ ] Katalóg meraní, možných funkcií, alternatív a zdrojov. Jediný signál bez kontextu nestačí na konkrétnu emóciu. Žiadne nekalibrované percentá istoty.
- [ ] Spojiť výber fotografie, videa a audia. Rýchlosť, skok na udalosť, grafy, titulky a export. Všetky časové odkazy musia rešpektovať posun začiatku klipu. Žiadne vodorovné pretečenie pri 320, 390 a 1440 px.
- [ ] Predikciu skúšať offline až po anotácii. Vstupy iba po čas t. Porovnať predikciu pozorovateľnej zmeny počas nasledujúcich 2 sekúnd s pretrvaním posledného stavu a triednou frekvenciou. Vyhodnotiť Brierovo skóre a intervaly po psoch. Žiadne predikcie bezpečnosti kontaktu.

## 4. Dáta a bezpečnosť

- [ ] Lokálny verziovaný záznam s časom, pôvodom dôkazov, opravami po udalostiach a kvalitou. Oddeliť pozorovanie modelu, tvrdenie používateľa a autorizované odborné hodnotenie. Bez výslovnej voľby nula prenosov médií, textu a dát používateľa.
- [ ] Odborná fronta s oprávneniami, auditom, dvoma nezávislými anotátormi a riešením nezhôd. Pred učením žiadať Cohenovo κ ≥ 0,7 pre kategórie a zhodu časov. Súhlas na médiá, tréning a profil viesť oddelene vrátane odvolania, mazania a lehoty. Dovtedy prenos médií a tréning vypnuté.
- [ ] Dobrovoľný profil psa až po overení základných meraní. Oddeliť viacerých psov domácnosti, umožniť lokálne vymazanie a porovnať s výsledkami bez personalizácie.

## 5. Uvoľnenie

- [ ] Veľké súbory spracúvať po častiach, aktivovať priebeh, bezpečné prerušenie a opakovanie. Pred predĺžením limitov otestovať fyzický iPhone a Android s 500 MB vstupom, 10 opakovaní bez pádu. Zmerať špičkovú pamäť, medián a p95 času.
- [ ] CI, WebKit, Chromium, manuálna kontrola snímok, exportu a ochrany súkromia. Pri porovnaní 95 % intervaly po nezávislých psoch, žiadny preukázaný nárast falošných detekcií ani pokles pokrytia. Zlepšenie tvrdiť iba pre merané úlohy s podporou dát. Nasadenie je samostatné rozhodnutie.

## Záznam prvej implementácie

- [x] Zmrazená regresná sada 35 vstupov s kontrolou odtlačkov. Diagnostické čísla v [protokole](dog-communication/results.md). Zákaz tréningu na tejto sade. Nezávislá zapečatená sada zatiaľ chýba.
- [x] Krátke stopy, odmietnutie nejednoznačného priradenia, relatívna geometria labiek, hlavy a trupu, prerušenie pri veľkej zmene obrazu. Posun a zoom overené synteticky.
- [x] Lokálna periodicita a úroveň v 50 ms oknách. Súbežné kategórie zvukov, porovnanie výrezov pri nose a intervaly pred, počas a po zvuku. Bez automatického určenia pôvodcu.
- [x] Výber troch typov médií, graf, časové skoky, rýchlosť prehrávania, zoznam pozorovaní aj pre tiché video a kostra v exporte. Fotografia používa vlastný statický náhľad.
- [x] Katalóg pozorovaní s prameňmi, lokálny záznam v2 a oddelený offline nástroj na kontrolu zhody. Verejný príspevok zostáva v1.
- [x] Nastaviteľný úsek do 60 s s predvolenými 30 s. Zrušenie a opätovné spustenie overené v Chromium.
- [ ] Pred uvoľnením doplniť nezávislé anotácie, kontroly na fyzických zariadeniach a oddelené posúdenie nových meraní. Nezavádzať trvalé profily, separáciu, predpovede ani ďalšie váhy pred validáciou.

## Rozhodnutia o zdrojoch

- [DogFLW](https://github.com/martvelge/DogFLW) má 4 335 obrázkov a 46 bodov. Dataset aj [posudzované váhy](https://huggingface.co/hugocornellier/dog-face-landmarks) sú CC BY-NC 4.0. Pre web s reklamou nemáme doložené oprávnenie. Do repozitára sa nepridali obrázky ani váhy.
- [Dog-Pose](https://github.com/ultralytics/ultralytics/blob/main/ultralytics/cfg/datasets/dog-pose.yaml) opisuje 24 bodov. [Stanford Dogs](https://vision.stanford.edu/aditya86/ImageNetDogs/main.html) je zdrojom snímok. Zverejnenie definície datasetu nerieši automaticky práva k obrázkom a konkrétnym váham. Pred použitím skontrolovať [podmienky Ultralytics](https://www.ultralytics.com/license), pôvod a distribúciu váh aj merania na cieľových zariadeniach. Zatiaľ nezapojené.
- [Abzaliev a kol.](https://aclanthology.org/2024.lrec-main.1432/) skúmajú klasifikáciu na základe Wav2Vec2. Hrozí naučenie identity, prostredia alebo najčastejšej triedy. Pred porovnaním potrebujeme konkrétne váhy, licenciu a test podľa psov. Výsledky práce nepoužívame ako percentá pre používateľov Psipedie.
- [YIN](https://pubmed.ncbi.nlm.nih.gov/12002874/) je podklad pre odhad periódy. Ide o zjednodušenú implementáciu s vlastnými testami tónov. Zašumené alebo zmiešané úseky nepoužívame ako meranie hlasu jednotlivého psa.
- Katalóg v lib/dog-voice-ethogram.ts odkazuje na štúdie o pohyboch tváre, herných úklonách, chvoste a vokalizácii. Zobrazovanie bodov AP-10K nepredstavuje automatické kódovanie DogFACS.
