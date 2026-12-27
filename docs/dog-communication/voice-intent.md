# Čo by pes asi povedal?

Po skončení analýzy prehrávač ukazuje odhad pri aktuálnom zvuku. Mimo neho vyberá prvý úsek s konkrétnou hypotézou, inak prvý rozlíšiteľný nezmiešaný prejav alebo prvý dostupný výsledok. Tlačidlo presunie prehrávač na zvolený zvuk. Titulky v obraze, zoznam, SRT a export videa čítajú rovnaké interpretácie. Pri videu bez potvrdeného hlasu sa môže zobraziť samostatná otázka na základe opakovanej úklony. Do zvukovej stopy sa nevkladá vymyslený prejav.

## Na čom stojí odhad

- Vety sú redakčné hypotézy. Žiadny tréningový štítok nepotvrdzuje, že pes vyslovil požiadavku. Pravidlá nemajú kalibrovanú presnosť zámeru. Používa sa doterajšia analýza zvuku, individuálne stopy, poloha tela a namerané body hlavy. Zmena výrezu pri nose sama nepreukazuje otvorenie papule.
- Pri konkrétnych prosbách treba rozlíšený zvuk, súvislú stopu jedného psa, aspoň dve pozorovania oka a nosa a súvisiaci predmet, pohyb alebo údaj človeka. Pri lopte blízko nosa a opakovanej úklone so štekaním môže vzniknúť „Hoď mi loptičku!“. Pri opakovanom sede a lopte namiesto úklony je otázka všeobecnejšia.
- Miska sama neidentifikuje obsah. Granule, odmena, venčenie alebo obvyklý signál pred cikaním vyžadujú konkrétny údaj v opise. Opis pred udalosťou sa pri týchto prosbách používa iba počas prvých desiatich sekúnd úseku. Jednoduché slovné pravidlá nemajú úplné porozumenie slovenčine. Pri nejasnom alebo protirečivom opise radšej ponechať pole prázdne.
- Kňučanie s viacerými označenými prejavmi napätia môže viesť k žiadosti o prestávku. Ochorenie ani jeho neprítomnosť sa neodvodzujú. Nejednoznačný zdroj a prekrývajúce sa kategórie zvukov majú prednosť pred konkrétnou prosbou.
- Vývojové hranice pre konkrétnu prosbu sú skóre zvuku aspoň 0,35, predmetu aspoň 0,55 a vzdialenosť nosa od rámika predmetu najviac 0,2 v jednotkách šírky a výšky psa. Sú to prevádzkové filtre na výber hypotézy, nie percentá istoty. Nemenia pôvodnú detekciu zvuku ani tela.

## Overenie

66 testov vrátane kontrol pre strih, zmenu identity, ticho, negáciu, súbeh ďalšieho zvuku, rýchle drsné štekanie, rozporné predmety a signály napätia. Prípad s loptou a úklonou používa simulované body a rámiky. Na reálnom MOV labradora sa overilo zobrazenie bez opisu, zmena vety po doplnení rôznych skúšobných opisov, skok na 3,4125 s a zhoda so súborom SRT. Tento test overuje ovládanie a pravidlá, nie skutočný zámer psa. Doplnkový vzdialený záber aportovania bez zvuku z [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Playingfetchwithadog_-_beach_-_kanagawa_japan_-_2024_June_21.ogv) nedal na CPU žiadnu detekciu psa. Zostáva overiť na nezávislých klipoch s blízkou loptou, miskou a podobnými situáciami bez požiadavky psa. Sledovať aj chyby, keď sa pes hrá sám, stráži hračku alebo je pri miske len náhodou.
