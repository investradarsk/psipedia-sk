const options = new Map(
  Object.entries({
    black: "Čierna",
    white: "Biela",
    red: "Červená",
    green: "Zelená",
    "forest green": "Lesná zelená",
    forest: "Lesná zelená",
    "dark green": "Tmavozelená",
    "military green": "Vojenská zelená",
    olive: "Olivová",
    mint: "Mätová",
    sage: "Šalviová",
    navy: "Námornícka modrá",
    "navy blue": "Námornícka modrá",
    blue: "Modrá",
    "light blue": "Svetlomodrá",
    "royal blue": "Kráľovská modrá",
    royal: "Kráľovská modrá",
    "baby blue": "Nebeská modrá",
    pink: "Ružová",
    "light pink": "Svetloružová",
    purple: "Fialová",
    "sport grey": "Športová sivá",
    grey: "Sivá",
    gray: "Sivá",
    "dark heather": "Tmavosivý melír",
    "heather grey": "Sivý melír",
    "athletic heather": "Svetlosivý melír",
    charcoal: "Antracitová",
    sand: "Piesková",
    natural: "Prírodná",
    beige: "Béžová",
    cream: "Krémová",
    brown: "Hnedá",
    yellow: "Žltá",
    orange: "Oranžová",
    gold: "Zlatá",
    silver: "Strieborná",
    maroon: "Bordová",
    burgundy: "Vínová",
    "one size": "Univerzálna veľkosť",
    "one size fits all": "Univerzálna veľkosť",
    small: "Malá",
    medium: "Stredná",
    large: "Veľká",
    glossy: "Lesklý povrch",
    matte: "Matný povrch",
    cotton: "Bavlna",
    ceramic: "Keramika",
  }),
);

// Display only. The original value identifies the supplier variant and its photographs.
export function customerVariant(value: string) {
  return value
    .split(/\s*\/\s*/)
    .map((part) => options.get(part.trim().toLowerCase()) ?? part)
    .join(" / ");
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("sk");
}

export function catalogMatcher(query: string) {
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return (product: { title: string; description?: string | null; category: string }) => {
    if (!terms.length) return true;
    const haystack = normalize([product.title, product.category, product.description].join(" "));
    return terms.every((term) => haystack.includes(term));
  };
}
