/**
 * Public shop information pages, prepared before launch.
 *
 * Content follows the working legal drafts in lib/shop-private-launch.ts but
 * is written for customers. It must not invent seller identity, prices,
 * delivery promises or payment methods: anything not confirmed yet is
 * described as information that will be published when the sale starts.
 * Pages stay behind the PSIPEDIA_PUBLIC_SHOP gate and noindex until launch.
 */
export type ShopInfoSection = {
  heading: string;
  paragraphs: string[];
};

export type ShopInfoPage = {
  slug: string;
  title: string;
  description: string;
  sections: ShopInfoSection[];
};

export const SHOP_INFO_PRELAUNCH_NOTE =
  "Obchod Psipedia.sk pripravujeme a predaj zatiaľ nie je spustený. Táto stránka je predbežná informácia pred spustením; záväzné obchodné podmienky, údaje predajcu a presné ceny dopravy zverejníme pri spustení predaja.";

export const SHOP_INFO_PAGES: ShopInfoPage[] = [
  {
    slug: "doprava-a-platba",
    title: "Doprava a platba",
    description:
      "Ako bude fungovať doprava a platba v obchode Psipedia.sk: výroba na objednávku cez Printify a Printful, ceny dopravy pre Slovensko a Česko a platba až po spustení predaja.",
    sections: [
      {
        heading: "Výroba na objednávku",
        paragraphs: [
          "Produkty v obchode Psipedia.sk sa vyrábajú až po objednávke u našich výrobných partnerov Printify a Printful. Nemáme vlastný sklad, preto treba pri každom produkte počítať s časom na výrobu a následnú prepravu.",
          "Presnú dodaciu lehotu pre konkrétny produkt a krajinu zverejníme pri spustení predaja pri produkte a v pokladni. Garantované termíny zatiaľ nesľubujeme.",
        ],
      },
      {
        heading: "Doprava",
        paragraphs: [
          "Pripravujeme doručenie na Slovensko a do Česka. Spôsoby dopravy a ich ceny nastavíme v pokladni tak, aby ste pred odoslaním objednávky videli konečnú sumu vrátane dopravy.",
          "Ak objednávka obsahuje produkty od oboch výrobných partnerov, môžu prísť vo viacerých zásielkach. Ako sa to prejaví na cene dopravy, upresníme pri spustení predaja.",
        ],
      },
      {
        heading: "Platba",
        paragraphs: [
          "Platba zatiaľ nie je aktívna — obchod si môžete prezrieť a pripraviť košík, objednať sa ešte nedá.",
          "Platobné metódy zverejníme pri spustení predaja. Pred potvrdením platenej objednávky vždy uvidíte zhrnutie položiek a konečnú sumu s príslušnými daňami, poplatkami a dopravou.",
        ],
      },
    ],
  },
  {
    slug: "vratenie-tovaru",
    title: "Vrátenie tovaru a reklamácie",
    description:
      "Vrátenie tovaru, odstúpenie od zmluvy a reklamácie v obchode Psipedia.sk vrátane rozdielu medzi personalizovaným a bežným tovarom.",
    sections: [
      {
        heading: "Vadný alebo nesprávne vyrobený tovar",
        paragraphs: [
          "Ak vám príde vadný, poškodený alebo nesprávne vyrobený výrobok, prípadne výrobok nezodpovedá potvrdenému zadaniu, môžete uplatniť zákonné práva z vád. Personalizácia tieto práva nevylučuje. Zodpovednosť za vady trvá spravidla 24 mesiacov od prevzatia tovaru.",
          "Reklamáciu uplatníte e-mailom alebo poštou na kontaktoch predajcu, ktoré zverejníme pri spustení predaja. Stačí číslo objednávky, popis vady a fotografie, ak pomáhajú vadu posúdiť. Prijatie reklamácie vám bezodkladne potvrdíme a vybavíme ju najneskôr do 30 dní od uplatnenia, ak zákon neurčuje inak.",
          "Podľa povahy vady a zákona môžete žiadať opravu, výmenu, primeranú zľavu alebo odstúpenie od zmluvy. Náklady oprávnenej reklamácie znášame my.",
        ],
      },
      {
        heading: "Odstúpenie od zmluvy bez uvedenia dôvodu",
        paragraphs: [
          "Pri bežnom tovare má spotrebiteľ pri nákupe na diaľku spravidla právo odstúpiť od zmluvy do 14 dní od prevzatia tovaru, bez uvedenia dôvodu. Oznámenie stačí odoslať e-mailom alebo online formulárom pred uplynutím lehoty a jeho prijatie vám bezodkladne potvrdíme.",
          "Tovar potom odošlite späť najneskôr do 14 dní od odstúpenia na adresu na vrátenie zverejnenú pri spustení predaja; náklady na vrátenie znáša zákazník, ak pri produkte neuvedieme inak. Všetky prijaté platby vrátane najlacnejšieho ponúkaného doručenia vrátime najneskôr do 14 dní od odstúpenia rovnakým platobným prostriedkom; vrátenie môžeme pozdržať do prevzatia tovaru alebo preukázania jeho odoslania.",
          "Pri tovare skutočne vyrobenom podľa individuálneho zadania zákazníka (napríklad s vlastným menom na potlači) môže platiť zákonná výnimka z tohto práva. Pri každom produkte preto pred objednaním jasne uvedieme, či právo na odstúpenie platí. Samotná výroba až po objednávke nie je všeobecným dôvodom na vylúčenie práv zákazníka.",
        ],
      },
      {
        heading: "Riešenie sporov",
        paragraphs: [
          "Ak by sa spor nepodarilo vyriešiť priamo s nami, spotrebiteľ sa môže obrátiť na príslušný subjekt alternatívneho riešenia sporov. Informácie poskytuje Slovenská obchodná inšpekcia na soi.sk.",
        ],
      },
    ],
  },
  {
    slug: "caste-otazky",
    title: "Časté otázky",
    description:
      "Časté otázky k obchodu Psipedia.sk: výroba na objednávku, personalizácia menom, veľkosti, doprava a spustenie predaja.",
    sections: [
      {
        heading: "Kedy sa bude dať objednať?",
        paragraphs: [
          "Obchod pripravujeme a predaj zatiaľ nie je spustený. Katalóg a košík si môžete pozrieť už teraz, objednávky a platby zapneme až po dokončení obchodu a zverejnení obchodných podmienok.",
        ],
      },
      {
        heading: "Ako funguje výroba na objednávku?",
        paragraphs: [
          "Produkty nevyrábame do skladu. Po objednávke ich vyrobí a odošle náš výrobný partner Printify alebo Printful. Preto môže dodanie trvať dlhšie než pri tovare zo skladu; presné lehoty uvedieme pri produktoch pri spustení predaja.",
        ],
      },
      {
        heading: "Môžem si dať na produkt meno psa?",
        paragraphs: [
          "Pri vybraných produktoch pripravujeme personalizáciu menom. Pred objednaním si text vždy dôkladne skontrolujte — pri tovare vyrobenom podľa individuálneho zadania môže byť obmedzené právo na odstúpenie od zmluvy bez uvedenia dôvodu. Práva pri vadách tým nie sú dotknuté.",
        ],
      },
      {
        heading: "Ako vyberiem správnu veľkosť?",
        paragraphs: [
          "Pri oblečení zverejňujeme veľkostnú tabuľku od výrobného partnera priamo pri produkte. Ak si nie ste istí, radšej si rozmery porovnajte s oblečením, ktoré vám sedí.",
        ],
      },
      {
        heading: "Kam doručujete a koľko stojí doprava?",
        paragraphs: [
          "Pripravujeme doručenie na Slovensko a do Česka. Ceny dopravy uvidíte v pokladni pred odoslaním objednávky; viac nájdete na stránke Doprava a platba.",
        ],
      },
    ],
  },
  {
    slug: "darcekove-poukazy",
    title: "Darčekové poukazy a akcie",
    description:
      "Ako budú fungovať darčekové poukazy a akcie v obchode Psipedia.sk. Poukazy zatiaľ nepredávame; predaj spustíme až s obchodom.",
    sections: [
      {
        heading: "Darčekové poukazy pripravujeme",
        paragraphs: [
          "Darčekové poukazy zatiaľ nepredávame a žiadne kódy nevydávame. Po spustení predaja si budete môcť kúpiť poukaz v zvolenej hodnote a darovať ho niekomu, kto si vyberie produkt sám.",
          "Poukaz sa bude uplatňovať v pokladni do výšky jeho zostávajúcej hodnoty; nevyčerpaný zvyšok zostane na poukaze. Platnosť poukazu a podmienky vrátenia peňazí za nevyčerpanú hodnotu zverejníme v obchodných podmienkach pri spustení predaja.",
        ],
      },
      {
        heading: "Akcie a zľavové kupóny",
        paragraphs: [
          "Akcie budú mať vždy jasne uvedené podmienky a termín platnosti pri produkte aj v pokladni. Zľava sa počíta z ceny produktov, nie z dopravy.",
          "Akcie sa spravidla nebudú dať navzájom kombinovať; darčekový poukaz sa s akciou kombinovať bude dať, lebo je to platobný prostriedok, nie zľava.",
        ],
      },
    ],
  },
  {
    slug: "obchodne-podmienky",
    title: "Obchodné podmienky",
    description:
      "Predbežné obchodné podmienky obchodu Psipedia.sk pred spustením predaja: objednávka, cena, výroba na objednávku, odstúpenie a reklamácie.",
    sections: [
      {
        heading: "Predajca a záväzné znenie",
        paragraphs: [
          "Údaje predajcu a záväzné znenie obchodných podmienok zverejníme pri spustení predaja. Táto stránka vopred vysvetľuje, ako bude nákup fungovať; pred odoslaním platenej objednávky vždy uvidíte konečnú sumu vrátane dopravy a zhrnutie položiek.",
          "Objednať sa bude dať aj bez registrácie. Potvrdenie objednávky a podmienok dostanete e-mailom na trvanlivom médiu.",
        ],
      },
      {
        heading: "Objednávka, cena a výroba",
        paragraphs: [
          "Produkty sa vyrábajú až po objednávke u výrobných partnerov Printify a Printful. Pri personalizácii si pred odoslaním dôkladne skontrolujte text a variant; pri každom produkte uvedieme, či sa naň vzťahuje právo odstúpiť od zmluvy bez uvedenia dôvodu.",
          "Ak by variant nebol dostupný alebo platba neprebehla, tovar sa nevyrobí a prípadnú platbu vrátime. Pri omeškaní vás budeme informovať o novom termíne a vašich možnostiach.",
        ],
      },
      {
        heading: "Odstúpenie, reklamácie a spory",
        paragraphs: [
          "Postup odstúpenia od zmluvy a reklamácií vrátane lehôt nájdete na stránke Vrátenie tovaru a reklamácie. Práva pri vadách platia aj pri personalizovanom tovare.",
          "Ak by sa spor nepodarilo vyriešiť priamo s nami, môžete sa obrátiť na príslušný subjekt alternatívneho riešenia sporov; informácie poskytuje Slovenská obchodná inšpekcia na soi.sk.",
        ],
      },
    ],
  },
  {
    slug: "ochrana-osobnych-udajov",
    title: "Ochrana osobných údajov v obchode",
    description:
      "Ako bude obchod Psipedia.sk spracúvať osobné údaje: účely, príjemcovia Printify a Printful, uchovávanie a vaše práva podľa GDPR.",
    sections: [
      {
        heading: "Na čo údaje používame",
        paragraphs: [
          "Údaje z objednávky používame na vybavenie nákupu, výrobu a doručenie tovaru, účtovníctvo a riešenie reklamácií. Marketing posielame len so samostatným súhlasom a nákup na ňom nikdy nezávisí.",
          "Košík, obľúbené produkty a nedávno zobrazené produkty zostávajú uložené len vo vašom prehliadači. Analytika obchodu pracuje len s agregovanými údajmi o produktoch a dňoch, bez mena, e-mailu, adresy, IP adresy a mena psa z personalizácie.",
        ],
      },
      {
        heading: "Kto údaje dostane",
        paragraphs: [
          "Výrobní partneri Printify a Printful dostanú len údaje potrebné na výrobu a doručenie vašej objednávky — meno, doručovaciu adresu, kontakt a zadanie potlače. Nedostanú ich na vlastný marketing.",
          "Ďalšími príjemcami budú poskytovateľ hostingu a e-mailovej služby, dopravcovia výrobcov a platobná brána zvolená pri spustení predaja. Ak sa údaje prenášajú mimo Európskeho hospodárskeho priestoru, overíme vhodné záruky podľa GDPR a uvedieme ich vo finálnom znení pri spustení predaja.",
        ],
      },
      {
        heading: "Ako dlho údaje uchovávame",
        paragraphs: [
          "Údaje objednávky a účtovné doklady uchovávame po dobu vyžadovanú zákonom, zákaznícke konto do jeho zrušenia, reklamácie po dobu potrebnú na ich vybavenie a preukázanie a záznamy o súhlasoch do ich odvolania. Presné lehoty zverejníme vo finálnom znení pri spustení predaja.",
        ],
      },
      {
        heading: "Vaše práva",
        paragraphs: [
          "Máte právo na prístup k údajom, opravu, vymazanie, obmedzenie spracúvania, prenosnosť a námietku v prípadoch podľa GDPR. Súhlas môžete kedykoľvek odvolať. Kontakt pre ochranu údajov zverejníme pri spustení predaja spolu s údajmi predajcu.",
          "Sťažnosť môžete podať Úradu na ochranu osobných údajov Slovenskej republiky. E-shop nepoužíva profilovanie ani automatizované rozhodovanie s právnymi účinkami.",
        ],
      },
    ],
  },
  {
    slug: "kontakt",
    title: "Kontakt",
    description:
      "Kontakt na obchod Psipedia.sk. Zákaznícke kontakty a údaje predajcu zverejníme pri spustení predaja.",
    sections: [
      {
        heading: "Kontakt na obchod",
        paragraphs: [
          "Obchod Psipedia.sk zatiaľ pripravujeme. Zákaznícky e-mail, telefón a údaje predajcu zverejníme pri spustení predaja spolu s obchodnými podmienkami.",
          "Dovtedy nás zastihnete cez kontaktnú stránku Psipedia.sk. Otázky k pripravovanému obchodu radi zodpovieme tam.",
        ],
      },
    ],
  },
];

export function findShopInfoPage(slug: string): ShopInfoPage | undefined {
  return SHOP_INFO_PAGES.find((page) => page.slug === slug);
}

/** Footer links for every public shop page, in display order. */
export function shopInfoFooterLinks(): { href: string; label: string }[] {
  return SHOP_INFO_PAGES.map((page) => ({
    href: `/obchod/${page.slug}`,
    label: page.title,
  }));
}
