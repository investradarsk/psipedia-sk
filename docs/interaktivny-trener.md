# Interaktívny tréner psa

## Východisko a rozsah

Verejné stránky [prehľad](https://dogwise.sk/sprievodca/) a [privolanie](https://dogwise.sk/sprievodca/privolanie/) ukazujú postupné kroky, tri otázky, lokálny záznam, reset a tlač. Psipedia používa vlastné lekcie, oddelenú históriu psov a rozhodovanie podľa výsledkov. Porovnanie sa týka iba týchto dvoch stránok.

## Realizačný plán

- [x] Skontrolovať main, otvorené PR, navigáciu, partner účty, admin a plánovač Workers.
- [x] Pripraviť odborné podklady, oddeliť redakčné kritériá od výskumu a zaviesť bezpečnostné posúdenie.
- [x] Pripraviť 52 redakčných návrhov so 156 cvikmi, postupné cviky, vyhľadávanie a samostatné adresy.
- [x] Dotazník, priority a plán na 7, 14 či 30 dní vrátane ľahkých dní.
- [x] Denník, časovač, kalendár, lokálne uloženie, tlač a pripomienky.
- [x] D1, dobrovoľný prenos medzi zariadeniami, konflikt verzií a vymazanie.
- [x] Admin, verzovanie, odborné posúdenie, schválenie a denný zásobník návrhov.
- [x] Domov, hlavná navigácia, aktivity, admin a interné odkazy.
- [ ] Otestovať profily, polnoc, zmeny náročnosti, prístupové práva a SQLite.
- [ ] Prejsť cestu od bannera po plán na 320, 390 a 1440 px, obnovu a lokálne použitie.
- [ ] Overiť skutočné prihlásenie v izolovanom prostredí a vizuály z presnej revízie PR.
- [ ] Redakcia zabezpečí odbornú kontrolu každej verzie vrátane médií a zdrojov.
- [x] Rozšíriť redakčný katalóg na 52 programov; 31 nových návrhov vyžaduje rovnaký proces odbornej kontroly.
- [ ] Po súhlase vlastníka nasadiť migráciu, skontrolovať väzby D1, nasadiť aplikáciu a preveriť produkciu.

## Použitie v redakcii

1. Na /admin/nastavenia/trener otvor náhľad konceptov. Je oddelený od miestnych údajov verejného trénera a neponúka prenos na účet.
2. Vyber redakčný základ alebo prázdny program. Vlož vlastné médiá z /images/, over ich licenciu a obsah, skontroluj HTTPS zdroje, cieľ, poradie, vek, rušenie, riziká, trvanie a minimálne tri úrovne. Ulož verziu.
3. Nechaj presnú verziu skontrolovať kvalifikovanou osobou. Do internej evidencie vlož meno, kvalifikáciu, dátum a odkaz na doklad posúdenia. Systém vyžaduje záznam, nedokáže posúdiť jeho pravosť. Overenie, schválenie a zverejnenie sú samostatné kroky správcu. Zmenený obsah sa vždy vracia do konceptu. Posledná publikovaná verzia ostáva dostupná až do stiahnutia alebo nahradenia. Obnovenie cez históriu vytvorí nový koncept.
4. Redakčná fronta pripravuje najviac jeden návrh denne zo štyroch typov obmeny úvodného cviku. Pri 52 programoch je to najviac 208 kombinácií. Po vyčerpaní variantov ďalšie nevytvára. Redaktor vyberá kompatibilné cvičenie, dopracuje kroky a zdroje, zvolí poradie a prejde celou kontrolou. Žiadny automat nemá právo publikovať. Fronta sa spúšťa v existujúcom hodinovom cykle len s TRAINER_EDITORIAL_ENABLED=true. V náhľade ju nezapínaj.
5. Cvičenia sa načítajú pri otvorení stránky. Podľa identifikátora cieľa sa použije schválená postupnosť. Ak sa názov cviku na zapamätanej úrovni zmenil, začína sa od základov. Zachovaj rovnaký význam existujúcich identifikátorov. Aplikácia nepoužíva platené API.

## Zdroje a hranice

Každý program uvádza konkrétny odkaz na Dogs Trust alebo AKC. Pravidlá odmeňovania vychádzajú zo [stanoviska AVSAB](https://avsab.org/wp-content/uploads/2024/12/AVSAB-Humane-Dog-Training-Position-Statement-2021.pdf). [Vieira de Castro a kol.](https://pubmed.ncbi.nlm.nih.gov/33326450/) skúmali súvislosť výcvikových metód s welfare. Tieto organizácie ani autori neschválili náš katalóg. Dĺžky, prahy, odporúčania pre líniu, prestávky a obmeny určuje redakcia. Ilustračné lokálne fotografie nedemonštrujú techniku. Individuálne ukážky doplní redakcia pred schválením. Vyhľadávač je slovníkový, nemusí zachytiť každý opis zdravotného rizika. Samotné vyhľadávanie nevylučuje potrebu odborníka.

## Dáta a nasadenie

- Vetva používa existujúcu väzbu DB. Schéma v docs/trainer/prepare.sql je samostatný návrh na kontrolu. Po povolení správcu zaradiť do schváleného postupu MIG-0, skontrolovať partner_accounts a PII_ENCRYPTION_KEY, zálohu, lokálnu skúšku a aplikáciu presne schváleného SQL. Nezapisovať testovacie dáta do produkcie. Návrat na starú verziu vypne funkcionalitu bez mazania údajov. Tabuľky pri návrate ponechať.
- Pred sprístupnením bannera musia existovať schválené programy. Prázdny katalóg odkáže na aktivity. Nezverejňovať verziu, kým tento predpoklad nie je splnený. Kód nie je nasadený a vyžaduje súhlas vlastníka.
- Lokálne profily v psipedia.trener.v1 ostávajú v prehliadači aj po odhlásení. Na zdieľanom zariadení ich zmaž samostatne. Možno uložiť 20 psov a 2500 záznamov na psa. Offline funguje otvorená karta, prvé otvorenie a nové načítanie potrebujú sieť. Tlač využíva dialóg prehliadača. Dobrovoľný súbor iCalendar neobsahuje údaje psa a neprenáša denník.
- Prenos na Partner účet je manuálny. Ochrana vyžaduje explicitný pôvod, overenú reláciu a operácie viazané na ID účtu. Serverová kópia je šifrovaná existujúcou funkciou encryptPii. Žiadosť je obmedzená na 500 000 bajtov. Pri konflikte je potrebné znovu načítať kópiu. Vymazanie z účtu a zo zariadenia sú dve rôzne operácie. Pred uvedením overiť retenčnú politiku pri deaktivácii účtu a informácie o súkromí.
- Testy spustí node --test tests/trainer.test.mjs. Trainer local acceptance pripravuje výhradne lokálnu D1, syntetické dáta a dve dočasné testovacie relácie. Nikdy nespúšťať na reálnom účte. Snímky a výsledky sú v PR. Budúce prepojenie s Psím hlasom musí zostať dobrovoľné a nesmie automaticky odosielať médiá.

