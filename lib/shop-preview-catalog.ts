/** Illustrative storefront fixtures, never a production price/availability feed. */
export type Kind = "shirt" | "hoodie" | "mug" | "poster" | "tote" | "pillow";
export type Product = {
  id: string;
  kind: Kind;
  title: string;
  slogan: string;
  category: "Oblečenie" | "Domov" | "Doplnky";
  description: string;
  cents: number;
  theme: "beer" | "sport" | "coffee" | "portrait";
  color: string;
  photo: boolean;
};
export const PRODUCTS: readonly Product[] = [
  {
    id: "beer",
    kind: "shirt",
    title: "Ja, pes a pivo",
    slogan: "JA, PES A PIVO",
    category: "Oblečenie",
    description: "Ideálny darček pre psíčkara, ktorý vie, čo je pohoda.",
    cents: 2490,
    theme: "beer",
    color: "#262b27",
    photo: false,
  },
  {
    id: "trainer",
    kind: "shirt",
    title: "Môj osobný tréner",
    slogan: "MÔJ OSOBNÝ TRÉNER",
    category: "Oblečenie",
    description: "Má štyri labky. A vlastné meno.",
    cents: 2490,
    theme: "sport",
    color: "#e7d4b8",
    photo: false,
  },
  {
    id: "walking",
    kind: "shirt",
    title: "Najprv venčenie",
    slogan: "NAJPRV VENČENIE",
    category: "Oblečenie",
    description: "Káva môže počkať. Pes nie.",
    cents: 2490,
    theme: "coffee",
    color: "#2b513b",
    photo: false,
  },
  {
    id: "mug",
    kind: "mug",
    title: "Hrnček s vlastným psom",
    slogan: "MÔJ PARŤÁK",
    category: "Domov",
    description: "Ranná káva s najobľúbenejším členom rodiny.",
    cents: 1490,
    theme: "portrait",
    color: "#fbf4e3",
    photo: true,
  },
  {
    id: "hoodie",
    kind: "hoodie",
    title: "Mikina pre psieho človeka",
    slogan: "MÔJ PES, MOJE PRAVIDLÁ",
    category: "Oblečenie",
    description: "Na každú prechádzku, v každom počasí.",
    cents: 3990,
    theme: "portrait",
    color: "#2b513b",
    photo: false,
  },
  {
    id: "tote",
    kind: "tote",
    title: "Všetko pre psa",
    slogan: "VŠETKO PRE PSA",
    category: "Doplnky",
    description: "Plátená taška s menom vášho psa.",
    cents: 1690,
    theme: "portrait",
    color: "#b8bca7",
    photo: true,
  },
  {
    id: "pillow",
    kind: "pillow",
    title: "Vankúš plný psej lásky",
    slogan: "TU BÝVA LÁSKA",
    category: "Domov",
    description: "Osobný darček z vašej vlastnej fotky.",
    cents: 2790,
    theme: "portrait",
    color: "#e7d4b8",
    photo: true,
  },
  {
    id: "poster",
    kind: "poster",
    title: "Portrét na stenu",
    slogan: "MÔJ VERNÝ PARŤÁK",
    category: "Domov",
    description: "Minimalistický obraz s fotografiou a menom.",
    cents: 2290,
    theme: "portrait",
    color: "#fbf4e3",
    photo: true,
  },
];
export const COLORS = [
  { name: "Čierna", value: "#262b27" },
  { name: "Lesná zelená", value: "#2b513b" },
  { name: "Krémová", value: "#fbf4e3" },
  { name: "Piesková", value: "#e7d4b8" },
] as const;
export const VARIANTS: Record<Kind, readonly string[]> = {
  shirt: ["S", "M", "L", "XL", "XXL"],
  hoodie: ["S", "M", "L", "XL", "XXL"],
  mug: ["330 ml", "450 ml"],
  poster: ["A4", "A3", "A2"],
  tote: ["38 × 42 cm"],
  pillow: ["40 × 40 cm", "50 × 50 cm"],
};
export function sumPreviewCart(items: readonly { cents: number; qty: number }[]) {
  return items.reduce((total, item) => total + item.cents * item.qty, 0);
}
export function formatPreviewPrice(cents: number, currency: string | null = "EUR") {
  if (!currency)
    return (
      new Intl.NumberFormat("sk-SK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
        cents / 100,
      ) + " (mena neoverená)"
    );
  return new Intl.NumberFormat("sk-SK", { style: "currency", currency }).format(cents / 100);
}
