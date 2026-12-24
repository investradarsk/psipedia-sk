// Návrh prvých produktov e-shopu Psipedia — pripravený na vytvorenie
// u dodávateľov (Printify/Printful) až po uložení tokenov s write scope.
// Nič sa odtiaľto nevytvára ani nezverejňuje; ceny sú návrhy a cieľová
// marža sa overí proti skutočným výrobným cenám v paneli marží.

export type ShopFirstProduct = {
  id: string;
  supplier: "Printify" | "Printful";
  name: string;
  category: "Oblečenie" | "Domov" | "Doplnky";
  motif: string;
  description: string;
  variants: string;
  personalization: string;
  suggestedPriceCents: number;
  targetMarginPercent: number;
};

export const SHOP_FIRST_PRODUCTS: ShopFirstProduct[] = [
  {
    id: "printify-tricko-ja-pes-a-pivo",
    supplier: "Printify",
    name: "Tričko „Ja, pes a pivo“",
    category: "Oblečenie",
    motif: "Existujúci originálny motív „Ja, pes a pivo“ (nízkorozlíšený náhľad v admine).",
    description:
      "Tričko pre psíčkarov, ktorí vedia, že najlepšia spoločnosť má štyri labky. Originálny motív Psipedia, možnosť doplniť meno psa.",
    variants: "S–XXL, farby podľa ponuky dodávateľa po overení mockupov.",
    personalization: "Nepovinné meno psa pod motívom.",
    suggestedPriceCents: 2490,
    targetMarginPercent: 30,
  },
  {
    id: "printify-tricko-moj-osobny-trener",
    supplier: "Printify",
    name: "Tričko „Môj osobný tréner“",
    category: "Oblečenie",
    motif: "Existujúci originálny motív „Môj osobný tréner“ (nízkorozlíšený náhľad v admine).",
    description:
      "Pre každého, koho ráno z postele vytiahne štvornohý tréner. Originálny motív Psipedia, možnosť doplniť meno psa.",
    variants: "S–XXL, farby podľa ponuky dodávateľa po overení mockupov.",
    personalization: "Nepovinné meno psa pod motívom.",
    suggestedPriceCents: 2490,
    targetMarginPercent: 30,
  },
  {
    id: "printify-tricko-jazvecik",
    supplier: "Printify",
    name: "Tričko „Jazvečík“",
    category: "Oblečenie",
    motif: "Existujúci originálny motív „Jazvečík“ (nízkorozlíšený náhľad v admine).",
    description:
      "Tričko pre milovníkov jazvečíkov a ich veľkej osobnosti v malom tele. Originálny motív Psipedia.",
    variants: "S–XXL, farby podľa ponuky dodávateľa po overení mockupov.",
    personalization: "Nepovinné meno psa pod motívom.",
    suggestedPriceCents: 2490,
    targetMarginPercent: 30,
  },
  {
    id: "printful-hrncek-moj-partak",
    supplier: "Printful",
    name: "Hrnček „Môj parťák“",
    category: "Domov",
    motif: "Nový motív „Môj parťák“ — pripraviť čistý tlačový podklad pred vytvorením.",
    description:
      "Hrnček na rannú kávu po venčení. Pre ľudí, ktorých najlepší parťák chodí po štyroch.",
    variants: "Veľkosti a farby podľa ponuky Printful po overení mockupov.",
    personalization: "Nepovinné meno psa na hrnčeku.",
    suggestedPriceCents: 1490,
    targetMarginPercent: 30,
  },
  {
    id: "printful-taska-vsetko-pre-psa",
    supplier: "Printful",
    name: "Plátená taška „Všetko pre psa“",
    category: "Doplnky",
    motif: "Nový motív „Všetko pre psa“ — pripraviť čistý tlačový podklad pred vytvorením.",
    description:
      "Plátená taška na nákupy, tréning aj výlety so psom. Zmestí sa vodítko, maškrty aj hračka.",
    variants: "Farby podľa ponuky Printful po overení mockupov.",
    personalization: "Bez personalizácie v prvej vlne.",
    suggestedPriceCents: 1690,
    targetMarginPercent: 30,
  },
];

// Najvyšší súčet výrobných nákladov a dopravy, pri ktorom navrhovaná cena
// ešte drží cieľovú maržu. Slúži na rýchle porovnanie so skutočnými cenami
// dodávateľa po vytvorení testovacieho návrhu produktu.
export function maxCostForTargetMargin(product: ShopFirstProduct): number {
  const keep = 1 - product.targetMarginPercent / 100;
  return Math.floor(product.suggestedPriceCents * keep);
}

export function formatEur(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}
