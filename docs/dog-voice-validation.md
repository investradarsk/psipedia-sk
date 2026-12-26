# Psí hlas — validácia na verejných dátach (2026-12-26)

Cieľ: naučiť/kalibrovať analýzu štekania a reči tela na verejných videách,
fotkách a zvukoch, ktoré sa dajú legálne použiť. Do vzorky smú len médiá
s licenciou **CC0, public domain alebo CC BY** (komerčné použitie, najviac
s uvedením autora). CC BY-SA, CC BY-NC, CC BY-ND a Sampling+ sú vylúčené,
aby odvodené kalibračné artefakty neboli zaťažené. Filter je v
`lib/dog-voice-validation.ts` (`isCalibrationLicence`) a je pokrytý testami.
Médiá sa do repozitára neukladajú; skript ich cachuje mimo neho.

Opakovateľný beh:

```bash
node --experimental-strip-types scripts/dog-voice-validation.mjs
```

(vyžaduje `unzip`, `ffmpeg` a sieť; report JSON skončí v cache adresári)

## Zdroje a licencie

### Zvuk: FSD50K

- Fonseca et al. 2020, FSD50K dev set, Zenodo 4060432
  (https://zenodo.org/records/4060432). Ground truth a licencie jednotlivých
  klipov sú zo Zenodo; jednotlivé WAV súbory sa sťahujú z Hugging Face
  zrkadla `Fhrozen/FSD50k`, lebo Zenodo distribuuje len niekoľkogigabajtové
  delená archívy. Dataset ako celok je CC BY 4.0, každý klip má vlastnú
  licenciu z Freesound.
- Z 414 klipov so štítkom Bark v dev sete je po licenčnom filtri a požiadavke
  čistých štítkov (len Bark/Dog/Domestic_animals_and_pets/Animal)
  použiteľných **135** (69 CC0, 66 CC BY 3.0); 253 klipov CC BY-NC a 6
  Sampling+ bolo vylúčených. Ďalšie použiteľné pooly: Growling+Dog **31**,
  Dog bez Bark/Growling **191**, negatívne (bez Animal) **32 458**.
- Vzorka (deterministický rovnomerný výber podľa ID, opakovateľný):
  **60 bark, 30 growl, 30 dog-other, 30 negative = 150 klipov**, 107 MB,
  103 rôznych uploaderov, licencie 66× CC0 a 84× CC BY 3.0. Každý klip má
  v reporte SHA-256, uploadera a titulok pre atribúciu.

### Fotky: Wikimedia Commons

- Kategórie Sitting dogs / Standing dogs / Lying dogs. Z prvých 500 členov
  každej kategórie prešlo licenčným filtrom 163 / 56 / 174 fotiek.
- Kategórie na Commons sú hlučné (v náhodnej vzorke 12+12+12 bola napr.
  ležiaca fotka v „sitting“ a stojace šteňa tiež), preto je každá vzorková
  fotka vizuálne skontrolovaná človekom a má ručne nakreslený rámik psa.
  Manifest: `tests/fixtures/dog-voice-lab/validation-photos.json`
  (len metadáta: titulok, autor, licencia, URL, rámik; žiadne médiá).
- Vzorka: **21 fotiek** (6 sediacich, 8 stojacich, 7 ležiacich),
  licencie 6× CC0, 6× public domain, 7× CC BY 2.0, 1× CC BY 3.0, 1× CC BY 4.0.

### Zdroje, ktoré sa nepoužili

Openverse API anonymne vracalo HTTP 429. DogSpeak a ESC-50 sú CC BY-NC-SA /
CC BY-NC, SuperAnimal-Quadruped-80K akademické nekomerčné, AP-10K má
rozporuplné licenčné vyhlásenia — nič z toho sa na kalibráciu nepoužilo
(podrobnosti v registri `publicSourceRegistry`).

## Výsledky: zvuk

Mediány akustických deskriptorov (produktová funkcia `acousticFeatures`,
energetická segmentácia udalostí):

| trieda    | n   | udalostí | trvanie udalosti | drsnosť | tonalita | dominantná Hz | centroid Hz |
| --------- | --- | -------- | ---------------- | ------- | -------- | ------------- | ----------- |
| bark      | 60  | 3,0      | 0,25 s           | 0,31    | 0,012    | 582           | 1 251       |
| growl     | 30  | 1,0      | 0,60 s           | 0,26    | 0,007    | 159           | 985         |
| dog-other | 30  | 2,0      | 0,45 s           | 0,29    | 0,015    | 500           | 1 308       |
| negative  | 30  | 1,0      | 0,70 s           | 0,54    | 0,010    | 277           | 2 150       |

Čo sa model naučil / čo sa kalibrovalo:

1. **Prah drsnosti 0,55 bol pre reálne šteky nedosiahnuteľný** — medián
   drsnosti bark klipov je 0,30 a len 2/60 klipov malo medián ≥ 0,55.
   V `classifyBarkSequence` je prah znížený na **0,35**.
2. **Prah tonality 0,08 nikdy nepadol** — medián tonality bark je 0,012,
   0/60 klipov ≥ 0,08. Prah je znížený na **0,02** (14/60 klipov).
   Po kalibrácii sa rozdelenie vzorov bark klipov zmenilo z
   poplach 19 / kontakt 1 / zmiešaný 20 / neurčený 20 na
   **poplach 21 / kontakt 5 / zmiešaný 14 / neurčený 20**.
   „Neurčený“ je väčšinou jeden štekot v klipe — séria sa z neho neurčí
   a systém to poctivo priznáva.
3. Vrčanie sa od štekania akusticky odlišuje najmä nízkou dominantnou
   frekvenciou (medián 159 Hz vs 582 Hz) a dlhšou udalosťou (0,60 s vs
   0,25 s), v súlade s Mortonovými pravidlami.

Exploratívne akustické pravidlo (len deskriptory, bez YAMNetu; v skripte
`acousticOnlyPredict`) dosiahlo na celej vzorke presnosť **56,0 %**
(Wilson 95 % interval 48,0–63,7 %, pokrytie 96,7 %):

| trieda    | precision | recall | hlavné chyby               |
| --------- | --------- | ------ | -------------------------- |
| bark      | 72,7 %    | 66,7 % | 12× dog-other, 6× negative |
| growl     | 54,5 %    | 60,0 % | 8× dog-other               |
| dog-other | 33,3 %    | 33,3 % | 9× bark, 5× negative       |
| negative  | 59,3 %    | 53,3 % | 10× growl                  |

Záver: samotné ručné deskriptory na klasifikáciu nestačia (najmä
dog-other vs bark a tiché negatívne zvuky vs growl). Preto produktová
klasifikácia zostáva na YAMNete v prehliadači a deskriptory slúžia len ako
podporný dôkaz; pravidlo sa do produktu nenasadilo. YAMNet samotný sa
v tomto behu nevalidoval (beží v prehliadači; pokrývajú ho browser
fixtures), čo je hranica tejto správy.

## Výsledky: fotky / postoj

Pred kalibráciou (pôvodné váhy `estimatePosture`): správne **4/21**
(19,0 %), zodpovedaných 8/21. Väčšina stojacich a ležiacich psov skončila
ako „neurčený“, lebo medzery medzi nohami sa na tráve/pozadí často
namerali ako 0 a skóre nedosiahlo prah.

Čo vzorka ukázala a čo sa kalibrovalo:

- Sediaci psi mali pomer výšky/šírky rámika ≥ 1,46, ostatní ≤ 1,13 —
  vysoký rámik je najsilnejší signál sedenia (váha 3 pri aspect ≥ 1,35).
- Medzera medzi nohami je nespoľahlivá (stojaci 0,00–0,65), preto má
  menšiu váhu a stojaci postoj podporuje aj stredná šírka siluety a
  ťažisko v hornej polovici.
- Ležiaci psi majú široký, nízko vyplnený obrys (fill ≤ 0,45).
- Prah rozhodnutia znížený zo skóre 4 na 3 pri zachovanom odstupe ≥ 1.

Po kalibrácii na tej istej vzorke: správne **13/21 (61,9 %**, Wilson
40,9–79,2 %), zodpovedaných 19/21 (pokrytie 90,5 %), presnosť zo
zodpovedaných 68,4 %:

| postoj  | precision    | recall       | chyby                   |
| ------- | ------------ | ------------ | ----------------------- |
| sediaci | 100 % (5/5)  | 83,3 % (5/6) | 1× stojaci              |
| stojaci | 50,0 % (4/8) | 50,0 % (4/8) | 2× ležiaci, 2× neurčený |
| ležiaci | 66,7 % (4/6) | 57,1 % (4/7) | 3× stojaci              |

Pozor: kalibrácia aj hodnotenie sú na tej istej malej vzorke (n=21) a
rámiky sú ručné, nie z detektora. Čísla sú preto optimistické a slúžia na
nastavenie váh, nie ako dôkaz presnosti v prevádzke. Najslabšie je
rozlíšenie stojaci vs ležiaci spredu/zboku pri splývajúcom pozadí;
skutočný skok dá až model anatomických bodov a väčšia vzorka s rámikmi
z detektora.

## Ďalšie kroky

1. Rozšíriť fotkovú vzorku (cieľ 50+/trieda) a použiť rámiky z detektora
   namiesto ručných, vrátane videí.
2. Validovať YAMNet v prehliadači na FSD50K vzorke (browser harness),
   merať precision/recall pre Bark/Growling/Dog.
3. Zbierať spätnú väzbu používateľov („trafil/netrafil“) a kalibrovať
   istotu až od 30 hodnotení (už implementované v `summarizeFeedback`).
