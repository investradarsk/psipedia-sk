import type { Program } from "./model.ts";

// Original editorial proposals. These are not reviewed or public programmes.
const rewards = "https://www.dogstrust.org.uk/dog-advice/training/techniques/positive-reinforcement-training-with-rewards";
const target = "https://www.dogstrust.org.uk/dog-advice/training/tips-tricks/target-training";
const sport = "https://www.akc.org/expert-advice/training/teaching-targeting-to-your-dog/";
const send = "https://www.akc.org/sports/agility/in-the-zone/training-tip-send-to-target/";
const settle = "https://www.dogstrust.org.uk/dog-advice/training/basics/settle-training";
type Lesson = [name: string, first: string, second: string, success: string];
type Draft = [slug: string, title: string, category: string, terms: string, goal: string, kit: string, question: string, tip: string, mistake: string, stop: string, months: number, difficulty: number, source: string, lessons: [Lesson, Lesson, Lesson]];
const entries: Draft[] = [
  ["dotyk", "Dotyk dlaňou", "Výcvik", "target nos ruka dotyk", "Pes sa nosom dobrovoľne dotkne nastavenej dlane.", "Odmeny", "Dotkne sa dlane bez jedla?", "Dlaň ukazuj bokom k papuli.", "Netlač dlaňou do nosa.", "Pri odvracaní alebo hryzení daj prestávku.", 2, 1, target, [
    ["Zvedavý nos", "Ukáž prázdnu dlaň nízko pri psovi.", "Odmeň drobné priblíženie nosa.", "Priblíži nos k dlani bez cúvania."],
    ["Dlaň na signál", "Keď sa už približuje ochotne, povedz dotyk tesne pred ukázaním dlane.", "Označ kontakt a odmeň druhou rukou.", "Na signál sa dotkne dlane bez vábenia."],
    ["Dlaň na boku", "Postav sa mierne bokom od psa a ukáž dlaň.", "Po kontakte uvoľni a dopraj pauzu.", "Vyhľadá dlaň aj pri zmenenej polohe človeka."]]],
  ["marker", "Slovo odmeny", "Výcvik", "marker klik kliker oznacenie ano", "Pes pozná krátky signál, po ktorom nasleduje odmena.", "Drobné odmeny", "Očakáva odmenu po značke?", "Používaj jedno krátke slovo.", "Neoznačuj správanie bez následnej odmeny.", "Pri nepríjemnej reakcii na zvuk zvoľ tiché slovo.", 2, 1, rewards, [
    ["Značka a odmena", "V pokoji vyslov zvolené slovo.", "Hneď podaj odmenu bez ďalšieho povelu.", "Po značke pokojne očakáva odmenu."],
    ["Zachytenie postoja", "Počkaj na spontánny pohľad smerom k tebe.", "Presne vtedy vyslov značku a odmeň.", "Majiteľ označí pohľad v správnom okamihu."],
    ["Rovnaká značka inde", "Presuň sa do druhej pokojnej miestnosti.", "Zachyť jednoduché dobrovoľné správanie rovnakou značkou.", "Pes sa zorientuje na odmenu aj v druhej miestnosti."]]],
  ["uvolnenie", "Uvoľňovací signál", "Výcvik", "volno koniec povelu uvolni", "Pes rozumie, kedy sa jednoduchá úloha končí.", "Deka a odmeny", "Odíde po signále voľno?", "Záver predvídateľne oddeľ od ďalšieho povelu.", "Netrvaj na dlhej nehybnosti.", "Ak pes chce odísť, nechaj ho odísť.", 2, 1, rewards, [
    ["Koniec na deke", "Odmeň dobrovoľný vstup na deku.", "Povedz voľno a odmeň krok mimo nej.", "Po slove voľno prejde mimo deku."],
    ["Krátka pauza", "Počkaj na pokojné zastavenie na deke.", "Po jednej sekunde daj uvoľňovací signál.", "Rozlíši chvíľku čakania od ukončenia úlohy."],
    ["Ukončenie pri nohe", "Zastav po krátkej spoločnej chôdzi.", "Daj rovnaký signál a umožni čuchanie.", "Po signále prejde z chôdze na voľné čuchanie."]]],
  ["otocka", "Bezpečná otočka na vôdzke", "Výcvik", "otoc smer obrat uturn", "Pes sa plynulo otočí s človekom bez trhnutia vôdzky.", "Postroj a vôdzka", "Otočí sa spolu s tebou?", "Začni v širokom priestore.", "Neotáčaj psa ťahom za krk.", "Pri reakcii na podnet zväčši odstup bez cvičenia.", 3, 1, rewards, [
    ["Oblúk v izbe", "Naznač mierny oblúk svojím krokom.", "Odmeň psa, keď sa pripojí na strane obratu.", "Nasleduje široký oblúk bez napätia."],
    ["Signál pred obratom", "Na pokojnom mieste povedz otočka a spomaľ.", "Otoč sa do voľného priestoru a odmeň spoločný pohyb.", "Na signál sa otočí na voľnej vôdzke."],
    ["Odstup pri prechádzke", "Na tichej trase vyber prázdnu odbočku.", "Použi obrat ešte pred príchodom rušivého podnetu.", "Zmení smer pred podnetom s uvoľneným telom."]]],
  ["pistalka", "Privolanie píšťalkou", "Pracovné psy", "pistalka signal navrat retriever", "Pes spája jemný signál píšťalky s príchodom k človeku.", "Píšťalka, postroj, dlhá šnúra", "Príde po dohodnutom zapískaní?", "Vyber jedno stále znenie signálu.", "Nepískaj tesne pri ušiach psa.", "Pri úľaku zvuk odstráň a netlač na opakovanie.", 4, 2, rewards, [
    ["Tichý signál", "Použi veľmi jemný zvuk z odstupu v známom prostredí.", "Po pokojnej reakcii podaj odmenu pri sebe.", "Po tichom zapískaní sa bez úľaku zorientuje."],
    ["Krátky návrat", "Keď je pes blízko, zapískaj raz dohodnutý signál.", "Za návrat odmeň a uvoľni k čuchaniu.", "Na zapískanie prejde malú vzdialenosť k človeku."],
    ["Istená lúka", "Na oplotenom mieste s voľnou šnúrou vyčkaj na ľahkú situáciu.", "Zapískaj raz a odmeň návrat bez ťahu.", "Vráti sa po píšťalke pri miernom rušení."]]],
  ["stop-signal", "Zastav na signál", "Pracovné psy", "stop zastav stuj pistalka", "Pes preruší pomalý pohyb a krátko počká na ďalší pokyn.", "Postroj a odmeny", "Zastaví pri pokojnom kroku?", "Oddeľ zastavenie od privolania.", "Neskúšaj pri ceste alebo zveri.", "Signál nikdy nenahrádza fyzické istenie.", 6, 2, rewards, [
    ["Spoločné zastavenie", "Pri pomalej chôdzi doma zastav.", "Označ okamih, keď pes prirodzene zastane, a odmeň.", "Zastane pri tvojom zastavení bez ťahu."],
    ["Slovo pred krokom", "Pridaj krátke slovo pred známym zastavením.", "Odmeň na mieste a hneď uvoľni.", "Na slovo preruší spoločný pomalý pohyb."],
    ["Malý odstup", "V ohradenom priestore nacvič signál pri polmetrovom odstupe.", "Príď s odmenou k stojacemu psovi a uvoľni ho.", "Na signál zastane v malom odstupe bez priblíženia."]]],
  ["vyslanie", "Vyslanie na cieľ", "Pracovné psy", "vpred vyslanie smer target", "Pes prejde na viditeľný cieľ pred sebou.", "Plochá podložka a odmeny", "Vyrazí k podložke?", "Cieľ musí byť zreteľný a stabilný.", "Nezvyšuj odstup a rušenie naraz.", "Pri váhaní sa vráť k bližšej polohe.", 5, 2, send, [
    ["Plochý cieľ", "Polož podložku tesne pred psa.", "Odmeň jeho dobrovoľné priblíženie na podložke.", "Sám pristúpi k viditeľnej podložke."],
    ["Jeden krok vpred", "Postav sa o krok ďalej od cieľa.", "Naznač smer a odmeň pri podložke.", "Na gesto prejde jeden krok priamo k cieľu."],
    ["Zmena polohy vodiča", "Zostaň mierne nabok od známej osi.", "Vyšli psa už známym gestom a odmeň na cieli.", "Ide k cieľu namiesto nasledovania človeka."]]],
  ["smery", "Rozlíšenie ľavá a pravá", "Pracovné psy", "smer lava prava handling", "Pes rozlíši dve pokojné smerové voľby.", "Dve rovnaké ploché podložky", "Vyberie označenú stranu?", "Začni iba s jednou ponukou.", "Nekrič pri nesprávnom výbere.", "Cvič bez skokov a ostrého brzdenia.", 6, 2, send, [
    ["Cieľ naľavo", "Polož jednu podložku naľavo od osi psa.", "Ukáž smer, odmeň príchod a zopakuj po pauze.", "Vyhľadá cieľ na ľavej strane."],
    ["Cieľ napravo", "Priprav iba pravú podložku a odlišné gesto.", "Odmeň priamy prechod k nej.", "Vyhľadá cieľ na pravej strane bez obchádzania."],
    ["Dve možnosti", "Polož obe podložky v malom odstupe.", "Signalizuj jednu stranu a odmeň správny dobrovoľný výber.", "Rozlíši stranu pri dvoch viditeľných cieľoch."]]],
  ["drzanie", "Pokojné držanie aportu", "Pracovné psy", "dummy aport drzanie papula", "Pes dobrovoľne krátko podrží vhodný mäkký predmet.", "Mäkký aport primeranej veľkosti", "Podrží predmet bez nútenia?", "Začni predmetom, ktorý pes rád berie.", "Nepridržiavaj čeľusť zatvorenú.", "Pri strážení predmetu prestaň a vyhľadaj odborníka.", 5, 2, rewards, [
    ["Dobrovoľný úchop", "Ponúkni nehybný aport v prirodzenej výške.", "Odmeň dotyk papuľou a nechaj psa rozhodnúť sa.", "Dobrovoľne uchopí mäkký aport."],
    ["Sekunda držania", "Pri známom úchope počkaj krátky pokojný okamih.", "Ponúkni výmenu za odmenu bez vytrhnutia.", "Drží aport jednu sekundu bez hryzenia."],
    ["Krátke predĺženie", "Po úspešnej sekunde pridaj len malú chvíľu.", "Vymeň predmet skôr, než sa pes začne hrať.", "Podrží predmet dlhšie s uvoľnenou čeľusťou."]]],
  ["odovzdanie", "Odovzdanie aportu do ruky", "Pracovné psy", "dummy odovzdat aport do ruky", "Pes prinesený predmet pokojne odovzdá do nastavenej ruky.", "Mäkká hračka a odmena", "Odovzdá predmet bez naťahovania?", "Ruku nastav nízko a bokom.", "Nevyťahuj predmet z papule.", "Pri stuhnutí alebo vrčaní výcvik ukonči.", 5, 2, rewards, [
    ["Výmena pri ruke", "Keď pes drží svoju hračku, nastav dlaň pod ňu.", "Ponúkni bezpečnú výmenu a odmeň uvoľnenie.", "Pustí hračku smerom do otvorenej ruky."],
    ["Priblíženie s hračkou", "Z malého odstupu ustúp o krok a pozvi psa.", "Po dobrovoľnom príchode ponúkni výmenu pri ruke.", "Príde s predmetom až k pripravenej dlani."],
    ["Položený aport", "Polož známu hračku na dohľad.", "Po prinesení počkaj na pokojné odovzdanie a odmeň.", "Zodvihne predmet zo zeme a odovzdá ho bez zápasu."]]],
  ["pamatovy-aport", "Pamäťový aport", "Pracovné psy", "memory dummy pamatovy aport", "Pes sa vráti k miestu, kde videl položený predmet.", "Mäkký aport, oplotený priestor", "Zapamätá si viditeľné miesto?", "Predmet ukladaj, nehádž vysoko.", "Netrénuj skryté predmety skôr ako viditeľné.", "Pri únave alebo opakovanom neúspechu skonči.", 6, 2, rewards, [
    ["Viditeľné položenie", "Polož hračku pred očami psa na blízke miesto.", "Po jednej sekunde povoľ pokojné vyzdvihnutie.", "Vyzdvihne predmet z pozorovaného miesta."],
    ["Krok od miesta", "Spoločne sa vzdiaľ o jeden krok od položenej hračky.", "Otoč sa k nej a daj známy signál na aport.", "Po krátkom odchode smeruje k pôvodnému miestu."],
    ["Krátka pauza pred návratom", "Urob pri známej úlohe krátku pauzu bez rušenia.", "Vyšli psa len vtedy, keď je pokojný, a odmeň návrat.", "Po pauze nájde pozorovaný predmet bez ďalšej nápovedy."]]],
  ["hladanie-hracky", "Hľadanie obľúbenej hračky", "Čuchanie", "hladaj hracka nos predmet", "Pes samostatne prehľadá malú bezpečnú plochu nosom.", "Obľúbená hračka", "Nájde hračku mimo priameho výhľadu?", "Počkaj, kým pes dokončí vlastné hľadanie.", "Neukazuj mu okamžite presnú polohu.", "Nepoužívaj malé prehltnuteľné predmety.", 3, 1, rewards, [
    ["Na dohľad", "Polož hračku na okraj otvoreného priestoru.", "Pozvi psa ku hľadaniu a odmeň nález hrou.", "Nájde hračku na okraji bez vedenia."],
    ["Za dekou", "Čiastočne zakry hračku ľahkou dekou pod dohľadom.", "Nechaj psa bezpečne objaviť miesto.", "Nosom nájde čiastočne ukrytú hračku."],
    ["Dve možné miesta", "Ulož hračku na jedno z dvoch ľahko dostupných miest.", "Zostaň neutrálny a odmeň presný nález.", "Samostatne prehľadá obe dostupné miesta podľa potreby."]]],
  ["pachovy-chodnik", "Krátky pachový chodník", "Čuchanie", "stopa pachovy chodnik hladanie potravy", "Pes skúma krátku stopu vlastným tempom.", "Časť bežnej kŕmnej dávky, bezpečný povrch", "Sleduje krátku líniu pachu?", "Použi čisté miesto bez odpadkov.", "Neťahaj ho po určenej trase.", "Pri riziku požitia cudzieho predmetu skonči.", 3, 1, rewards, [
    ["Tri body na zemi", "Polož tri malé kúsky bežnej potravy v krátkej línii.", "Nechaj psa očuchať prvý bod a pokračovať sám.", "Vyhľadá tri body bez ukazovania rukou."],
    ["Mierny oblúk", "Priprav rovnako krátku líniu v miernom oblúku.", "Pohybuj sa za psom a nenapínaj vôdzku.", "Nájde pokračovanie pachovej línie v oblúku."],
    ["Riedke body", "Zväčši jednu medzeru medzi známymi bodmi.", "Pri samostatnom nájdení konca odmeň a ukonči.", "Prekoná jednu väčšiu medzeru čuchaním."]]],
  ["rozlisenie-predmetov", "Rozlíšenie dvoch hračiek", "Čuchanie", "nazov hracky vyber rozlisenie", "Pes si vytvorí spojenie medzi názvom a známou hračkou.", "Dve odlišné bezpečné hračky", "Vyberie pomenovanú hračku?", "Použi krátke odlíšiteľné názvy.", "Nevynucuj výber pri zmätku.", "Pri strážení hračiek netrénuj bez odborníka.", 4, 2, rewards, [
    ["Pomenovanie jednej hračky", "Pri hre vyslov jediný názov hračky.", "Odmeň jej dobrovoľné zodvihnutie.", "Zoberie známu hračku po jej pomenovaní."],
    ["Nový odlišný názov", "V ďalšej krátkej sérii použi iba druhú hračku.", "Spoj ju s odlišným názvom a odmeň záujem.", "Reaguje na názov druhej hračky, keď je sama."],
    ["Výber bez ukazovania", "Polož dve hračky v podobnej vzdialenosti.", "Povedz jeden názov a odmeň správny výber.", "Vyberie pomenovanú hračku bez smerového gesta."]]],
  ["rally-zaklad", "Rally obedience – základná trasa", "Športy", "rally obedience stanovištia poslusnost", "Pes prejde jednoduchú trasu s pokojnými známymi úlohami.", "Tri značky a odmeny", "Zvládne tri stanovištia bez tlaku?", "Medzi stanovišťami povoľ oddych.", "Nežiadaj súťažnú presnosť od začiatočníka.", "Pri bolesti alebo únave trasu ukonči.", 6, 2, rewards, [
    ["Prvá značka", "Pri značke zastav a ponúkni jeden známy povel.", "Odmeň úspech bez ďalšej série.", "Splní známu úlohu pri jednej značke."],
    ["Dve stanovištia", "Rozlož dve značky v dostatočnom odstupe.", "Medzi jednoduchými úlohami prechádzaj voľne.", "Prejde dve stanovištia s pokojnou chôdzou."],
    ["Tri úlohy", "Pridaj tretie stanovište s odlišnou známou úlohou.", "Po každej odmeň a na konci uvoľni.", "Zvládne krátku trojbodovú trasu bez nátlaku."]]],
  ["platforma", "Nástup na nízku podložku", "Športy", "target platforma podlozka labky", "Pes dobrovoľne postaví predné laby na pevnú plochú podložku.", "Pevná protišmyková podložka", "Položí na ňu predné laby?", "Použi podložku takmer na úrovni podlahy.", "Nedvíhaj psa na podložku.", "Pri neistej rovnováhe alebo bolesti prestaň.", 6, 2, sport, [
    ["Prieskum podložky", "Polož podložku na protišmykový povrch.", "Odmeň dobrovoľné očuchanie.", "Pristúpi k podložke bez váhania."],
    ["Prvá predná laba", "Odmeň spontánny kontakt laby s nízkou plochou.", "Dovoľ psovi hneď odísť.", "Dobrovoľne položí jednu prednú labu na plochu."],
    ["Dve laby", "Po pokojnom nástupe počkaj na druhú labu.", "Odmeň stabilný postoj a vyslov voľno.", "Stojí oboma prednými labami na nízkej podložke."]]],
  ["obchadzanie", "Obídenie kužeľa", "Športy", "kuzeľ obeh obchadzanie oblouk", "Pes pokojne obíde širokú značku bez skoku.", "Široký kužeľ a odmeny", "Obíde značku v širokom oblúku?", "Použi dostatok priestoru.", "Nerob tesné otočky vo vysokej rýchlosti.", "Pri neochote zatáčať alebo krívaní skonči.", 6, 2, send, [
    ["Chôdza okolo", "Spoločne prejdite široký oblúk okolo značky.", "Odmeň psa za pokojný pohyb.", "Prejde široký oblúk okolo kužeľa s človekom."],
    ["Gesto okolo", "Pri známom oblúku naznač smer rukou.", "Zmenši vlastný pohyb a odmeň dokončenie.", "Na gesto dokončí časť oblúka samostatne."],
    ["Samostatný oblúk", "Postav sa blízko kužeľa mimo dráhy.", "Daj známe gesto a odmeň po širokom obídení.", "Obíde kužeľ bez nutnosti spoločnej chôdze."]]],
  ["cuvanie", "Jeden krok dozadu", "Športy", "cuvanie dozadu koordinacia", "Pes dobrovoľne spraví pomalý krok dozadu.", "Rovný protišmykový povrch", "Cúvne bez tlaku na telo?", "Odmeň malý prenos hmotnosti.", "Nezatláčaj psa svojím telom.", "Pri obmedzení mobility tento cvik vynechaj.", 6, 2, rewards, [
    ["Prenesenie hmotnosti", "Postav sa pokojne bokom k psovi s priestorom za ním.", "Označ krátky dobrovoľný presun hmotnosti dozadu.", "Sám presunie hmotnosť dozadu bez úniku."],
    ["Jediný krok", "Počkaj na prirodzený malý krok dozadu.", "Hneď ho odmeň a dopraj voľný pohyb.", "Urobí jeden pokojný krok dozadu."],
    ["Signál na krok", "Pred predvídateľným krokom povedz cúvni.", "Za jeden krok odmeň bez požiadavky na ďalší.", "Na krátke slovo urobí samostatný krok dozadu."]]],
  ["brada", "Brada do dlane", "Starostlivosť", "brada chin rest manipulacia", "Pes dobrovoľne položí bradu na dlaň a môže ju kedykoľvek zdvihnúť.", "Odmeny a pokojná poloha", "Položí bradu a zostane uvoľnený?", "Zdvihnutie brady znamená pauzu.", "Nedrž hlavu nasilu.", "Pri uhýbaní, bolesti alebo vrčaní okamžite prestaň.", 3, 1, target, [
    ["Dlaň pod bradou", "Ponúkni dlaň nízko bez dotyku.", "Odmeň dobrovoľné priblíženie brady.", "Sám priblíži bradu k podloženej dlani."],
    ["Krátky pokojný kontakt", "Počkaj na krátke položenie brady.", "Odmeň a odstráň dlaň, aby mohol odísť.", "Brada spočinie na dlani bez držania."],
    ["Voľba pokračovať", "Ponúkni dlaň po krátkej pauze znova.", "Pokračuj iba pri dobrovoľnom položení.", "Po pauze sám obnoví kontakt brady s dlaňou."]]],
  ["nahubok", "Dobrovoľné zoznámenie s náhubkom", "Starostlivosť", "nahubok kosik nasadenie", "Pes dobrovoľne priblíži nos k vhodnému košíkovému náhubku.", "Správne veľký košíkový náhubok a odmeny", "Priblíži ňufák bez nútenia?", "Košík musí umožniť dychčanie a pitie.", "Nenasadzuj a nezapínaj ho nasilu.", "Pri strachu, agresii alebo probléme s dýchaním vyhľadaj odborníka.", 4, 1, rewards, [
    ["Pohľad na košík", "Polož náhubok do pokojného priestoru.", "Odmeň dobrovoľné všimnutie a nechaj odstup.", "Pokojne sa priblíži k ležiacemu náhubku."],
    ["Priblíženie nosa", "Pridrž otvor košíka bez približovania k tvári.", "Odmeň dobrovoľný kontakt nosa a košík vzdiaľ.", "Dotkne sa okraja košíka nosom bez váhania."],
    ["Voľný vstup do košíka", "Ponúkni otvor náhubku a odmeň krátky dobrovoľný vstup nosa.", "Košík nezapínaj a nechaj psa ihneď vycúvať.", "Sám vloží nos do košíka a pokojne ho vytiahne."]]],
  ["postroj", "Pokojné obliekanie postroja", "Starostlivosť", "postroj obliekanie popruhy", "Pes dobrovoľne spolupracuje pri známom pohodlnom postroji.", "Dobre sediaci postroj", "Priblíži sa k postroju sám?", "Použi typ, ktorý sa psovi pohodlne oblieka.", "Nehoň psa s postrojom.", "Pri bolesti, tlaku alebo úteku prestaň.", 2, 1, rewards, [
    ["Postroj na zemi", "Polož postroj mimo dráhy psa.", "Odmeň dobrovoľné skúmanie a dovoľ odísť.", "Príde k postroju bez lákania z úkrytu."],
    ["Pripravenie otvoru", "Podrž postroj v polohe na obliekanie.", "Odmeň dobrovoľné priblíženie hlavy, netlač ho dovnútra.", "Priblíži hlavu k otvoru postroja sám."],
    ["Jeden krátky dotyk popruhu", "Dotkni sa postrojom boku iba pri pokojnej spolupráci.", "Odmeň a odstráň ho skôr, než začne váhať.", "Toleruje krátky dotyk popruhu a ostáva uvoľnený."]]],
  ["labky", "Dobrovoľné podanie labky na kontrolu", "Starostlivosť", "labka kontrola pazury labky", "Pes ponúkne labku na krátku vizuálnu kontrolu bez fixovania.", "Odmeny a mäkká podložka", "Ponúkne labku bez ťahania?", "Vyber prirodzenú polohu tela.", "Nevyťahuj končatinu do neprirodzenej polohy.", "Pri bolesti, poranení alebo opuchu kontaktuj veterinára.", 3, 1, rewards, [
    ["Ruka pri labke", "V pokoji polož otvorenú ruku vedľa labky.", "Odmeň dobrovoľný pohyb k ruke bez uchopenia.", "Sám sa labkou priblíži k ruke."],
    ["Krátke položenie", "Ponúkni dlaň pri podlahe a počkaj na kontakt.", "Odmeň a hneď nechaj labku voľne položiť.", "Položí labku na dlaň bez zdvíhania človekom."],
    ["Pohľad na labku", "Pri dobrovoľnej polohe sa na labku krátko pozri.", "Odmeň a umožni prerušenie kontroly.", "Zostane uvoľnený pri krátkom pohľade na ponúknutú labku."]]],
  ["kefa", "Zoznámenie s kefou", "Starostlivosť", "kefa cesanie srst grooming", "Pes môže pokojne pristúpiť k šetrnému česaniu.", "Mäkká kefa vhodná na typ srsti", "Toleruje jeden jemný ťah?", "Začni miestom, kde má rád dotyk.", "Nerozčesávaj násilím bolestivé uzly.", "Pri bolestivej koži alebo stuhnutí procedúru ukonči.", 3, 1, rewards, [
    ["Kefa na dohľad", "Polož mäkkú kefu na zem mimo psa.", "Odmeň dobrovoľné prezretie a nechaj odstup.", "Pokojne skúma kefu bez vyhýbania."],
    ["Dotyk rukoväťou", "Pri pokojnom postoji priblíž kefu bez česania.", "Po krátkom dobrovoľne tolerovanom dotyku ju odlož.", "Toleruje krátky kontakt bez odvrátenia."],
    ["Jeden jemný ťah", "Na známom mieste urob jediný jemný pohyb po srsti.", "Odmeň a počkaj, či sa pes rozhodne zostať.", "Po jednom ťahu kefy dobrovoľne ostáva nablízku."]]],
  ["vaha", "Dobrovoľný nástup na váhu", "Starostlivosť", "vaha vazenie veterinar navsteva", "Pes dobrovoľne vstúpi na pevnú nízku vážiacu plochu.", "Stabilná protišmyková váha", "Vstúpi na váhu bez dvíhania?", "Najprv použi podobnú podložku, ak váha nie je vhodná.", "Nenúť psa stáť na šmykľavej ploche.", "Neváž psa s bolestivým pohybom bez rady veterinára.", 4, 1, sport, [
    ["Okraj váhy", "Nechaj psa preskúmať nízku vypnutú váhu.", "Odmeň pokojný pohľad a priblíženie.", "Príde k okraju váhy bez vyhýbania."],
    ["Predné laby na váhe", "Odmeň spontánny nástup predných láb.", "Nechaj okamžite zostúpiť bez blokovania.", "Postaví predné laby na váhu dobrovoľne."],
    ["Krátke státie celým telom", "Keď sám vstúpi všetkými labami, odmeň na ploche.", "Po krátkom státí daj voľno.", "Zostane celým telom na pevnej váhe počas krátkeho odčítania."]]],
  ["zvoncek", "Pokojný zvonček pri dverách", "Každodenný život", "zvoncek klopanie navsteva dvere", "Pes sa pri veľmi miernom známom zvuku otočí k človeku alebo deke.", "Deka, tichý dohodnutý zvuk", "Dokáže sa pri zvuku pokojne zorientovať?", "Začni bez príchodu návštevy.", "Neopakuj zvonenie pri rozrušení.", "Ak pes zvuk nezvláda, prestaň a rieš ho s odborníkom.", 4, 1, settle, [
    ["Deka bez zvuku", "Odmeň pokojné priblíženie k známej deke.", "Uvoľni psa a dopraj oddych.", "Vyhľadá deku pri dverách bez zvonenia."],
    ["Jeden veľmi tichý zvuk", "V bezpečnej vzdialenosti použi iba slabé klopnutie.", "Odmeň uvoľnenú orientáciu a ďalej nezvoň.", "Zostane uvoľnený pri jednom slabom klopnutí."],
    ["Deka po známom zvuku", "Pri pokojnej reakcii na známy zvuk ponúkni deku.", "Odmeň dobrovoľný presun a ukonči.", "Po slabom zvuku prejde na deku bez nútenia."]]],
  ["kaviaren", "Pokojný oddych na verejnosti", "Každodenný život", "kaviaren terasa oddych verejnost", "Pes dokáže krátko oddychovať na známej deke v pokojnom prostredí.", "Vlastná deka, voda, vôdzka", "Uvoľní sa na deke v novom priestore?", "Vyber tiché miesto s možnosťou odísť.", "Nežiadaj dlhé ležanie bez prestávok.", "Pri nepokoji, horúčave alebo strese odíď.", 5, 1, settle, [
    ["Deka pri stoličke doma", "Polož známu deku vedľa stoličky.", "Odmeň dobrovoľný odpočinok a umožni zmenu polohy.", "Oddychuje pri stoličke doma bez povelu zostaň."],
    ["Deka na tichom mieste", "Presuň deku na nové pokojné vonkajšie miesto.", "Odmeň krátky uvoľnený odpočinok a odíď.", "Na známej deke sa uvoľní aj vonku."],
    ["Pokojný okraj terasy", "Vyber okraj takmer prázdneho miesta a voľnú únikovú cestu.", "Daj vodu, odmeň pokoj a odíď pred únavou.", "Krátko oddychuje pri stole s voľnou zmenou polohy."]]],
  ["obchadzanie-psov", "Pokojné míňanie psov na odstup", "Každodenný život", "obist minat psy pokojny odstup", "Pes prejde popri vzdialenom pokojnom psovi na voľnej vôdzke.", "Postroj, vôdzka a odmeny", "Zostáva uvoľnený vo veľkom odstupe?", "Odstup zväčši ešte pred rozrušením.", "Nevynucuj pozdrav nosom k nosu.", "Pri štekaní, výpadoch alebo strachu prestaň a vyhľadaj odborníka.", 6, 2, rewards, [
    ["Voľná trasa bez psov", "Precvič pokojné odbočenie na voľnej vôdzke.", "Odmeň spoločný pohyb bez napätia.", "Zmení trasu na prázdnom mieste bez ťahu."],
    ["Vzdialený pokojný pes", "Zostaň v takom odstupe od pokojného psa, aby tvoj pes voľne čuchal.", "Odmeň dobrovoľné odvrátenie a pokojne sa vzdiaľ.", "Odvráti sa od vzdialeného psa bez napnutia."],
    ["Súbežný oblúk", "Na širokej trase prejdite krátko súbežne vo veľkom odstupe.", "Odmeň pokoj a ukonči pred priblížením.", "Prejde krátky súbežný úsek bez vyhľadávania kontaktu."]]],
  ["samostatna-hra", "Hľadanie potravy v krabici", "Čuchanie", "enrichment obohatenie krabica hracka", "Pes preskúma jednoduchú bezpečnú čuchaciu hru pod dohľadom.", "Otvorená pevná krabica, časť kŕmnej dávky", "Vyhľadá potravu v otvorenej krabici?", "Zvoľ krabicu bez zošívačiek a pásky.", "Nezatváraj potravu do nedostupného obalu.", "Ak pes prehĺta kartón alebo stráži potravu, hru ukonči.", 3, 1, rewards, [
    ["Otvorená krabica", "Polož otvorenú nízku krabicu na zem.", "Do prístupného rohu daj pár kúskov krmiva a sleduj.", "Samostatne vyberie potravu z otvoreného rohu."],
    ["Dva rohy", "Rozlož krmivo v dvoch otvorených rohoch.", "Nechaj psa rozhodnúť o poradí hľadania.", "Preskúma druhý roh bez usmerňovania."],
    ["Voľba krabice", "Polož dve nízke otvorené krabice vedľa seba.", "V jednej ukry viditeľne dostupnú potravu a dohliadaj.", "S čuchom vyberie správnu otvorenú krabicu."]]],
  ["tunel-zaklad", "Prechod širokým otvorom", "Športy", "tunel agility priestor otvor", "Pes dobrovoľne prejde krátkym širokým otvorom bez obmedzenia výhľadu.", "Stabilný široký otvor bez pohyblivých častí", "Prejde otvorom bez vábenia?", "Oba konce musia byť voľné a viditeľné.", "Nezatváraj psa v tuneli.", "Pri neochote, neistote alebo náročnom pohybe skonči.", 6, 2, rewards, [
    ["Prieskum otvoru", "Postav široký stabilný otvor na rovný povrch.", "Odmeň dobrovoľné priblíženie bez vstupu.", "Príde k širokému otvoru s pokojným telom."],
    ["Jeden prechod", "Prejdi vedľa otvoru a nechaj psa zvoliť cestu.", "Odmeň, ak prejde otvorom sám.", "Prejde krátkym otvorom bez dotyku človeka."],
    ["Známe gesto k otvoru", "Z malého odstupu naznač známe gesto smeru.", "Odmeň pokojný prechod a dopraj voľno.", "Na gesto prejde otvorom pomaly a bez váhania."]]],
  ["pomalost", "Pokojný začiatok hry", "Správanie", "hra vzrusenie pokoj start hracka", "Pes pred jednoduchou hrou dokáže krátko uvoľniť telo.", "Obľúbená bezpečná hračka", "Vníma krátku pauzu pred hrou?", "Pauza má byť krátka, nie skúška výdrže.", "Nedráždi psa mávaním hračky mimo dosahu.", "Pri frustrácii alebo strážení hru ukonči.", 3, 1, rewards, [
    ["Hračka v pokoji", "Priprav hračku pri zemi bez prudkého pohybu.", "Pri uvoľnenom priblížení začni krátku hru.", "Priblíži sa k nehybnej hračke bez frustrácie."],
    ["Krátka pauza medzi hrami", "Ukonči hru známou výmenou a odlož hračku.", "Pri pokojnom návrate ponúkni ďalšiu hru.", "Medzi dvomi hrami dobrovoľne uvoľní telo."],
    ["Signál začiatku", "Keď sa už teší pokojne, povedz známe slovo pre hru.", "Hneď umožni bezpečný kontakt s hračkou.", "Na signál začne hru bez predbiehania ruky."]]],
  ["prenos-miesta", "Prenos známeho povelu na nové miesto", "Výcvik", "generalizacia povely nove miesto vonku", "Pes zvládne jednoduchú známu úlohu aj v inom bezpečnom prostredí.", "Odmeny, postroj mimo domu", "Zvládne jednu jednoduchú úlohu inde?", "Mení sa iba prostredie, nie obtiažnosť.", "Nepovažuj neúspech na novom mieste za neposlušnosť.", "Pri napätí prostredie opusti.", 4, 1, rewards, [
    ["Známa miestnosť", "Vyber jedinú jednoduchú úlohu, ktorú pes ovláda.", "Odmeň ju raz v známej miestnosti.", "Splní známu úlohu v pôvodnom prostredí."],
    ["Vedľajšia izba", "Prejdi do inej pokojnej izby a chvíľu počkaj.", "Ponúkni rovnaký ľahký povel a odmeň.", "Splní rovnakú úlohu vo vedľajšej izbe."],
    ["Tichá záhrada", "Vyber tichú bezpečnú vonkajšiu plochu bez rušenia.", "Zjednoduš úlohu a po jednom úspechu skonči.", "Splní zjednodušený známy povel v tichej záhrade."]]],
];

export const extraDrafts: Program[] = entries.map((entry, index) => {
  const [slug, title, category, terms, goal, kit, question, tip, mistake, stop, minMonths, difficulty, source, lessons] = entry;
  return {
    slug, title, category, terms, article: title, goal, kit, question, tip, mistake, stop,
    minMonths, difficulty, rank: index + 22, minutes: 2, frequency: 2,
    minAttempts: 3, successPercent: 80, repeatDays: 2,
    media: "/images/trening-pri-nohe.webp", sources: [source, ...(source === rewards ? [] : [rewards])],
    lessons: lessons.map(([name, first, second, success]) => ({ name, steps: [first, second], success })),
  };
});
