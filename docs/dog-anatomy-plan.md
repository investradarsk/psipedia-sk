# Výskumný model anatómie psa – zatiaľ NESCHVÁLENÝ na produkciu

Cieľ: rozpoznávať jednotlivé časti tela, postoj a postupnosť viditeľných signálov. Jediný rámik zvieraťa, viditeľnosť bodu ani pohyb nie sú dôkazom emócie. Význam ostáva podmienený situáciou, kombináciou signálov, plemenom a individuálnou anatómiou.

## Reprodukovateľné podklady

- AP-10K (Yu et al., 2021), CC BY 4.0: https://github.com/AlexTheBad/AP-10K . Použitá iba kategória pes, 800 obrázkov, 700 tréningových a 100 oficiálnych validačných snímok rezervovaných ako záverečná kontrola. Pôvodný zdroj má 17 anatomických bodov; nemá konce uší, okraje pyskov, čeľusť, stred a koniec chvosta. Obrázky sa do repozitára nevkladajú.
- Konvertovaný archív: https://huggingface.co/datasets/LibreYOLO/ap10k-pose/tree/f0e6c82c249602b81f72cb95d0bfbe0c16fcd3b5 . Fetch skript pripína revíziu.
- TinyCLIP MIT: https://github.com/microsoft/Cream/tree/main/TinyCLIP ; kvantované ONNX z https://huggingface.co/onnx-community/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M-ONNX ; použitý súbor SHA256 10921310ddef06557ec1598d1260470a0a4db53f70ffe0deb60b946dcad6d27a.
- 420 manuálnych orientačných označení postoje (stoj, sed, ľah, neurčené); neurčené záznamy sa nevyhadzujú. Nejde o odbornú behaviorálnu anotáciu.
- DogFLW, SuperAnimal a iné zdroje s nejasnou alebo nekomerčnou licenciou nie sú súčasťou nasadenia.

## Merania, 26. 12. 2026

- Tréning malého lokálneho modelu kostry: 560 tréningových skupín, 140 vývojových, 100 held-out, 24 epoch. PCK pri tolerancii 15 % strany štvorcového výrezu: 68,75 % na holdout; pri prahu viditeľnosti 0,75 precision iba 63,65 %. Nie je to spoľahlivá detekcia. Slabé najmä zadné labky a koreň chvosta.
- Klasifikátor postoja zo znakov kostry: 59,7 % vyvážená presnosť; neprešiel selektívnou bránou. TinyCLIP + logistická regresia: 64,8 % vyvážená presnosť; vývojový prah 0,65 poskytol 26/29 správnych vydaných postojov na holdout, ale pokryl iba 29/90 snímok (z toho jeden správny sed). Táto malá kontrola nepreukazuje dostatočnú generalizáciu.
- Súkromný skúšobný záber čierneho labradora neprešiel spoľahlivo. Nebol súčasťou tréningu ani uložený v repozitári. Žiadne experimentálne váhy sa nepripájajú do webu.
- Strojovo čitateľné výsledky: scripts/dog-pose/reports/. Skripty používajú Python/PyTorch, ONNX Runtime, NumPy, Pillow a scikit-learn.

## Podmienky ďalšieho vývoja

1. Overiť model a dátové licencie, doplniť nezávislé anatomické anotácie (uši, čeľusť, chvost) a pestré plemená, farby, vek, osvetlenie, pohyb, viacerých psov.
2. Oddeliť viditeľný bod, jeho lokalizáciu a neistotu; testovať na nových jednotlivcoch, sekvenciách a domácom prostredí. Reportovať po častiach tela, nie iba priemer.
3. Pose/gesture model musí zvládať zakrytie a neznáme situácie. Vstup na reč tela má byť pozorovaný znak, nie vymyslené gesto. Databáza etogramu má zdroj, možné vysvetlenie a upozornenie pre každý znak.
4. Najprv offline kontrola a explicitná brána kvality. Až po validácii pripojiť lokálnu inferenciu k beta verzii; neuvádzať percento pravdy bez kalibrácie. Žiadne použitie súkromných videí na tréning bez samostatného informovaného súhlasu.
