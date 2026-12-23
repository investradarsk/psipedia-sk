# Psipedia – plán súkromného e-shopu

Príprava výhradne v autorizovanom Admine. E-shop nesmie byť dostupný pre zákazníkov ani vytvárať reálne objednávky, kým majiteľ nepotvrdí predajcu, platby a podmienky predaja.

| Etapa | Výstup | Stav / limit |
|---|---|---|
| 1. Katalóg | Import skutočných produktov, vlastné kategórie, názvy, popisy, ceny EUR, veľkosti, farby a veľkostné tabuľky | Printify + správa katalógu nasadené v #1844; Printful čaká na výslovné povolenie čítania šablón. |
| 2. Produkt a personalizácia | Galéria reálnych náhľadov dodávateľa, filter, výber farby/veľkosti, mená, počet kusov, údaje o produkte | Galéria používa len skutočné dodávateľské náhľady. Neznámy variant nesmie dostať falošný zodpovedajúci obrázok. Mená nie sú súčasťou finálneho mockupu; tlačový náhľad sa musí pripraviť a overiť osobitne. |
| 3. Košík | Zmena variantu, mien a množstva, výpočet ceny, odstránenie, kontrolná objednávka | Len lokálny test. Neodosiela sa adresa, objednávka ani žiadosť o platbu. |
| 4. Dodávatelia | Bezpečný prenos skutočných variantov, výrobných cien, krajiny výroby a dopravy. Pri objednávke neskôr pripraviť presné tlačové podklady, kontrolu a jednoznačné párovanie SKU. | Najprv doplniť Printful prístup na čítanie. Neskôr samostatne schválené oprávnenia na zápis a testovacie objednávky. |
| 5. Platby, predajca a spustenie | Potvrdený predajca, obchodné a reklamačné podmienky, ochrana údajov, účtovanie, doprava, Stripe test mode a webhooky, následne verejný e-shop. | Neaktivovať bez rozhodnutia majiteľa; nesimulovať úspešnú reálnu platbu. |

Akceptácia súkromného náhľadu: kategória → produkt → reálna fotografia/variant → vlastná personalizácia → množstvo → upraviť v košíku → testovacie zhrnutie. Overiť desktop aj mobil, nedostupné varianty a zachovanie vlastných údajov pri obnovení dodávateľa. Pri neznámych údajoch zobraziť jasné vysvetlenie, nevymýšľať ceny alebo dostupnosť.
