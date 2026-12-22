/** Provider-neutral, private draft catalogue. Public checkout is deliberately absent. */
export const SHOP_DRAFT_KEY = "safe/eshop/catalog-v1.json";
export const SHOP_DRAFT_LIMIT = 100;
export const SHOP_KINDS = ["shirt", "hoodie", "mug", "poster", "tote", "pillow"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];
export const SHOP_KIND_LABELS: Record<ShopKind, string> = {
  shirt: "Tričko",
  hoodie: "Mikina",
  mug: "Hrnček",
  poster: "Plagát",
  tote: "Taška",
  pillow: "Vankúš",
};
export const SHOP_SUPPLIERS = ["undecided", "printify", "printful"] as const;
export type ShopSupplier = (typeof SHOP_SUPPLIERS)[number];
export const SHOP_SUPPLIER_LABELS: Record<ShopSupplier, string> = {
  undecided: "Nevybraný",
  printify: "Printify",
  printful: "Printful",
};

export type ShopDraft = {
  id: string;
  title: string;
  slogan: string;
  kind: ShopKind;
  priceCents: number;
  supplier: ShopSupplier;
  designNotes: string;
  personalization: "names" | "names-photo";
  archived: boolean;
};

export const INITIAL_SHOP_DRAFTS: ShopDraft[] = [
  {
    id: "dog-and-beer",
    title: "Ja, pes a pivo",
    slogan: "JA, PES A PIVO",
    kind: "shirt",
    priceCents: 2490,
    supplier: "undecided",
    designNotes: "Retro ilustrácia človeka, psa a piva. Vymeniteľná dvojica mien.",
    personalization: "names",
    archived: false,
  },
  {
    id: "personal-trainer",
    title: "Môj osobný tréner má štyri labky",
    slogan: "MÔJ OSOBNÝ TRÉNER",
    kind: "shirt",
    priceCents: 2490,
    supplier: "undecided",
    designNotes: "Retro športová ilustrácia psa a bežca. Vymeniteľná dvojica mien.",
    personalization: "names",
    archived: false,
  },
  {
    id: "walk-first",
    title: "Najprv venčenie",
    slogan: "NAJPRV VENČENIE",
    kind: "shirt",
    priceCents: 2490,
    supplier: "undecided",
    designNotes: "Pes s vodidlom a kávou. Prvé typografické návrhy.",
    personalization: "names",
    archived: false,
  },
  {
    id: "dog-mug",
    title: "Hrnček s vlastným psom",
    slogan: "MÔJ NAJLEPŠÍ KAMARÁT",
    kind: "mug",
    priceCents: 1490,
    supplier: "undecided",
    designNotes: "Vlastná fotografia a mená.",
    personalization: "names-photo",
    archived: false,
  },
  {
    id: "dog-hoodie",
    title: "Mikina so psím parťákom",
    slogan: "MÔJ PES, MOJE PRAVIDLÁ",
    kind: "hoodie",
    priceCents: 3990,
    supplier: "undecided",
    designNotes: "Minimálna kresba psa na hrudi, meno a plemeno.",
    personalization: "names",
    archived: false,
  },
  {
    id: "dog-tote",
    title: "Taška pre psích ľudí",
    slogan: "VŠETKO PRE PSA",
    kind: "tote",
    priceCents: 1690,
    supplier: "undecided",
    designNotes: "Typografická grafika a meno psa.",
    personalization: "names",
    archived: false,
  },
  {
    id: "dog-pillow",
    title: "Vankúš s vlastnými psami",
    slogan: "TU BÝVA LÁSKA",
    kind: "pillow",
    priceCents: 2790,
    supplier: "undecided",
    designNotes: "Portrét alebo fotografia, meno psa.",
    personalization: "names-photo",
    archived: false,
  },
  {
    id: "dog-portrait",
    title: "Portrét vlastného psa",
    slogan: "MÔJ VERNÝ PARŤÁK",
    kind: "poster",
    priceCents: 2290,
    supplier: "undecided",
    designNotes: "Portrét na krémovom pozadí s menom psa.",
    personalization: "names-photo",
    archived: false,
  },
];

function requiredString(value: unknown, min: number, max: number) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    throw new Error("Skontroluj dĺžku textu v koncepte.");
  }
  return value.trim();
}

export function validateShopDrafts(input: unknown): ShopDraft[] {
  if (!Array.isArray(input) || input.length > SHOP_DRAFT_LIMIT)
    throw new Error("Neplatný počet konceptov.");
  const ids = new Set<string>();
  return input.map((value) => {
    if (!value || typeof value !== "object") throw new Error("Neplatný koncept.");
    const id = requiredString(value.id, 1, 80);
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id))
      throw new Error("Neplatný alebo duplicitný identifikátor.");
    ids.add(id);
    if (!SHOP_KINDS.includes(value.kind) || !SHOP_SUPPLIERS.includes(value.supplier))
      throw new Error("Neplatný typ produktu alebo dodávateľ.");
    if (!Number.isInteger(value.priceCents) || value.priceCents < 0 || value.priceCents > 100000)
      throw new Error("Cena musí byť od 0 do 1 000 €.");
    if (value.personalization !== "names" && value.personalization !== "names-photo")
      throw new Error("Neplatný typ personalizácie.");
    if (typeof value.archived !== "boolean") throw new Error("Neplatný stav konceptu.");
    // Explicit projection: no arbitrary fields, no status that can publish or charge.
    return {
      id,
      title: requiredString(value.title, 1, 100),
      slogan: requiredString(value.slogan, 1, 80),
      designNotes: requiredString(value.designNotes, 0, 1000),
      kind: value.kind,
      priceCents: value.priceCents,
      supplier: value.supplier,
      personalization: value.personalization,
      archived: value.archived,
    };
  });
}
