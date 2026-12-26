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

## Dodatočná skúška odolnosti a skutočných videí (26. 12. 2026)

- 20 rôznych nahrávok štekotu z 10 psov (dva kontexty na psa), z výskumu Yin & McCowan (2004), [archív nahrávok](https://archive.org/details/dog_barks). Nepublikujeme ich zvuk. Do YAMNet TFLite sme poslali rovnaké 0,975 s okná a produkčné rozhodovanie z TypeScriptu. Nejde o anotáciu každého jednotlivého zvuku. Test zahŕňa normálny záznam, −24 dB a umelo pridaný biely šum (RMS šumu 0,56 RMS signálu, približne 5 dB SNR).
- Pôvodný model: psí zvuk v 20/20 bežných, 20/20 stíšených a 16/20 zašumených klipoch; štekot konkrétne v 13/20 zašumených klipoch. Ticho, biely šum, tón 440 Hz a brum 60 Hz: 0/4 falošných detekcií.
- Experiment so spektrálnym odčítaním nepriniesol zlepšenie na úrovni klipov, nepoužili sme ho. Druhá cesta je pásmový filter 80–2800 Hz pri 16 kHz, len ako náhradný pohľad, pokiaľ pôvodné okno nerozpoznalo žiadny psí zvuk. Vyžadujeme výsledné skóre min. 0,35 a nemeníme pôvodný zvuk ani akustické deskriptory. V oddelenej polovici psov boli rozpoznané psie zvuky v 9/10 zašumených klipoch namiesto 8/10; celkový výsledok 18/20 namiesto 16/20. Určenie konkrétneho šteku zostalo 13/20. Pri všetkých štyroch syntetických negatívach a overenom hnedom šume nevznikol falošný psí zvuk; toto nie je dôkaz bezchybnosti na skutočných negatívnych zvukoch. Pre ďalšie zvukové triedy sa príliš slabé výsledky neodhadujú.
- Browser (Chromium): všetkých 10/10 prípadov z pôvodnej licencovanej sady prešlo (normálne a −35 dB: štekot, dva vrčania, kňučanie, hnedý šum).

### Videá – reálny browser, 2 vzorky za sekundu

| Zdroj                                                                                                                                                                     | Snímky | Zistenie                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: | --------------------------------------------------------------------------------------------------------- |
| [Imbir – jedno zaštekanie](https://commons.wikimedia.org/wiki/File:Imbir_-_szczekni%C4%99cie.webm), Julo, CC BY-SA 4.0                                                    |      3 | pes 3/3, 10 anatomických bodov na snímku, rozpoznaný štekot                                               |
| [Goldendoodle a čierny labrador pri hre](https://commons.wikimedia.org/wiki/File:Goldendoodle_and_Black_Lab_puppies_playing_in_slow_motion.webm), Tim Sweet, CC BY-SA 3.0 |     14 | aspoň jeden pes 14/14; dva psy 11/14; bez spoľahlivého odhadu sed/stoj/ľah počas behu                     |
| [Ležiaci pes v Batumi](https://commons.wikimedia.org/wiki/File:Batumi2025dog-laying-relax.webm), Vitaly Zdanevich, CC BY 4.0                                              |     14 | pes 8/14; prvé sekundy pes nie je v zábere, netypická poloha na chrbte sa neodhadla                       |
| [Kňučiaci pes za plotom](https://commons.wikimedia.org/wiki/File:Dog_whimpering.webm), Андрей Романенко                                                                   |     14 | kňučanie zachytené, malé vzdialené telo za plotom 0/14 detekcií; nepriraďujeme zvuk k neviditeľnej papuli |

Skúšané úseky max. 7 s, privátne lokálne spracovanie, bez redistribúcie videí. Výsledky pred najnovšou opravou šumu používajú reálny anatomický model, ale nepodporujú tvrdenie o doslovnom preklade. Ďalšia priorita: detekcia malého psa za prekážkou, rôzne orientácie tela, a samostatné validované obrysy papule.

### Regression: missing evidence and speaker attribution (26 December)

Added three deterministic regression tests: two short barks with no acoustic descriptors cannot establish regularity or alert/frustration; fast tonal barks and partial descriptors cannot masquerade as harsh barks; unassigned audio cannot earn medium interpretation confidence merely from multiple explanatory strings. Sequence interpretation now needs at least three measured calls, two gaps, at least 75% descriptor coverage, and actual acoustic support. Confidence no longer grows with the length of the evidence list. Static 2-D shoulder–hip distance is not interpreted as evidence of forward weight shift. These tests are logic checks, not a validated translation of dog communication. All 36 unit tests passed.


### Live browser regression, 26 December

A private, owner-supplied 5.97 s portrait MP4 reproduced a production-only stall. H.264/AAC decoded successfully, but TFJS selected the threaded SIMD binary even with one requested thread; its blob worker importScripts failed under the beta page security policy and blocked visual inference. A browser-local intercept of the exact production JS (no site changes, no media uploads) disabled WASM multithread support and verified the nonthreaded SIMD binary loaded. A second bounded quarter-window evaluation when the original dog class score is borderline recovered one generic canine sound segment, without asserting a subtype or speaker; no threshold lowering. With both fixes the real video returned one ~0.49 s generic audio segment and 7/12 body frames containing a dog (voice view 67%); partially visible anatomy was limited (3/17 at the selected frame). This is one regression case, not an accuracy estimate. No private video, audio, image or identifying metadata is checked into the repository. New deterministic checks cover deadline/late disposal and conservative shifted recovery; complete CI before release.

### Surroundings and timing

Reuse unfiltered full-frame COCO labels in detailed body analysis. Record people, vehicles and other animals separately from dogs; only repeated/strong observations identify a class, and repeated weaker livestock labels are reported as a possible larger animal, without asserting species. Time-aligned sound and co-presence are observations, not causal inference or speaker identification. The same private clip's full-frame COCO trace had two low-confidence livestock labels (0.45 and 0.48), so this case must not be presented as a confirmed horse/cow identification. Two added deterministic tests verify co-presence/timing and ambiguity/missing-data handling. Four new regression tests pass. No private media is stored or committed.
### Zjednotenie prahov a eskalácia série (26. 12. 2026, večer)

Kalibrácia prahov drsnosti (0,35) a tonality (0,02) platila len pre
`classifyBarkSequence`; interpretácia jednotlivého zvuku v
`interpretVocalEvent` stále používala nedosiahnuteľné prahy 0,55/0,08, takže
typický reálny štekot (mediány 0,31/0,012) nebol ani „drsný“, ani „tonálny“.
Prahy sú teraz zdieľané konštanty `HARSH_ROUGHNESS`/`TONAL_TONALITY`.
Séria štekov navyše hlási eskaláciu/upokojovanie (skracovanie pauz a rast
drsnosti medzi prvou a druhou polovicou série) a duplicitné označenie toho
istého signálu reči tela sa už nepočíta ako nezávislý dôkaz istoty.
Regresné testy: 39/39.
