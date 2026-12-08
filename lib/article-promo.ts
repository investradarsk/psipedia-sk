export const articlePromoVariantKeys = ["v1", "v2", "v3"] as const;

export type ArticlePromoVariantKey = (typeof articlePromoVariantKeys)[number];
export type ArticlePromoVariant = "auto" | ArticlePromoVariantKey;

export type ArticlePromoCopy = {
  kicker: string;
  headline: string;
  body: string;
  ctaLabel?: string;
};

export type ArticlePromoTarget = {
  label: string;
  href: string;
  purpose: string;
  ctaLabel: string;
  icon?: string;
  variants: readonly [ArticlePromoCopy, ArticlePromoCopy, ArticlePromoCopy];
};

export const articlePromoRegistry = {
  veterinari: {
    label: "Veterinári",
    href: "/adresar/veterinari",
    purpose: "Vyhľadanie veterinárnych ambulancií, kliník a ďalších veterinárnych pracovísk.",
    ctaLabel: "Nájsť veterinára",
    icon: "medical",
    variants: [
      { kicker: "Hľadáš veterinára?", headline: "Vyber si ambulanciu alebo kliniku v okolí.", body: "", ctaLabel: undefined },
      { kicker: "Veterinárna starostlivosť", headline: "Nájdi pracovisko podľa lokality.", body: "", ctaLabel: "Pozrieť veterinárov" },
      { kicker: "Potrebuješ veterinárne pracovisko?", headline: "Prezri si dostupné kontakty veterinárov.", body: "", ctaLabel: "Otvoriť adresár veterinárov" },
    ],
  },
  treneri: {
    label: "Psí tréneri a psie školy",
    href: "/adresar/treneri",
    purpose: "Vyhľadanie trénerov, psích škôl a výcvikových programov.",
    ctaLabel: "Nájsť trénera",
    icon: "training",
    variants: [
      { kicker: "Hľadáš trénera?", headline: "Vyber si trénera alebo psiu školu.", body: "", ctaLabel: undefined },
      { kicker: "Potrebuješ pomoc s výcvikom?", headline: "Nájdi odborníka podľa zamerania.", body: "", ctaLabel: "Pozrieť trénerov" },
      { kicker: "Aký výcvik hľadáš?", headline: "Porovnaj ponuku trénerov a psích škôl.", body: "", ctaLabel: "Otvoriť výcvikové služby" },
    ],
  },
  "chovatelske-stanice": {
    label: "Chovateľské stanice",
    href: "/adresar/chovatelske-stanice",
    purpose: "Vyhľadanie chovateľských staníc a ich verejných profilov.",
    ctaLabel: "Pozrieť chovateľské stanice",
    icon: "breeding",
    variants: [
      { kicker: "Hľadáš chovateľskú stanicu?", headline: "Nájdi chovateľa svojho plemena.", body: "", ctaLabel: undefined },
      { kicker: "Chovateľské stanice", headline: "Prezri si dostupné profily chovateľov.", body: "", ctaLabel: "Otvoriť adresár staníc" },
      { kicker: "Vyberáš šteniatko?", headline: "Nájdi stanice podľa plemena a lokality.", body: "", ctaLabel: "Nájsť chovateľskú stanicu" },
    ],
  },
  "chovatelske-kluby": {
    label: "Chovateľské kluby",
    href: "/adresar/chovatelske-kluby",
    purpose: "Vyhľadanie klubov zastrešujúcich plemená, chov a členské aktivity.",
    ctaLabel: "Pozrieť chovateľské kluby",
    icon: "club",
    variants: [
      { kicker: "Hľadáš chovateľský klub?", headline: "Nájdi klub svojho plemena.", body: "", ctaLabel: undefined },
      { kicker: "Kontakty na kluby", headline: "Prezri si profily chovateľských klubov.", body: "", ctaLabel: "Otvoriť kluby" },
      { kicker: "Zaujíma ťa chov?", headline: "Spoj sa s príslušným klubom.", body: "", ctaLabel: "Nájsť klub" },
    ],
  },
  "kynologicke-kluby": {
    label: "Kynologické kluby",
    href: "/adresar/kynologicke-kluby",
    purpose: "Vyhľadanie miestnych kynologických klubov, cvičísk a športových organizácií.",
    ctaLabel: "Pozrieť kynologické kluby",
    icon: "club",
    variants: [
      { kicker: "Hľadáš kynologický klub?", headline: "Nájdi cvičisko alebo klub v okolí.", body: "", ctaLabel: undefined },
      { kicker: "Výcvik a šport", headline: "Vyber si klub podľa lokality.", body: "", ctaLabel: "Nájsť klub" },
      { kicker: "Aktivity so psom", headline: "Objav kynologické kluby vo svojom okolí.", body: "", ctaLabel: "Otvoriť adresár klubov" },
    ],
  },
  salony: {
    label: "Psie salóny",
    href: "/adresar/salony-a-sluzby",
    purpose: "Vyhľadanie psích salónov a služieb pravidelnej starostlivosti.",
    ctaLabel: "Pozrieť psie salóny",
    icon: "grooming",
    variants: [
      { kicker: "Hľadáš psí salón?", headline: "Nájdi služby starostlivosti o psa.", body: "", ctaLabel: undefined },
      { kicker: "Úprava srsti", headline: "Vyber si salón vo svojom okolí.", body: "", ctaLabel: "Nájsť salón" },
      { kicker: "Pravidelná starostlivosť", headline: "Prezri si služby úpravy a hygieny.", body: "", ctaLabel: "Otvoriť salóny" },
    ],
  },
  fyzioterapia: {
    label: "Fyzioterapia",
    href: "/adresar/fyzioterapia",
    purpose: "Vyhľadanie pracovísk psej fyzioterapie, rehabilitácie a regenerácie.",
    ctaLabel: "Nájsť fyzioterapiu",
    icon: "rehab",
    variants: [
      { kicker: "Hľadáš fyzioterapiu pre psa?", headline: "Nájdi rehabilitačné pracovisko.", body: "", ctaLabel: undefined },
      { kicker: "Rehabilitácia psa", headline: "Vyber si fyzioterapiu podľa lokality.", body: "", ctaLabel: "Pozrieť fyzioterapiu" },
      { kicker: "Potrebuje pes rehabilitáciu?", headline: "Prezri si fyzioterapeutické pracoviská.", body: "", ctaLabel: "Otvoriť adresár fyzioterapie" },
    ],
  },
  mapa: {
    label: "Mapa Psipedie",
    href: "/mapa",
    purpose: "Zobrazenie verejných miest a profilov Psipedie v mapovom prehľade.",
    ctaLabel: "Otvoriť mapu",
    icon: "map",
    variants: [
      { kicker: "Hľadáš služby v okolí?", headline: "Objav miesta a profily na mape.", body: "", ctaLabel: undefined },
      { kicker: "Čo je v tvojom okolí?", headline: "Nájdi služby priamo na mape.", body: "", ctaLabel: "Pozrieť mapu" },
      { kicker: "Kam so psom?", headline: "Preskúmaj dostupné miesta na mape.", body: "", ctaLabel: "Zobraziť mapu" },
    ],
  },
  podujatia: {
    label: "Podujatia",
    href: "/podujatia",
    purpose: "Prehľad verejných podujatí pre psov a kynologických akcií.",
    ctaLabel: "Pozrieť podujatia",
    icon: "calendar",
    variants: [
      { kicker: "Hľadáš podujatie so psom?", headline: "Objav výstavy, skúšky a športové akcie.", body: "", ctaLabel: undefined },
      { kicker: "Čo sa deje?", headline: "Prezri si kalendár psích podujatí.", body: "", ctaLabel: "Otvoriť kalendár" },
      { kicker: "Plánuješ ďalšiu akciu?", headline: "Vyber si podujatie podľa termínu.", body: "", ctaLabel: "Nájsť podujatie" },
    ],
  },
  adopcia: {
    label: "Psy na adopciu",
    href: "/pomoc-psom/adopcia",
    purpose: "Prehľad psov, ktoré hľadajú zodpovedný nový domov.",
    ctaLabel: "Pozrieť psy na adopciu",
    icon: "adoption",
    variants: [
      { kicker: "Hľadáš psa na adopciu?", headline: "Spoznaj psy, ktoré čakajú na domov.", body: "", ctaLabel: undefined },
      { kicker: "Daj psovi šancu", headline: "Objav psy pripravené na adopciu.", body: "", ctaLabel: "Otvoriť adopcie" },
      { kicker: "Hľadáš nového parťáka?", headline: "Vyber si psa podľa veku či veľkosti.", body: "", ctaLabel: "Nájsť psa na adopciu" },
    ],
  },
  utulky: {
    label: "Útulky a organizácie",
    href: "/pomoc-psom/utulky",
    purpose: "Prehľad útulkov, občianskych združení a organizácií Pomoc psom.",
    ctaLabel: "Pozrieť útulky a organizácie",
    icon: "help",
    variants: [
      { kicker: "Hľadáš útulok?", headline: "Nájdi organizácie, ktoré pomáhajú psom.", body: "", ctaLabel: undefined },
      { kicker: "Útulky a organizácie", headline: "Prezri si kontakty a profily organizácií.", body: "", ctaLabel: "Otvoriť organizácie" },
      { kicker: "Chceš pomôcť psom?", headline: "Nájdi organizáciu, ktorú môžeš podporiť.", body: "", ctaLabel: "Nájsť organizáciu" },
    ],
  },
  "stratene-a-najdene": {
    label: "Stratené a nájdené psy",
    href: "/pomoc-psom/stratene-a-najdene",
    purpose: "Prehľad aktuálnych hlásení o stratených a nájdených psoch.",
    ctaLabel: "Pozrieť hlásenia",
    icon: "search",
    variants: [
      { kicker: "Stratil sa ti pes?", headline: "Skontroluj hlásenia stratených a nájdených psov.", body: "", ctaLabel: undefined },
      { kicker: "Našiel si psa?", headline: "Prezri si aktuálne hlásenia.", body: "", ctaLabel: "Otvoriť prehľad" },
      { kicker: "Pomôž psovi domov", headline: "Skontroluj hlásenia v prehľade.", body: "", ctaLabel: "Pozrieť stratené a nájdené psy" },
    ],
  },
  plemena: {
    label: "Plemená",
    href: "/plemena",
    purpose: "Prehľad plemien psov a ich profilov na Psipedii.",
    ctaLabel: "Pozrieť plemená",
    icon: "breeds",
    variants: [
      { kicker: "Vyberáš plemeno?", headline: "Porovnaj povahu a potreby plemien.", body: "", ctaLabel: undefined },
      { kicker: "Spoznaj plemená", headline: "Nájdi psa podľa svojho životného štýlu.", body: "", ctaLabel: "Otvoriť prehľad plemien" },
      { kicker: "Pred výberom psa", headline: "Zisti, čo jednotlivé plemená potrebujú.", body: "", ctaLabel: "Preskúmať plemená" },
    ],
  },
  recenzie: {
    label: "Recenzie a testy",
    href: "/recenzie",
    purpose: "Prehľad redakčných testov, produktových recenzií a skúseností používateľov.",
    ctaLabel: "Pozrieť recenzie a testy",
    icon: "reviews",
    variants: [
      { kicker: "Hľadáš skúsenosti?", headline: "Prezri si redakčné testy a recenzie.", body: "", ctaLabel: undefined },
      { kicker: "Rozhoduješ sa pred nákupom?", headline: "Porovnaj dostupné recenzie a testy.", body: "", ctaLabel: "Otvoriť recenzie" },
      { kicker: "Čo sa oplatí vybrať?", headline: "Pozri si testy produktov a hodnotenia.", body: "", ctaLabel: "Pozrieť hodnotenia" },
    ],
  },
} as const satisfies Record<string, ArticlePromoTarget>;

export type ArticlePromoKey = keyof typeof articlePromoRegistry;

export const articlePromoKeys = Object.keys(articlePromoRegistry) as ArticlePromoKey[];

export function isArticlePromoKey(value: unknown): value is ArticlePromoKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(articlePromoRegistry, value);
}

export function getArticlePromoTarget(value: unknown): ArticlePromoTarget | null {
  return isArticlePromoKey(value) ? articlePromoRegistry[value] : null;
}

export function normalizeArticlePromoVariant(value: unknown): ArticlePromoVariant {
  return value === "v1" || value === "v2" || value === "v3" ? value : "auto";
}

export function articlePromoUtcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function selectArticlePromoVariantIndex(
  promoKey: ArticlePromoKey,
  seed: string,
  utcDay = articlePromoUtcDay(),
) {
  return stableHash(`${promoKey}|${seed}|${utcDay}`) % 3;
}

export function resolveArticlePromo(
  promoKey: ArticlePromoKey,
  variant: ArticlePromoVariant,
  seed: string,
  utcDay = articlePromoUtcDay(),
) {
  const target = articlePromoRegistry[promoKey];
  const index = variant === "auto"
    ? selectArticlePromoVariantIndex(promoKey, seed, utcDay)
    : articlePromoVariantKeys.indexOf(variant);
  return {
    target,
    copy: target.variants[index < 0 ? 0 : index],
    variantKey: articlePromoVariantKeys[index < 0 ? 0 : index],
  };
}

type AnchoredBlock = {
  id: string;
  type: string;
};

function isLocalBanner(block: AnchoredBlock) {
  return block.type === "psipedia-promo" || block.type === "breed-banner";
}

function isNotionOwnedBlock(block: AnchoredBlock) {
  return !isLocalBanner(block) && block.id.startsWith("notion-");
}

/**
 * Preserves manual Psipedia promo and breed banner blocks when a Notion sync replaces the
 * Notion-owned article body. The previous stable Notion block id is the primary
 * anchor; the next surviving Notion block is the secondary anchor. If neither
 * survives, promo blocks are appended in their original order.
 */
export function preserveArticlePromoBlocks<T extends AnchoredBlock>(
  existingBlocks: readonly T[],
  nextNotionBlocks: readonly T[],
): T[] {
  const promos = existingBlocks
    .map((block, index) => ({ block, index }))
    .filter((entry) => isLocalBanner(entry.block) && !entry.block.id.startsWith("notion-"));
  if (!promos.length) return [...nextNotionBlocks];

  const nextIds = new Set(nextNotionBlocks.filter(isNotionOwnedBlock).map((block) => block.id));
  const before = new Map<string, T[]>();
  const after = new Map<string, T[]>();
  const fallback: T[] = [];

  const add = (map: Map<string, T[]>, id: string, block: T) => {
    const group = map.get(id) ?? [];
    group.push(block);
    map.set(id, group);
  };

  for (const { block, index } of promos) {
    let previousAnchor: string | null = null;
    let nextAnchor: string | null = null;

    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const candidate = existingBlocks[cursor];
      if (isNotionOwnedBlock(candidate)) {
        previousAnchor = candidate.id;
        break;
      }
    }
    for (let cursor = index + 1; cursor < existingBlocks.length; cursor += 1) {
      const candidate = existingBlocks[cursor];
      if (isNotionOwnedBlock(candidate)) {
        nextAnchor = candidate.id;
        break;
      }
    }

    if (previousAnchor && nextIds.has(previousAnchor)) add(after, previousAnchor, block);
    else if (nextAnchor && nextIds.has(nextAnchor)) add(before, nextAnchor, block);
    else fallback.push(block);
  }

  const merged: T[] = [];
  for (const block of nextNotionBlocks) {
    merged.push(...(before.get(block.id) ?? []));
    merged.push(block);
    merged.push(...(after.get(block.id) ?? []));
  }
  merged.push(...fallback);
  return merged;
}
