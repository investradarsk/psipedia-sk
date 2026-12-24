/**
 * Prepojenie vlastného obchodu Psipedia s redakčným obsahom.
 * Blok obchodu sa zobrazí len pri otvorenom gate PSIPEDIA_PUBLIC_SHOP;
 * odkazuje výhradne na vlastný obchod (/obchod), nikdy na cudzie produkty.
 */

export type ShopContentLink = { href: string; label: string; description: string };

export type ShopBlockSuggestion = {
  href: string;
  heading: string;
  text: string;
  actionLabel: string;
};

const normalize = (value: string): string =>
  value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Súvisiace redakčné témy podľa kategórie/názvu produktu vlastného obchodu. */
export function relatedContentForProduct(product: {
  title: string;
  category: string;
}): ShopContentLink[] {
  const haystack = normalize(`${product.category} ${product.title}`);
  const links: ShopContentLink[] = [];
  const add = (link: ShopContentLink) => {
    if (!links.some((item) => item.href === link.href)) links.push(link);
  };
  if (/(oblecenie|tricko|mikina|capica|sport|beh|trening)/.test(haystack)) {
    add({
      href: "/aktivity",
      label: "Aktivity so psom",
      description: "Športy, tréning a výlety, pri ktorých sa výbava zíde.",
    });
    add({
      href: "/aktivity/trening",
      label: "Tréning psa",
      description: "Plány a metodika od základov po pokročilú prácu.",
    });
  }
  if (/(domov|hrncek|deka|vankus|miska)/.test(haystack)) {
    add({
      href: "/starostlivost",
      label: "Starostlivosť o psa",
      description: "Zdravie, výživa a každodenná pohoda doma.",
    });
  }
  if (/(doplnky|taska|batoh|vodidlo|postroj)/.test(haystack)) {
    add({
      href: "/aktivity/vylety-so-psom",
      label: "Výlety so psom",
      description: "Trasy, pravidlá a praktická výbava na cestu.",
    });
    add({
      href: "/recenzie",
      label: "Recenzie a testy",
      description: "Ako si vybrať výbavu bez marketingových mýtov.",
    });
  }
  if (/(stena|steniatko)/.test(haystack)) {
    add({
      href: "/steniatka",
      label: "Šteniatka",
      description: "Prvé dni doma, socializácia a výcvik šteniatka.",
    });
  }
  add({
    href: "/clanky",
    label: "Články Psipedie",
    description: "Rozhovory, príbehy a rady pre život so psom.",
  });
  return links.slice(0, 3);
}

const ARTICLE_SECTION_SUGGESTIONS: Record<string, ShopBlockSuggestion> = {
  aktivity: {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Tričká a doplnky pre psíčkarov z vlastného obchodu Psipedie, vyrobené na objednávku.",
    actionLabel: "Pozrieť obchod",
  },
  starostlivost: {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Veci pre domácnosť so psom z vlastného obchodu Psipedie, vyrobené na objednávku.",
    actionLabel: "Pozrieť obchod",
  },
  steniatka: {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Darčeky pre majiteľov šteniatok z vlastného obchodu Psipedie.",
    actionLabel: "Pozrieť obchod",
  },
  recenzie: {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Popri recenziách cudzej výbavy má Psipedia aj vlastný obchod s produktmi na objednávku.",
    actionLabel: "Pozrieť obchod",
  },
  clanky: {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Podporte Psipediu nákupom v jej vlastnom obchode — produkty sa vyrábajú na objednávku.",
    actionLabel: "Pozrieť obchod",
  },
};

/** Návrh bloku obchodu pre článok; null pre sekcie, kde obchod nepatrí. */
export function shopSuggestionForArticle(article: { section: string }): ShopBlockSuggestion | null {
  return ARTICLE_SECTION_SUGGESTIONS[normalize(article.section)] ?? null;
}

export function homeShopSuggestion(): ShopBlockSuggestion {
  return {
    href: "/obchod",
    heading: "Obchod Psipedie",
    text: "Tričká, hrnčeky a doplnky pre ľudí, ktorí žijú so psom. Vyrába sa na objednávku cez Printify a Printful.",
    actionLabel: "Pozrieť obchod",
  };
}

/** Blok sa ukáže len pri otvorenom gate a existujúcom návrhu. */
export function shouldShowShopBlock(
  gateOpen: boolean,
  suggestion: ShopBlockSuggestion | null,
): boolean {
  return gateOpen && suggestion !== null && suggestion.href === "/obchod";
}
