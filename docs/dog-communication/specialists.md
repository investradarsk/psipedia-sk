# Psipedia • experimentálne modely a kontrola prenosu na video

Pracovná verzia 3, 27. 12. 2026. Žiadny nový model sa v prehliadači nenačítava. Zmena v prehrávači vyberá najdlhší súvislý výskyt každého nameraného znaku v zábere s jedným psom. Časy sú v pôvodnom videu. Chýbajúci pes, zmena stopy, strih alebo medzera nad 0,55 s prerušujú sériu. Pri viacerých psoch sa spoločný súhrn týchto znakov nevytvára. Smer hlavy vychádza z polohy nosa voči krku pri viditeľnom oku. Neurčuje cieľ pohľadu.

## Porovnanie modelov

Všetky výsledky sú vývojové. Skupiny ostávajú oddelené v každom kole. Vyhodnotenie zahŕňa opakovane skúmané dáta. Pre výber modelu preto treba ďalšiu nezávislú sadu. Podrobnosti vrátane zámen tried sú v [specialists.json](specialists.json).

| Úloha                                            | Referencia                  | Experiment                         | Záver                                                                                                                            |
| ------------------------------------------------ | --------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 163 klipov, päť tried pohybu alebo postoja       | 110 správne, makro F1 0,676 | 116 správne, makro F1 0,706        | Pribudlo 28 príznakov z výšky bodov v obraze. Sed 26 → 29 z 34, ľah 26 → 29 zo 44, jedenie/pitie 14 → 13 z 22.                   |
| 1 514 vopred označených zvukových úsekov pri hre | 80,45 %, makro F1 0,527     | ExtraTrees 82,36 %, makro F1 0,539 | Štek alebo vyšteknutie 24 → 42 zo 48. Vrčanie 133 → 113 zo 188. Kňučanie 1 → 0 zo 7.                                             |
| 46 záznamov s pripravenými súradnicami tváre     | 34 správne                  | SVM 33, ExtraTrees 32              | Zachovať pôvodný výskumný model. Rozlišuje nahrávky s ohňostrojom od kontrolných. Neurčuje emóciu ani polohu bodov z fotografie. |

Pohyb používa päť rovnakých rozdelení podľa prepojených identít psov a videí. Výška sa vzťahuje na krk a dĺžku osi trupu. Náklon kamery môže výsledok skresliť. Párový bootstrap 5 000 výberov zo skupín dáva pri pohybe rozdiel presnosti od 0 do 7,97 percentuálneho bodu (95 % opisný interval). Zlepšenie mimo sady nie je preukázané. Zvuk a tvár vynechávajú pri každom tréningu jedného psa. Pri zvuku prevažuje dychčanie. Test pozná hranice prejavov vopred.

## Prenos na bežné záznamy

- [Zvukové testy bety](https://github.com/investradarsk/psipedia-sk/actions/runs/52070126707) poskytli päť zdrojov pri dvoch hlasitostiach. Kandidát menil len triedu prvého úseku detegovaného pôvodným modelom. Z desiatich výsledkov bolo správnych šesť oproti desiatim pôvodným. Štek aj kňučanie preklasifikoval pri oboch hlasitostiach na dychčanie. Obe negatíva bez detekcie prešli priamo. Nejde o nový detektor. Výmena zamietnutá.
- Lokálne Chromium bez GPU, najviac sedem sekúnd zo štyroch kontrolných WebM, dve snímky za sekundu plus stredy zvukových udalostí. Pri hre dvoch psov prešli dve zo štyroch stôp, obe dostali štítok chôdza/beh. Správnosť tohto štítku nemá nezávislé potvrdenie. Batumi a Imbir nemali potrebné body, pri kňučaní za plotom chýbala detekcia psa. Ani dva doplnkové mobilné klipy neumožnili klasifikáciu polohy celého tela. Podmienkou boli aspoň tri vzorky s krkom, koreňom chvosta a labkou. Ide o obmedzenie pokrytia vstupu.
- Súkromný klip bol iba lokálnou kontrolou. Médiá, výstupy jednotlivých používateľov a binárne váhy nepatria do Git repozitára. Pôvodný manifest regresných vstupov ostáva mimo tréningu.

## Reprodukcia

Zdrojové SQLite databázy podľa [katalógu](overnight-reference-catalog.md). Python, NumPy, SciPy a scikit-learn 1.8.0. Výstupný priečinok váh musí byť nový. Voliteľný export NPZ ukladá iba numerické polia a štítky. Pri opätovnom načítaní bez pickle sa overí zhoda štítkov s natrénovaným modelom. Táto kontrola meria iba správnosť exportu.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python scripts/train-dog-specialists.py play-pant-audio-benchmark.sqlite prs-motion-reference.sqlite appels-v5-reference.sqlite results.json --export private-weights
python scripts/check-dog-transfer.py sound play-pant-audio-benchmark.sqlite quiet-audio
python scripts/check-dog-transfer.py motion prs-motion-reference.sqlite local-frames.json --size 640 360
node --test tests/dog-voice-lab.test.mjs
```

Zvukový adresár obsahuje WAV a súbory WAV.json z uvedeného behu. Vstup pohybu je lokálny objekt s poľom frames priamo z inspectBodyMedia, vrátane trackId a súradníc anatomy.points. Zadať rozmery zobrazeného videa po otočení. Verejný export v2 zámerne neobsahuje všetky súradnice. Ďalšia validácia vyžaduje neprestrihané nahrávky s označenými začiatkami, koncami, negatívami a viditeľnosťou bodov na nových psoch.
