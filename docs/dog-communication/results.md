# Protokol lokálnej regresie • v1

Porovnanie main c592f01d a pracovnej vetvy local-17-v2, Chromium v Linuxe. Obe merania použili tie isté pôvodné lokálne váhy. Nevykonal sa tréning ani úprava klasifikačných prahov YAMNet alebo tried postoja. Nové pravidlá pre stopy, zmeny scény, prekryv kategórií a periodicitu sú experimentálne, bez populačnej kalibrácie.

| Úloha                                              |        Základ |      Kandidát |
| -------------------------------------------------- | ------------: | ------------: |
| Trieda prvého psieho prejavu alebo žiadny prejav   |         10/10 |         10/10 |
| Hnedý šum nesprávne označený ako pes               |           0/2 |           0/2 |
| Správny postoj na fotografiách zo všetkých vstupov |          9/21 |          9/21 |
| Určený postoj, ktorý nesedel so štítkom            |           0/9 |           0/9 |
| Bez odpovede na postoj                             |         12/21 |         12/21 |
| Sed, stoj, ľah • správne z celku                   | 4/6, 3/8, 2/7 | 4/6, 3/8, 2/7 |
| Batumi • snímky s detekciou psa                    |          8/14 |          8/14 |
| Kňučanie psa za plotom • obraz                     |          0/17 |          0/17 |
| Hra dvoch psov • aspoň jeden / obaja               |  14/14, 12/14 |  14/14, 12/14 |
| Imbir • pes v obraze                               |           4/4 |           4/4 |

Kňučanie za plotom malo aj detekcie štekania, vrčania a všeobecného psieho zvuku. Nemáme anotáciu každého okamihu, preto sa správnosť týchto úsekov nedá tvrdiť. Pri hre dvoch psov vzniklo sedem lokálnych stôp. Číslo stopy nesmie slúžiť na sčítanie psov. Chýba referenčná identita, miera zámen je neznáma. Nikomu sa automaticky nepriradil hlas. Chýbajú zlaté štítky pôvodcu a emócie. Nesprávne priradenie hlasu sa uvádza ako nevyhodnotené, nie ako nula chýb.

## Čas

End-to-end test zahŕňa načítanie modelov z lokálneho servera, analýzu zvuku a tela aj vykreslenie. Rovnaký MOV labradora, tri merania na každú verziu, so studenou stránkou v Chromium pri šírke 390 px. Poradie A B B A A B. Čas v ms od kliknutia po dostupný export.

| Verzia | Časy v ms           | Medián | Pes v obraze | Zvukové úseky |
| ------ | ------------------- | -----: | -----------: | ------------: |
| A      | 16496, 16438, 14476 |  16438 |        15/17 |             2 |
| B      | 12034, 13549, 11529 |  12034 |        15/17 |             2 |

Približne o 27 % kratší medián v jednom scenári po vynechaní duplicitnej detekcie. Pri ručnom výbere papule zostáva samostatné sledovanie. V samostatnom teste modulov bez duplicitného prechodu boli mediány zvuk 485,5 → 648 ms, fotografie 2419 → 2920 ms, video 19068 → 20754 ms. Tieto behy zdieľali CPU s ďalšími úlohami. Nemožno z nich oddeliť vplyv záťaže ani tvrdiť všeobecné zrýchlenie. Fyzický iPhone a pamäťový profil chýbajú.

## Reprodukcia

Záznamy baseline.jsonl a candidate.jsonl obsahujú iba technické merania referenčných vzoriek. Hash každého súboru musí sedieť s tests/fixtures/dog-voice-lab/locked-evaluation.json. Používať iba na regresiu. Časť materiálov bola skúmaná pred zostavením sady, nemá status slepého testu. Odvodené hlasitosti toho istého záznamu sú v jednej skupine. Desať audiosúborov je päť zdrojov s dvoma úrovňami. Tri videá majú zvuk, jedno je bez zvukovej stopy. Prvých najviac sedem sekúnd, dve vzorky za sekundu plus dodatočné vzorky pri zvukoch.

- Priečinok quiet-audio obsahuje WAV z [overovacieho behu](https://github.com/investradarsk/psipedia-sk/actions/runs/52018511108) alebo z tests/dog-voice-quiet-browser.mjs. Pre end-to-end test sa použil webkit-mobile/dog.mov z rovnakého behu.
- Priečinok photos obsahuje súbory podľa položiek thumb z tests/fixtures/dog-voice-lab/validation-photos.json, nazvané podľa id s príponou .jpg. Štítky sú orientačné. Pri teste sme použili celú snímku.
- Priečinok video obsahuje pôvodné verejné videá so zdrojmi a autorstvom v [predošlom protokole](../dog-voice-validation.md). Nepribaľovať súkromné videá. Licencie a prípadnú redistribúciu posúdiť osobitne.
- Pre porovnanie na staršej revízii použiť rovnaký benchmark skript aj v nej. Pripraviť modely cez node scripts/prepare-dog-lab-assets.mjs. Testovací nástroj používa lokálny esbuild 0.25.12, Playwright a Chromium. Nevyžaduje API ani produkčné tajomstvá.

```sh
node scripts/dog-communication-benchmark.mjs /path/to/inputs > /tmp/measurements.jsonl
node scripts/dog-communication-report.mjs docs/dog-communication/baseline.jsonl docs/dog-communication/candidate.jsonl
```

## Súkromný záznam a odborná kontrola

JSON v2 sa vytvorí iba pri lokálnom stiahnutí. Môže obsahovať osobné poznámky. Neposielať ho bez samostatného súhlasu. Existujúci voliteľný príspevok v1 na server posiela iba pôvodný zoznam povolených polí. Rozšírený lokálny záznam ani médiá sa tým neprenášajú. Pri videu nad 30 s alebo nad 64 zvukov je príspevok v1 nedostupný.

Offline databázu smie obsluhovať oprávnený hodnotiteľ s lokálnymi testovacími údajmi alebo so samostatne povoleným záznamom. Príkazy pracujú v novom súkromnom súbore SQLite mimo produkcie. Používateľská rola v JSON nezakladá rolu hodnotiteľa. CLI nie je prístupový systém a nepotvrdzuje totožnosť hodnotiteľa. Dvaja rôzni lokálni hodnotitelia môžu označiť meranie, ďalšia revízia nahradí ich hlas pri výpočte zhody. Zhoda nie je automatickým povolením tréningu.

```sh
node scripts/dog-observations.mjs /private/local.sqlite import /private/observation.json
node scripts/dog-observations.mjs /private/local.sqlite quality
node scripts/dog-observations.mjs /private/local.sqlite review 1 reviewer-A unknown
node scripts/dog-observations.mjs /private/local.sqlite review 1 reviewer-B unknown
```
