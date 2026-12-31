type Copy = { description: string; metaDescription?: string | null };
const legacyDescriptions: Record<string, { legacy: string; improved: string }> = {
  "/starostlivost/srst-a-hygiena": {
    legacy: "Česanie, kúpanie, pazúry, zuby a uši.",
    improved: "Praktické rady pre starostlivosť o srsť a hygienu psa. Ako správne česať, kúpať, čistiť zuby a uši, strihať pazúry a rozpoznať varovné príznaky.",
  },
  "/recenzie/postroje-a-vodidla": {
    legacy: "Pohodlie, ovládanie a bezpečnosť pri pohybe.",
    improved: "Recenzie postrojov a vodidiel pre psy. Porovnajte pohodlie, bezpečné zapínanie, správnu veľkosť, ovládanie a vhodnosť výbavy na každodenné prechádzky.",
  },
  "/recenzie/vycvikova-vybava": {
    legacy: "Pomôcky pre bezpečný a zrozumiteľný tréning.",
    improved: "Recenzie a praktické hodnotenie výcvikových pomôcok pre psy. Vyberte si vhodnú výbavu pre bezpečný tréning, odmeny, privolanie a každodennú výchovu.",
  },
};

/** Replace only known default copy at render time; never modify managed D1 records or editor overrides. */
export function publicSubpageMetaDescription(path: string, copy: Copy) {
  const current = copy.metaDescription?.trim() || copy.description;
  const replacement = legacyDescriptions[path];
  return replacement && current.trim() === replacement.legacy ? replacement.improved : current;
}
