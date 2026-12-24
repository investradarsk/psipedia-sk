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
          "Ak vám príde vadný, poškodený alebo nesprávne vyrobený výrobok, prípadne výrobok nezodpovedá potvrdenému zadaniu, môžete uplatniť zákonné práva z vád. Personalizácia tieto práva nevylučuje.",
          "Fotografia problému a číslo objednávky nám pomôžu vec rýchlo identifikovať. Presný reklamačný postup, kontakty a adresu na vrátenie zverejníme pri spustení predaja v obchodných podmienkach.",
        ],
      },
      {
        heading: "Odstúpenie od zmluvy bez uvedenia dôvodu",
        paragraphs: [
          "Pri bežnom tovare má spotrebiteľ pri nákupe na diaľku spravidla právo odstúpiť od zmluvy do 14 dní od prevzatia tovaru.",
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
