/**
 * Customer trust information for the gated public shop: how made-to-order
 * production through Printify and Printful works and where to read more.
 *
 * It must not promise delivery dates, stock or seller details that are not
 * confirmed yet; exact lead times are published when the sale starts.
 */
export type ShopTrustLink = {
  href: string;
  label: string;
};

export const SHOP_TRUST_HEADING = "Výroba na objednávku";

export const SHOP_TRUST_PARAGRAPHS: string[] = [
  "Produkty v obchode Psipedia.sk nemáme na sklade. Každý kus sa vyrobí až po objednávke u nášho výrobného partnera Printify alebo Printful a odtiaľ sa odošle k vám.",
  "Preto dodanie trvá dlhšie než pri tovare zo skladu: k času prepravy sa pripočítava čas výroby. Presnú dodaciu lehotu pre konkrétny produkt a krajinu uvedieme pri spustení predaja pri produkte a v pokladni — konkrétny termín zatiaľ nesľubujeme.",
  "Ak objednávka obsahuje produkty od oboch partnerov, môžu prísť vo viacerých zásielkach. Vadný alebo nesprávne vyrobený tovar môžete reklamovať; personalizácia vaše zákonné práva z vád nevylučuje.",
];

export const SHOP_TRUST_PRELAUNCH_NOTE =
  "Predaj zatiaľ nie je spustený — košík si môžete pripraviť, objednať sa bude dať po spustení obchodu.";

/** Information links shown next to the made-to-order explanation. */
export function shopTrustLinks(): ShopTrustLink[] {
  return [
    { href: "/obchod/doprava-a-platba", label: "Doprava a platba" },
    { href: "/obchod/vratenie-tovaru", label: "Vrátenie tovaru a reklamácie" },
    { href: "/obchod/caste-otazky", label: "Časté otázky" },
  ];
}
