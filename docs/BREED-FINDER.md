# Poradca plemien — /vyber-plemena

Interaktívny výber používa iba publikované kanonické záznamy atlasu. Na rozdiel od existujúceho porovnávača dvoch plemien zúži výber podľa deviatich odpovedí. Odpovede ostávajú v React stave v jednej otvorenej stránke; neodosielajú sa, neukladajú sa a nevytvárajú nový záznam.

- Kritériá: bývanie, čas a pohyb, skúsenosti (trénovateľnosť ako jeden ukazovateľ), deti, iné psy, malé zvieratá, údržba srsti, kategória veľkosti.
- Hodnotenia atlasu 1–5 sú redakčné, nie oficiálne FCI skúšky alebo vlastnosti konkrétneho psa. Neplatné alebo chýbajúce hodnotenia sú samostatný stav „neuvedené“; nie sú ani zhoda, ani nesúlad. Vyžadujeme aspoň dve pozitívne zhody (jednu, ak je podľa odpovedí relevantné iba jedno kritérium). Známy nesúlad má dvojnásobnú váhu oproti jednej zhode, poradie však nie je percentuálna pravdepodobnosť vhodnosti.
- Výstup obsahuje konkrétne dôvody, kompromisy, chýbajúce údaje a odkazy na profil plemena. Prvé dve možnosti sa dajú porovnať existujúcim porovnávačom; pri nájdených publikovaných, nearchivovaných a kanonických prepojeniach sa zobrazuje jeden existujúci profil stanice a jeden klubu. Nejde o odporúčanie konkrétneho chovateľa.
- Použitý je jednoduchý formulár s natívnymi radio prvkami, klávesnicou a zameraním nadpisu pri prechode; na týchto deväť otázok by ďalšia veľká knižnica (napríklad SurveyJS) nepriniesla primeraný prínos. Bez nového runtime balíka alebo platenej služby.
- Nová stránka je v sitemape a prístupná z atlasu; tematická rubrika „Výber plemena“ má doplnený odkaz v základnom katalógu.
- Pred nasadením: prejsť celý scenár pri šírkach 320, 390 a 1280 px, skontrolovať funkciu späť/úpravy, linky a prístupnosť. Regresné scenáre sú v existujúcom Playwright breed suite, jednotkové a kontraktové testy v existujúcom breed-concurrency suite.
