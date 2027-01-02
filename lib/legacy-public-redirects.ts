export const legacyArticleSlugRedirects = {
  "canicross-so-psom-ako-zacat-aku-vybavu-potrebujete-a-ako-trenovat-bezpecne": {
    section: "aktivity",
    slug: "canicross-so-psom-ako-zacat",
  },
  "kolko-hodin-denne-spi-pes-stena-dospely-pes-aj-senior-maju-rozdielne-potreby": {
    section: "starostlivost",
    slug: "kolko-hodin-denne-potrebuje-pes-spat",
  },
  "zimne-prechadzky-so-psom-ako-chranit-labky-pred-solou-ladom-a-mrazom": {
    section: "starostlivost",
    slug: "zimne-labky-psa-posypova-sol-lad",
  },
  "co-pes-nco-pes-nesmie-jestesmie-jest-25-potravin-ktore-mu-mozu-vazne-ublizit": {
    section: "starostlivost",
    slug: "co-pes-nesmie-jest-25-potravin-ktore-mu-mozu-vazne-ublizit",
  },
  "zakladny-vycvik-psat": {
    section: "aktivity",
    slug: "zakladny-vycvik-psa",
  },
  "ako-vybrat-dobreho-chovatela-zdravie-podmienky-chovu-a-otazk": {
    section: "steniatka",
    slug: "ako-vybrat-dobreho-chovatela",
  },
  "viac-chronickych-ochoreni-moze-vyrazne-skratit-zivot-psa-uka": {
    section: "novinky",
    slug: "viac-chronickych-ochoreni-moze-skratit-zivot-psa",
  },
  "banska-bystrica-nove-pravidla-psy-vencoviska": {
    section: "novinky",
    slug: "banska-bystrica-pravidla-pre-psov-bez-vodzky",
  },
  "banska-bystrica-riesi-nove-pravidla-pre-psov-majitelia-sa-py": {
    section: "novinky",
    slug: "banska-bystrica-pravidla-pre-psov-bez-vodzky",
  },
  "spor-pes-vodzka-mala-fatra-pravidla": {
    section: "novinky",
    slug: "prosba-aby-dal-psa-na-vodzku-mala-skoncit-bitkou-incident-v",
  },
} as const;

export function legacyArticleRedirectPath(slug: string) {
  const target = legacyArticleSlugRedirects[slug as keyof typeof legacyArticleSlugRedirects];
  return target ? `/${target.section}/${target.slug}` : null;
}
