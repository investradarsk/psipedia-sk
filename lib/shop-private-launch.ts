/** Working drafts for the private Admin only. Never publish or claim legal approval. */
export const SHOP_LAUNCH_FIELDS = [
  ["seller", "Obchodné meno predajcu"],
  ["address", "Sídlo / miesto podnikania"],
  ["ico", "IČO"],
  ["register", "Register a číslo zápisu"],
  ["tax", "DIČ, IČ DPH a režim DPH podľa účtovníka"],
  ["email", "Zákaznícky e-mail"],
  ["phone", "Zákaznícky telefón"],
  ["returns", "Adresa na reklamácie a vrátenie"],
  ["territory", "Krajiny, kam sa predáva"],
  ["payment", "Overené platobné metódy"],
  ["delivery", "Dopravcovia, sadzby a lehoty"],
  ["privacy", "Kontakt pre ochranu údajov"],
  ["retention", "Lehoty uchovávania a právne dôvody"],
  ["processors", "Príjemcovia údajov, dodávatelia a právne záruky prenosov"],
  ["cookies", "Skutočný zoznam cookies a doby platnosti"],
] as const;
export type LaunchField = (typeof SHOP_LAUNCH_FIELDS)[number][0];
export type LaunchDraft = Record<LaunchField, string>;
export function emptyLaunchDraft(): LaunchDraft {
  return Object.fromEntries(SHOP_LAUNCH_FIELDS.map(([key]) => [key, ""])) as LaunchDraft;
}
export const SHOP_LEGAL_SOURCES = [
  {
    title: "Zákon o ochrane spotrebiteľa č. 108/2024 Z. z.",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2024/108/?ucinnost=12.11.2026",
  },
  {
    title: "Elektronický obchod, zákon č. 22/2004 Z. z.",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2004/22/",
  },
  {
    title: "Občiansky zákonník, spotrebiteľská kúpa a vady",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/1964/40/",
  },
  {
    title: "GDPR, najmä články 5, 6, 13 a 15–22",
    url: "https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=sk",
  },
  {
    title: "Zákon o elektronických komunikáciách č. 452/2021 Z. z.",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2021/452/",
  },
  {
    title: "SOI – alternatívne riešenie spotrebiteľských sporov",
    url: "https://www.soi.sk/alternativne-riesenie-spotrebitelskych-sporov",
  },
  {
    title: "Všeobecná bezpečnosť výrobkov, GPSR, čl. 19",
    url: "https://eur-lex.europa.eu/eli/reg/2023/988",
  },
] as const;
export const SHOP_LAUNCH_CHECKS = [
  [
    "seller",
    "Predajca a účtovanie",
    "Potvrdiť oprávnenie predávať, identifikačné údaje, DPH, fakturáciu, daňové a cezhraničné povinnosti s účtovníkom.",
  ],
  [
    "catalogue",
    "Katalóg a bezpečnosť",
    "Overiť výrobcu, kontakty, zodpovednú osobu v EÚ tam, kde treba, identifikáciu, upozornenia a označenie každého výrobku; osobitné požiadavky napr. pri hrnčekoch a textile.",
  ],
  [
    "price",
    "Cena a akcie",
    "Overiť celkovú cenu vrátane príslušných daní a poplatkov, platné sadzby dopravy, pravidlá zliav a cenové informácie.",
  ],
  [
    "checkout",
    "Platby a pokladňa",
    "Pred potvrdením ukázať produkty, cenu a doručenie, jasne označiť povinnosť platby; otestovať Stripe, webhooky a ochranu pred duplicitou.",
  ],
  [
    "accounts",
    "Konto a údaje",
    "Skutočná bezpečná autentifikácia, autorizácia vlastných objednávok, pravidlá uchovávania a vymazávania; nákup bez registrácie.",
  ],
  [
    "production",
    "Výroba a doručenie",
    "Skutočné tlačové podklady, kontrola personalizácie, dodávateľské náklady, dostupnosť, lehoty, sledovanie, bezpečné odoslanie objednávky a výpadky.",
  ],
  [
    "returns",
    "Reklamácie a odstúpenie",
    "Rozlíšiť personalizovaný tovar od bežného; neobmedziť zákonné práva pri vadách, zabezpečiť online funkciu odstúpenia, ak sa uplatňuje, a trvanlivé potvrdenie.",
  ],
  [
    "privacy",
    "Ochrana osobných údajov a cookies",
    "Overiť prevádzkovateľa, príjemcov, spracovateľské zmluvy, prenosy mimo EHP, lehoty, súhlasy a reálne cookies.",
  ],
  [
    "legal",
    "Obchodné dokumenty",
    "Finalizovať dokumenty a zmluvné informácie na základe reálneho predajcu; právna kontrola vrátane prípadného predaja do Česka.",
  ],
  [
    "testing",
    "Kontrola pred spustením",
    "Otestovať mobil, desktop, prístupnosť, bezpečnosť, neúspešné platby, reklamáciu, e-maily, zálohovanie a obnovu. Samostatné výslovné schválenie spustenia.",
  ],
] as const;

const LAUNCH_DRAFT_DEFAULTS: Partial<Record<LaunchField, string>> = {
  processors:
    "Printify a Printful ako výrobcovia a odosielatelia tovaru (meno, doručovacia adresa, kontakt a zadanie potlače v rozsahu nevyhnutnom na výrobu a doručenie), poskytovateľ hostingu a e-mailovej služby, dopravcovia výrobcov a platobná brána zvolená pri spustení predaja; presné právne subjekty a spracovateľské zmluvy sa overia pred spustením",
  retention:
    "návrh lehôt na právnu a účtovnú kontrolu: údaje objednávky a účtovné doklady 10 rokov od konca účtovného obdobia, zákaznícke konto do jeho zrušenia, reklamácie a odstúpenia 4 roky od vybavenia, záznamy o súhlasoch do odvolania a následne v rozsahu potrebnom na preukázanie súhlasu, bezpečnostné záznamy 12 mesiacov, nedokončené košíky len v prehliadači zákazníka",
  cookies:
    "nevyhnutné technológie pre košík, zabezpečenie a uloženie voľby cookies; analytické technológie len po udelení súhlasu, bez reklamných signálov; lokálne úložisko pre košík, obľúbené a nedávno zobrazené produkty zostáva v prehliadači",
};

export function makeShopLegalDrafts(fields: LaunchDraft) {
  const value = (key: LaunchField) =>
    fields[key]?.trim() ||
    LAUNCH_DRAFT_DEFAULTS[key] ||
    `[DOPLNIŤ: ${SHOP_LAUNCH_FIELDS.find(([id]) => id === key)?.[1]}]`;
  const disclaimer =
    "PRACOVNÝ NÁVRH · NEZVEREJŇOVAŤ. Dokument nie je schválený právnikom ani predajcom; treba doplniť skutočné údaje, overiť aktuálne právo a nastavenia obchodu.";
  const seller = `Predajca: ${value("seller")}\nSídlo / miesto podnikania: ${value("address")}\nIČO: ${value("ico")}\nRegister: ${value("register")}\nDaňové údaje: ${value("tax")}\nKontakt: ${value("email")}, ${value("phone")}`;
  const docs = [
    {
      id: "obchodne-podmienky",
      title: "Obchodné podmienky",
      body: `1. Predajca a rozsah
${seller}
Tieto podmienky sú určené pre predaj personalizovaných darčekov a prípadného ďalšieho tovaru cez e-shop Psipedia. Krajiny doručenia: ${value("territory")}.

2. Produkty a personalizácia
Zákazník vyberá tovar, variant a text potlače. Pred objednaním skontroluje údaje, výslednú cenu a špecifikáciu výrobku. Predajca poskytne pravdivé informácie o dostupnosti, materiáloch, bezpečnosti a prípadných odchýlkach. Pri vlastných podkladoch treba overiť právo na ich použitie.

3. Uzavretie zmluvy a cena
Návrh postupu: odoslanie objednávky tlačidlom výslovne označeným ako objednávka s povinnosťou platby je návrhom zákazníka. Zmluva vzniká potvrdením objednávky predajcom e-mailom po úspešnej autorizácii platby; automatické potvrdenie prijatia objednávky samo osebe ešte neznamená prijatie návrhu, ak to potvrdenie výslovne uvedie. Ak predajca objednávku neprijme, platba sa bezodkladne vráti rovnakým spôsobom.
Pred odoslaním platenej objednávky sa zobrazí konečná suma s príslušnými daňami, poplatkami a dopravou, zhrnutie položiek a označenie povinnosti zaplatiť. Objednávku možno zadať aj bez registrácie. Potvrdenie zmluvy a podmienok sa poskytne na trvanlivom médiu.

4. Platba a dodanie
Platobné metódy: ${value("payment")}.
Dopravcovia, sadzby a lehoty: ${value("delivery")}.
Návrh postupu: pri nedostupnosti variantu predajca zákazníka bezodkladne informuje a ponúkne náhradu len s jeho súhlasom, inak vráti platbu do 14 dní. Pri neúspešnej platbe objednávka nevznikne a tovar sa nevyrába. Ak sa dodanie omešká, predajca informuje o novom termíne a zákonných možnostiach zákazníka. Pri neprevzatí zásielky môže predajca požadovať len preukázané dodatočné náklady v rozsahu dovolenom zákonom; práva spotrebiteľa pri vadách a odstúpení tým nie sú dotknuté.

5. Odstúpenie, vady a spory
Pri bežnom tovare sa posúdi zákonné právo spotrebiteľa odstúpiť od zmluvy uzavretej na diaľku (spravidla 14 dní od prevzatia). Pri tovare skutočne vyrobenom podľa individuálneho zadania môže platiť zákonná výnimka; samotná výroba až po objednávke nie je všeobecným dôvodom na vylúčenie práv. Práva spotrebiteľa pri vadách sa tým nerušia.
Postup je uvedený v návrhu Reklamácie a odstúpenie. Po neúspešnej žiadosti o nápravu je možné využiť príslušný subjekt ARS podľa aktuálneho zákona.

6. Účinnosť a zmeny
Návrh: každá verzia podmienok má číslo verzie a dátum účinnosti, archivuje sa a zákazníkovi sa pošle s potvrdením objednávky na trvanlivom médiu. Zmeny platia len pre objednávky odoslané po ich účinnosti, nikdy spätne na už uzavreté zmluvy. Súhlas s podmienkami sa v pokladni zaznamená spolu s verziou podmienok.`,
    },
    {
      id: "reklamacie-odstupenie",
      title: "Reklamácie a odstúpenie",
      body: `1. Kontakt
${seller}
Adresa na reklamácie a vrátenie: ${value("returns")}.

2. Vady výrobku
Ak je výrobok vadný, poškodený, nesprávne vyrobený alebo nezodpovedá potvrdenému zadaniu, zákazník môže uplatniť príslušné zákonné práva u predajcu. Personalizácia ich nevylučuje. Predajca potvrdí prijatie vytknutia vady a rieši nápravu podľa Občianskeho zákonníka. Fotografia a číslo objednávky pomáhajú identifikovať problém; nesmú nahrádzať zákonné podmienky na uplatnenie práv.
Návrh postupu: reklamáciu možno uplatniť e-mailom alebo poštou na kontaktoch predajcu; stačí číslo objednávky, popis vady a fotografie, ak pomáhajú vadu posúdiť. Predajca prijatie reklamácie bezodkladne potvrdí, určí spôsob vybavenia a reklamáciu vybaví najneskôr do 30 dní od jej uplatnenia, ak zákon neurčuje inak. Podľa povahy vady a zákona zákazník môže žiadať opravu, výmenu, primeranú zľavu alebo odstúpenie od zmluvy. Zodpovednosť za vady trvá spravidla 24 mesiacov od prevzatia, ak zákon pri konkrétnom tovare neurčuje inak. Náklady oprávnenej reklamácie znáša predajca.

3. Odstúpenie bez uvedenia dôvodu
Pre jednotlivé produkty treba vopred jasne určiť, či právo na odstúpenie platí alebo či ide o zákonnú výnimku pri individuálnom vyhotovení. Pri bežnom tovare sa použije príslušná zákonná lehota, spravidla 14 dní od prevzatia; bude dostupný vzor oznámenia a online funkcia na odstúpenie tam, kde sa uplatňuje. Potvrdenie o prijatí oznámenia musí byť dostupné na trvanlivom médiu.
Návrh postupu: oznámenie o odstúpení stačí odoslať e-mailom alebo online formulárom pred uplynutím lehoty; predajca jeho prijatie bezodkladne potvrdí na trvanlivom médiu. Tovar zákazník odošle späť najneskôr do 14 dní od odstúpenia na adresu na vrátenie uvedenú vyššie, náklady na vrátenie znáša zákazník, ak predajca neuvedie inak. Predajca vráti všetky prijaté platby vrátane najlacnejšieho ponúkaného doručenia najneskôr do 14 dní od odstúpenia, rovnakým platobným prostriedkom, a môže vrátenie pozdržať do prevzatia tovaru alebo preukázania jeho odoslania. Zákazník zodpovedá len za zníženie hodnoty spôsobené zaobchádzaním nad rámec potrebný na oboznámenie sa s tovarom.

4. Pracovný vzor oznámenia (pre právnu kontrolu)
Adresát: ${value("seller")}, ${value("returns")}, ${value("email")}
Oznamujem odstúpenie od zmluvy o kúpe [tovar / číslo objednávky], objednaného / prevzatého dňa [dátum]. Meno, adresa, dátum a podpis iba pri listinnom oznámení.

5. Alternatívne riešenie sporov
Ak predajca žiadosť o nápravu zamietne alebo sa spor nevyrieši, spotrebiteľ sa môže obrátiť na príslušný subjekt ARS za podmienok aktuálnych predpisov. Informácie SOI: https://www.soi.sk/alternativne-riesenie-spotrebitelskych-sporov`,
    },
    {
      id: "ochrana-udajov",
      title: "Ochrana osobných údajov",
      body: `Prevádzkovateľ: ${value("seller")}, ${value("address")}.
Kontakt pre ochranu údajov: ${value("privacy")}.

Účely a právne základy: spracovanie objednávky a dodanie ako plnenie zmluvy, účtovníctvo a ďalšie zákonné povinnosti, primerané zabezpečenie a riešenie sporov podľa konkrétneho právneho základu. Marketing samostatne podľa skutočného nastavenia a príslušných podmienok. Súhlas s marketingom nie je podmienkou nákupu.

Kategórie údajov: údaje na identifikáciu a doručenie, kontakty, objednávka, text alebo grafika personalizácie, platobné a technické údaje iba v rozsahu skutočného systému.
Príjemcovia a spracovatelia: ${value("processors")}. Printify a Printful dostanú len údaje potrebné na výrobu a doručenie konkrétnej objednávky, nie údaje na vlastný marketing. Ak sa údaje prenášajú mimo EHP, predajca pred spustením overí primeranosť krajiny alebo vhodné záruky podľa GDPR (napríklad štandardné zmluvné doložky) a uvedie ich v finálnom znení.
Uchovávanie: ${value("retention")}. Po uplynutí lehôt sa údaje vymažú alebo anonymizujú, ak ich ďalšie uchovanie nevyžaduje zákon alebo prebiehajúci spor.

Dotknuté osoby majú práva podľa GDPR, vrátane prístupu, opravy, vymazania, obmedzenia, prenosnosti a námietky v príslušných prípadoch; súhlas možno kedykoľvek odvolať bez vplyvu na zákonnosť spracúvania pred odvolaním. Práva sa uplatňujú na kontakte pre ochranu údajov uvedenom vyššie; predajca odpovie bez zbytočného odkladu, spravidla do jedného mesiaca. Poskytnutie údajov potrebných na objednávku je zmluvnou požiadavkou — bez nich objednávku nemožno vybaviť. E-shop nepoužíva profilovanie ani automatizované rozhodovanie s právnymi účinkami. Sťažnosť možno podať Úradu na ochranu osobných údajov Slovenskej republiky, Hraničná 12, 820 07 Bratislava.

Pred spustením zosúladiť text so skutočným tokom údajov cez Stripe, Printify, Printful, hosting, doručovanie a e-maily. Nevkladať tvrdenia o spracovateľoch, ktoré nie sú zmluvne overené.`,
    },
    {
      id: "cookies",
      title: "Informácie o cookies",
      body: `Prevádzkovateľ a kontakt: ${value("seller")}, ${value("privacy")}.
Nevyhnutné technológie slúžia napríklad na fungovanie košíka, zabezpečenie prihlasovania alebo zachovanie už zvolenej preferencie, iba ak sú skutočne nevyhnutné. Ostatné technológie sa spúšťajú podľa overeného právneho základu a pri vyžadovanom súhlase až po jeho udelení.
Skutočné cookies, účely, poskytovatelia a doby platnosti: ${value("cookies")}.
Návrh mechanizmu: pri prvej návšteve si zákazník vyberie povolenie alebo odmietnutie nepovinných technológií, pričom odmietnutie je rovnako jednoduché ako povolenie. Voľbu možno kedykoľvek zmeniť v nastaveniach súkromia na webe; analytika sa pred udelením súhlasu nespúšťa a po odvolaní sa zastaví. Marketingové technológie sa bez samostatného súhlasu nepoužívajú.`,
    },
    {
      id: "doprava-platby",
      title: "Doprava a platba",
      body: `Predajca: ${value("seller")}
Krajiny doručenia: ${value("territory")}.
Spôsoby a ceny platby: ${value("payment")}.
Dopravcovia, sadzby a lehoty: ${value("delivery")}.
Zákaznícky kontakt: ${value("email")}, ${value("phone")}.

Personalizovaný výrobok môže vyžadovať prípravu grafiky a výrobu pred prepravou. Pri konkrétnom produkte a pri pokladni musí byť známa reálna dodacia lehota a konečná cena vrátane príslušných poplatkov. Neuvádzať garantované termíny, bezplatnú dopravu, dobierku či platobné karty, pokiaľ nie sú potvrdené v skutočnom systéme.
Návrh postupu: ak objednávka obsahuje produkty od Printify aj Printful, môže prísť vo viacerých zásielkach; zákazník o tom bude informovaný pred objednaním a každá zásielka dostane vlastné sledovanie, ak ho dopravca poskytuje. Pri omeškaní výroby alebo prepravy predajca zákazníka informuje o dôvode a novom odhade. Obmedzenia doručenia pre konkrétny produkt alebo krajinu sa zobrazia pri produkte a v pokladni pred odoslaním objednávky.`,
    },
  ];
  return docs.map((doc) => ({
    ...doc,
    body: `${disclaimer}\n\n${doc.title.toUpperCase()}\n\n${doc.body}`,
  }));
}
export function exportShopLegalDrafts(fields: LaunchDraft) {
  return (
    makeShopLegalDrafts(fields)
      .map((doc) => doc.body)
      .join("\n\n----------------------------------------\n\n") +
    "\n\nPODKLADY NA PRÁVNU KONTROLU\n" +
    SHOP_LEGAL_SOURCES.map((source) => source.title + " – " + source.url).join("\n")
  );
}
