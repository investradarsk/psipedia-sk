/**
 * Friendly public-shop error and empty states. Customer copy never exposes
 * supplier feed statuses, HTTP codes or other technical details; the shop
 * only says what happened in plain Slovak and what to do next.
 */
export type PublicShopNoticeKind =
  | "catalog-unavailable"
  | "catalog-empty"
  | "product-not-found"
  | "cart-empty"
  | "shop-error"
  | "page-not-found"
  | "page-not-found-closed";

export interface PublicShopNotice {
  kind: PublicShopNoticeKind;
  title: string;
  text: string;
  actionLabel: string;
  actionHref: string;
}

export const PUBLIC_SHOP_NOTICES: Record<PublicShopNoticeKind, PublicShopNotice> = {
  "catalog-unavailable": {
    kind: "catalog-unavailable",
    title: "Katalóg sa práve nedá zobraziť",
    text: "Produkty sa nám momentálne nepodarilo načítať. Skúste to prosím o chvíľu znova, alebo si zatiaľ pozrite články na Psipedii.",
    actionLabel: "Pozrieť články",
    actionHref: "/clanky",
  },
  "catalog-empty": {
    kind: "catalog-empty",
    title: "Produkty práve pripravujeme",
    text: "Katalóg je zatiaľ prázdny. Skúste to prosím neskôr, alebo si zatiaľ pozrite články na Psipedii.",
    actionLabel: "Pozrieť články",
    actionHref: "/clanky",
  },
  "product-not-found": {
    kind: "product-not-found",
    title: "Tento produkt sme nenašli",
    text: "Možno sa už nepredáva alebo má inú adresu. Pozrite si ostatné produkty v obchode.",
    actionLabel: "Späť do obchodu",
    actionHref: "/obchod",
  },
  "shop-error": {
    kind: "shop-error",
    title: "Obchod sa práve nedá zobraziť",
    text: "Niečo sa nepodarilo načítať. Skúste to prosím znova; váš košík uložený v tomto prehliadači zostáva zachovaný.",
    actionLabel: "Späť do obchodu",
    actionHref: "/obchod",
  },
  "page-not-found": {
    kind: "page-not-found",
    title: "Túto stránku obchodu sme nenašli",
    text: "Možno má inú adresu alebo už neexistuje. Pozrite si produkty v obchode alebo články na Psipedii.",
    actionLabel: "Späť do obchodu",
    actionHref: "/obchod",
  },
  "page-not-found-closed": {
    kind: "page-not-found-closed",
    title: "Stránka sa nenašla",
    text: "Možno má inú adresu alebo už neexistuje. Pozrite si články na Psipedii.",
    actionLabel: "Pozrieť články",
    actionHref: "/clanky",
  },
  "cart-empty": {
    kind: "cart-empty",
    title: "Košík je prázdny",
    text: "Zatiaľ ste si nič nevybrali. Pozrite si produkty v obchode a vyberte si niečo pre seba aj svojho psa.",
    actionLabel: "Prezrieť produkty",
    actionHref: "/obchod",
  },
};

/**
 * The catalogue counts as available when at least one supplier feed
 * (Printify or Printful) answered. When neither feed is connected the
 * customer sees the friendly unavailable state instead of an empty shop
 * that looks broken.
 */
export function isPublicShopCatalogAvailable(feedStatuses: readonly string[]): boolean {
  return feedStatuses.some((status) => status === "connected");
}

/**
 * Notice for an unknown /obchod address. While the gate is closed the copy
 * stays generic and never reveals that a shop exists behind the 404; only an
 * open gate may point the visitor back into the shop.
 */
export function publicShopNotFoundNotice(gateOpen: boolean): PublicShopNotice {
  return PUBLIC_SHOP_NOTICES[gateOpen ? "page-not-found" : "page-not-found-closed"];
}
