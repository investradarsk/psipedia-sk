import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";

type MotifProduct = {
  motifSeries?: string;
  breedNames?: string[];
  priceCents: number | null;
  category: string;
  photoPersonalization?: boolean;
  sizeGuide?: string;
  variants: ShopPreviewProduct["variants"] | string[];
  supplier?: string;
  blueprintId?: number;
  priceCurrency?: string | null;
  images?: string[];
  image?: string | null;
};

export function seriesName(input: unknown) {
  if (typeof input !== "string" || input.length > 64 || /[\r\n]/.test(input))
    throw Error("Názov série môže mať najviac 64 znakov.");
  return input.trim().replace(/\s+/g, " ").normalize("NFC");
}

// Only combine complete supplier designs. A breed tag alone never changes a print.
function seriesKey(p: MotifProduct) {
  if (
    !p.motifSeries ||
    p.breedNames?.length !== 1 ||
    !p.priceCents ||
    p.photoPersonalization ||
    (!p.image && !p.images?.length)
  )
    return null;
  const labels: string[] = [];
  for (const option of p.variants) {
    if (typeof option === "string") labels.push(option);
    else if (option.available === true) labels.push(option.label);
    else if (option.available !== false) return null;
  }
  if (!labels.length || new Set(labels).size !== labels.length || labels.some((l) => !l.trim()))
    return null;
  return JSON.stringify([
    p.motifSeries.toLocaleLowerCase("sk"),
    p.supplier,
    p.blueprintId,
    p.category,
    p.priceCents,
    p.priceCurrency,
    p.sizeGuide,
    labels.sort(),
  ]);
}

export function motifGroups<T extends MotifProduct>(products: readonly T[]) {
  const byKey = new Map<string, T[]>();
  for (const p of products) {
    const key = seriesKey(p);
    if (!key) continue;
    const group = byKey.get(key) ?? [];
    group.push(p);
    byKey.set(key, group);
  }
  const groups = new Map<T, T[]>();
  for (const group of byKey.values()) {
    if (group.length < 2 || new Set(group.map((p) => p.breedNames![0])).size !== group.length)
      continue;
    group.sort((a, b) => a.breedNames![0].localeCompare(b.breedNames![0], "sk"));
    for (const p of group) groups.set(p, group);
  }
  return groups;
}

export function seriesCards<T>(items: T[], groups: Map<T, T[]>) {
  const seen = new Set<T[]>();
  return items.filter((p) => {
    const group = groups.get(p);
    if (!group) return true;
    if (seen.has(group)) return false;
    seen.add(group);
    return true;
  });
}

export function motifTitle(p: MotifProduct & { title: string }) {
  const breed = p.breedNames?.[0];
  return p.motifSeries &&
    breed &&
    !p.title.toLocaleLowerCase("sk").includes(breed.toLocaleLowerCase("sk"))
    ? p.title.slice(0, 200) + " · " + breed.slice(0, 96)
    : p.title;
}
