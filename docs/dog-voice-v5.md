# Psí hlas v5 — porozumenie zámeru psa (plán, stav, meranie)

Zadanie Martina (27. 12. 2026): v4 nenasadzovať, pokračovať rovno vo v5.
Cieľ: používateľ nahrá video svojho psa a dostane zmysluplnú odpoveď na
„Čo mi chce môj pes povedať?“ — ako **odhad zámeru s dôkazmi, istotou a
alternatívou**, nikdy ako doslovný preklad. Grafika sa v tejto fáze nerieši.

Kód základu v5: `lib/dog-voice-v5.ts` (čistá, testovaná logika bez
zabaleného modelu). Validácia v4: `docs/dog-voice-validation.md`.

## Čo je hotové v tomto kroku

1. **Anatomická analýza (rozhranie + meranie z časového radu)**
   - Schéma: súčasných 17 bodov + 12 rozšírených cieľových bodov (špičky
     a korene uší, stred a špička chvosta, sánka, kútiky papule, kohútik,
     hruď, brucho).
   - `anatomyAvailability` hlási, ktoré kanály (oči/uši/papuľa/hlava/
     chvost/labky/telo) dodané body skutočne podporujú.
   - `analyzeAnatomyTimeline` meria z časového radu: chvost (výška voči
     koreňu, bočná amplitúda, rýchlosť, zmeny smeru, vychýlenie), hlavu
     (náklon, otočenie, zmeny smeru), asymetriu uší, otvorenie papule,
     dvíhanie/prešľapovanie labiek, pohyb tela a striedanie cieľov pohľadu.
   - Chýbajúci bod = `null` + explicitný zoznam nedostupných kanálov.
     Nič sa neodhaduje z obrysu. Prahy v dôkazoch sú predbežné a
     nevalidované; popisujú geometriu, nie emóciu.

2. **Predmety a interakcie**
   - Druhy: loptička, hračka, konár, miska, granule, pamlsok, dvere,
     brána, vôdzka, človek, iné zviera, pelech, gauč, auto, plot, prekážka.
   - `analyzeInteractions` z trackovaných rámikov odvodzuje približovanie,
     ustupovanie, dotyk papuľou, nesenie, pustenie predmetu, striedanie
     pohľadu predmet↔človek, plot medzi psom a cieľom a opakované návštevy
     (napr. dverí).

3. **Model zámerov (~40 kategórií)**
   - Katalóg 40 zámerov s kandidátskymi titulkami („Hoď mi ju ešte raz!“,
     „Nedáš mi niečo dobré?“, „Chcel by som ísť von.“, „Poď sa so mnou
     hrať!“, „Prosím, nechaj mi priestor.“, „Čo je to?“, „Pozor, niekto je
     tu!“, „Zostaň chvíľu pri mne.“ atď.).
   - Skórovanie z pozorovaných znakov (signály tela, interakcie, zvuk,
     kontext, anatómia). Odpoveď len pri ≥2 podporných znakoch, skóre ≥4,
     náskoku ≥2 pred druhou možnosťou a bez konfliktu (napr. hracia úklona
     - stuhnutie/vrčanie). Inak systém **abstinuje** a ukáže kandidátov.
   - Váhy sú expertné priory, nie nameraná presnosť. Nahradí/kalibruje ich
     až označený dataset.

4. **Zvukový model — databáza a porovnanie kandidátov**
   - Cieľ 20 000 nahrávok je v kóde (`audioDatasetTargets`): štekanie
     5 000, vrčanie 2 000, kňučanie 2 000, vytie 1 000, mrnčanie/povzdychy
     1 000, dýchanie/dychčanie 1 000, ľudia/okolie 5 000, iné zvieratá 3 000.
   - `audioDatasetProgress` počíta len licenčne čisté klipy (CC0/CC BY);
     NC/SA/ND/Sampling+ sa odmietajú existujúcim filtrom.
   - `splitByGroup` delí train/test podľa psa/uploadera, aby ten istý pes
     nebol v oboch častiach (únik dát).
   - Kandidáti (licencie overené 27. 12. 2026, žiadny sa nenasadzuje bez
     benchmarku): YAMNet — Apache-2.0 kód aj váhy, súčasný klasifikátor;
     Wav2Vec2 base — Apache-2.0 checkpoint / MIT fairseq, treba vlastnú
     hlavu a je veľký do prehliadača, predtrénovaný na ľudskej reči;
     BarkNet-Edge (BarkLM) — MIT repozitár, ale uvádzaná presnosť je na
     syntetických dátach (77 klipov), nie dôkaz na reálnych psoch; vlastný
     Psipedia model — až po nazbieraní dát.

5. **Časová inteligencia**
   - `buildEventTimeline`: všimnutie si cieľa (zmena pohľadu),
     približovanie, dotyk papuľou (očuchávanie/olizovanie treba potvrdiť
     obrazom), ustúpenie, zmena postoja, čas zvuku. Pri zvuku sa výslovne
     uvádza, že pôvodcu z audia neurčujeme.

6. **Individuálne učenie profilu psa**
   - Profil len so súhlasom majiteľa, lokálne, bez ukladania médií.
   - Baseline (priemer/rozptyl) bežného šteku, polohy uší/chvosta a ďalších
     metrík; odchýlka od vlastného normálu (`profileDeviation`, až od
     5 pozorovaní).
   - Spätná väzba majiteľa (potvrdené/opravené) mení prior zámeru najviac
     o ±0,75 — nikdy neprebije dôkazy z videa.

7. **Merateľné ciele a brány kvality**
   - `qualityMetrics`: makro F1, falošné detekcie na negatívnych klipoch,
     miera odpovedí, presnosť z odpovedaných.
   - `evaluateQualityGates` porovnáva namerané hodnoty s cieľmi; `null`
     znamená „zatiaľ nemerané“, nie splnené.

## Úprimný stav voči cieľom v5 (27. 12. 2026)

| Oblasť                              | Cieľ v5 | Namerané dnes                                                                          | Stav |
| ----------------------------------- | ------- | -------------------------------------------------------------------------------------- | ---- |
| Záchyt viditeľného psa              | ≥ 95 %  | nemerané na nezávislej sade                                                            | ❌   |
| Záchyt čiastočne zakrytého psa      | ≥ 85 %  | pes za plotom 0/8 snímok (1 video), kňučiaci pes za plotom 0/14                        | ❌   |
| Lokalizácia papule                  | ≥ 85 %  | nemerané                                                                               | ❌   |
| Postoj pri viditeľnom tele          | ≥ 85 %  | 13/21 = 61,9 % (malá vzorka, kalibrácia aj hodnotenie na nej — optimistické)           | ❌   |
| Klasifikácia zvukov makro F1        | ≥ 0,85  | samotné akustické deskriptory 56 % presnosť; YAMNet na nezávislej sade nemeraný        | ❌   |
| Falošné detekcie (negatívne)        | ≤ 5 %   | len syntetické negatíva 0/4 + hnedý šum; reálne negatíva nemerané                      | ❌   |
| Správnosť konkrétnych interpretácií | ≥ 80 %  | nemerané; chýba označená sada zámerov aj miera odpovedí v prevádzke                    | ❌   |
| Zvuková databáza                    | 20 000  | licenčne použiteľné pooly FSD50K: bark 135, growl 31, dog-other 191; vzorka 150 klipov | ❌   |

Žiadny cieľ v5 zatiaľ nie je splnený. Tento krok dodáva meraciu a
rozhodovaciu kostru, nie natrénovanú inteligenciu.

## Ďalšie kroky v poradí očakávaného prínosu

1. **Detektor zakrytého psa** — rescue nasadený v tomto PR: dlaždicové
   výrezy pri každom pomere strán, keď full-frame nemá istého psa (predtým
   len portrét/veľmi široké a slabé detekcie sa filtrovali ≥ 0,6), slabý
   zásah platí len s potvrdením z nezávislého výrezu, pri prázdnom výsledku
   druhý engine (MediaPipe ↔ COCO-SSD), detekcia 2× častejšie, kým sa pes
   nenájde. Čistá logika v `lib/dog-voice-detector.ts` s testami. Zostáva:
   zmerať záchyt na verejných videách CC0/CC BY (plot/tieň) voči cieľu
   ≥ 85 % — zatiaľ nemerané, cieľ nie je splnený.
2. **Rozšírená anatómia**: overiť licenciu váh a presnosť po bodoch pre
   kandidátov (rtmlib/RTMPose animal — kód Apache-2.0, váhy samostatne;
   SuperAnimal akademický nekomerčný — vylúčený; AP-10K rozporuplná
   licencia — nepoužívať na tréning). Dovtedy rozšírené body nedodávať.
3. **Detektor predmetov**: vybrať model s overenou licenciou váh aj
   tréningových dát, merať po triedach (loptička/miska/dvere/plot/človek).
4. **Zvuková databáza**: zbierať CC0/CC BY + dobrovoľné nahrávky so
   súhlasom, deliť podľa psa, benchmark YAMNet vs Wav2Vec2-hlava vs
   BarkNet-Edge architektúra vs vlastný model na tej istej testovacej sade.
5. **Označená sada zámerov**: videá s kontextom a potvrdeným zámerom
   (majiteľ + odborné posúdenie), merať presnosť interpretácií spolu
   s mierou odpovedí; kalibrovať váhy katalógu až na nej.
6. **Profil psa v UI** so súhlasom a spätnou väzbou na každý výsledok.

## Pravidlá, ktoré v5 nesmie porušiť

- Dva výstupy: odhad zámeru a reč tela, nikdy doslovný preklad.
- Istota + dôkazy + alternatíva; pri nedostatku dôkazov abstinencia.
- Kontext ~10 s pred zvukom; rovnaký štekot pri hre, plote a na prechádzke
  znamená rôzne veci (dvere: potreba vs prechádzka sa zo samotného modelu
  spoľahlivo nerozlíši).
- Len licenčne čisté dáta (CC0/CC BY) na učenie/kalibráciu; obmedzené
  datasety mimo produkcie.
- Viac psov: časové značky a ručné priradenie; pôvodcu šteku z audia
  neurčovať.

## Regression: duplicate crop detections (27. 12. 2026)

A six-second portrait test with one partially visible dog and a larger animal produced two dog boxes at two sampled times: one box around the body and one around the head. At 2.45 s the detector scores were 0.88 and 0.48; both anatomy estimates independently localized the same right eye and nose. This incorrectly triggered the multiple-dogs interpretation. The fix reconciles overlapping detections before tracking when the nose and another head landmark coincide in image coordinates, scaled by the smaller box and aspect ratio. Distinct noses, missing landmarks, and non-overlapping detections remain separate. The regression fixture contains rounded geometry only; no source media or identifying details are committed. This verifies duplicate reconciliation for the recorded example, not general model accuracy or an improvement to other-animal recognition.

## Scene evidence rescue

The prior detailed detector discarded all scene classes from the MediaPipe engine
and from every tiled inference, even when cropped views revealed a partially
visible near-camera actor. Both existing engines now expose scene observations.
Candidate crop boxes are projected into original-frame coordinates; a crop-only
actor needs independent overlapping-view corroboration. Conflicting livestock
labels are reported only as a possible larger animal. Existing video-level
temporal corroboration remains in place. No new weights or external service.
The regression test covers coordinate mapping, absent corroboration, duplicate
views, distinct locations and conflicting species. This is a pipeline fix,
not a measured improvement in live animal recognition or intent accuracy.

## Automatic-first report (no user hints)

The public and admin lab analyzes the selected media with no situation, breed,
manual body cue, dog count, speaker label or owner context injected into the
automatic captions. User feedback becomes available after completion and is kept
in the separately labeled local/consented observation record. It does not change
captions, automatic report or exported subtitle attribution.

The report shows confirmed scene observations, raw detection coverage, available
anatomical landmarks per tracked dog and per region, tentative pose, projected
distance changes only across contiguous observations, event context before/during/
after each sound, and three-second visual windows including silent intervals.
Non-observable body regions are explicitly marked. No new anatomy weights are
introduced: ears, jaws and tail tips are still not measured. The report does not
claim a literal translation, calibrated probability or improved model accuracy.
