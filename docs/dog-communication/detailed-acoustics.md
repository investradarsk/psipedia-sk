# Detailný rozbor zvuku Psí hlas

Tento rozbor je deterministická analýza lokálne dekódovanej mono PCM stopy (16 kHz), nie nový naučený model. Ponecháva pôvodné okná rozpoznávania a označenie zvuku; odlišuje ich od časového merania signalizovaných amplitúdových impulzov. Nič sa neposiela z prehliadača. Kontext zadaný človekom sa nečíta.

## Merania

- AC RMS v neprekrývajúcich sa 10 ms oknách; dBFS, nie fyzické dB SPL. Referenciou je medián častí mimo detekcií, inak 20. percentil klipu. Nie je to kalibrovaná hladina okolitého hluku.
- Kandidátne impulzy iba v detekovanom úseku: odhad prahu z referencie a 90. percentilu, min. trvanie 40 ms, spojenie medzier do 30 ms. Úseky na hranici okna sú výslovne potenciálne neúplné. Nejde o potvrdený počet samostatných štekov.
- Relatívne trvanie impulzov, pauzy, medián rozostupov začiatkov, odvodené tempo. Slabá, zmiešaná alebo neznáma detekcia preruší reťaz; neporovnávajú sa rôzne typy zvukov ani dlhé medzery.
- Odhad periodicity (YIN) a frekvenčné spektrum na 50 ms oknách; 10./50./90. percentil, trend tónu pri súvislých periodických vzorkách v jednom impulze. Periodicita nie je automaticky základná frekvencia psa, najmä v miešanom zázname. 
- Odhad drsnosti (spektrálna plochosť + prechody cez nulu), tonalita, pomer peak/RMS, spektrálne ťažisko a dominantný komponent. Nie HNR, jitter, shimmer ani formanty; ich spoľahlivé odhady by vyžadovali kvalitnejšie a izolované hlasové vzorky a nezávislú validáciu.
- Zmiešaný zdroj, slabšie skóre rozpoznávania, nízka dynamika, nízka digitálna úroveň, blízkosť digitálneho maxima a neúplný impulz sú označené. Žiadne percento pravdivosti prekladu. 

## Odborné zdroje a hranice

Yin S., McCowan B. (2004), *Barking in domestic dogs: context specificity and individual identification*, Animal Behaviour 68, 343–355, [DOI 10.1016/j.anbehav.2003.07.016](https://doi.org/10.1016/j.anbehav.2003.07.016). Autorky merali časové, amplitúdové a frekvenčné vlastnosti 4 672 štekov z 10 psov v troch navodených situáciách. Výsledky motivujú meranie a porovnávanie signálov, nie univerzálne prahy zámeru.

Molnár C. et al., *Can humans discriminate between dogs on the base of the acoustic parameters of barks?* [PubMed 16678361](https://pubmed.ncbi.nlm.nih.gov/16678361/). V kontrolovaných pokusoch sa vlastnosti štekov a kontext podieľali na rozlišovaní. 
Molnár C. et al., *Dogs discriminate between barks: the effect of context and identity of the caller* [PubMed 19596426](https://pubmed.ncbi.nlm.nih.gov/19596426/). Rozlišovanie kontextov a konkrétnych hlasov zdôrazňuje potrebu oddelenia psov pri testovaní modelov.

Tieto práce nepodporujú doslovný preklad do ľudskej vety ani odvodenie emócie z jedného tónu. Ďalšie kroky: licencované anotované prirodzené záznamy, expertom označené jednotlivé impulzy a ich hranice, validácia na nezávislých psoch, testovanie rušenia a kalibrácia presnosti. Syntetické kontrolné testy overujú výpočet a zdržanlivosť, nie biologickú presnosť.
