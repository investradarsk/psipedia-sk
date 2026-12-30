export type ShopAdminPanel = {
  id: string;
  label: string;
  description: string;
};

export type ShopAdminPanelGroup = {
  title: string;
  panels: ShopAdminPanel[];
};

/**
 * Obsah správy e-shopu v /admin/eshop. Poradie a názvy musia zodpovedať
 * panelom na stránke; kotvy vedú na príslušné <details>/sekcie.
 */
export const SHOP_ADMIN_PANEL_GROUPS: ShopAdminPanelGroup[] = [
  {
    title: "Prehľad",
    panels: [
      {
        id: "eshop-zdielanie",
        label: "Zdieľať náhľad",
        description: "Neverejný odkaz na náhľad kolekcie bez možnosti objednávky.",
      },
      {
        id: "eshop-pripravenost",
        label: "Pripravenosť spustenia",
        description: "Kontrolný zoznam a blokátory pred spustením predaja.",
      },
      {
        id: "eshop-prve-produkty",
        label: "Návrh prvých produktov",
        description: "Prvé produkty Printify a Printful s navrhovanými cenami.",
      },
    ],
  },
  {
    title: "Katalóg a dodávatelia",
    panels: [
      {
        id: "eshop-kvalita",
        label: "Kontrola kvality produktov",
        description: "Chýbajúce fotky, ceny, popisy, kategórie, varianty a duplicitné názvy.",
      },
      {
        id: "eshop-katalog",
        label: "Správa katalógu",
        description: "Kategórie a úpravy produktov od dodávateľov.",
      },
      {
        id: "eshop-predajna-doprava",
        label: "Predajná doprava",
        description: "Ceny dopravy pre zákazníka v EUR (SK/CZ).",
      },
      {
        id: "eshop-doprava-naklady",
        label: "Doprava a náklady dodávateľov",
        description: "Náklady na dopravu na Slovensko podľa Printify.",
      },
      {
        id: "eshop-dodavatelia",
        label: "Diagnostika dodávateľov",
        description: "Stav Printify a Printful, počty produktov a ďalší krok pri probléme.",
      },
      {
        id: "eshop-marze",
        label: "Marže a cenotvorba",
        description: "Interné marže variantov, len na čítanie.",
      },
      {
        id: "eshop-tlac-sku",
        label: "Tlačové podklady a SKU",
        description: "Evidencia tlačových súborov a párovanie variantov.",
      },
      {
        id: "eshop-printify",
        label: "Údaje dodávateľa Printify",
        description: "Interné náklady, varianty a dostupnosť Printify.",
      },
    ],
  },
  {
    title: "Predaj a zákazníci",
    panels: [
      {
        id: "eshop-poukazy",
        label: "Darčekové poukazy a akcie",
        description: "Návrh evidencie poukazov a pravidlá akcií.",
      },
      {
        id: "eshop-recenzie",
        label: "Recenzie produktov",
        description: "Návrh moderovania hodnotení z overeného nákupu.",
      },
      {
        id: "eshop-zivotny-cyklus",
        label: "Životný cyklus objednávky",
        description: "Návrh stavov platby, objednávky a výroby u dodávateľov.",
      },
      {
        id: "eshop-reklamacie",
        label: "Sledovanie zásielok a reklamácie",
        description: "Návrh stavov zásielok a evidencie reklamácií.",
      },
      {
        id: "eshop-emaily",
        label: "Šablóny e-mailov",
        description: "Náhľad potvrdení objednávky, nič sa neodosiela.",
      },
    ],
  },
  {
    title: "Spustenie",
    panels: [
      {
        id: "eshop-pravna-priprava",
        label: "Právna príprava a checklist",
        description: "Údaje predajcu, návrhy dokumentov a kontrolný zoznam.",
      },
      {
        id: "eshop-oznamenie",
        label: "Oznámenie o spustení",
        description: "Návrh zoznamu záujemcov a sociálne texty.",
      },
      {
        id: "eshop-analytika",
        label: "Analytika obchodu",
        description: "Návrh merania bez osobných údajov, zatiaľ vypnuté.",
      },
    ],
  },
];

export const SHOP_ADMIN_PANELS: ShopAdminPanel[] = SHOP_ADMIN_PANEL_GROUPS.flatMap(
  (group) => group.panels,
);
