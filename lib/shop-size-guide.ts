/**
 * Size guide for clothing in the public shop (behind the shop gate).
 *
 * Exact garment measurements belong to the supplier (Printify/Printful)
 * and differ per product and print partner. This module never invents
 * centimetre values: it only lists the sizes that really exist among the
 * product variants, explains how to measure, and passes through a size
 * table that the owner entered in the admin from supplier data.
 */

export const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL"] as const;

const CLOTHING_PATTERN =
  /oblečen|tričk|mikina|hoodie|shirt|tee|t-shirt|sveter|bunda|čiapk|cap|klobúk/i;

/** Extract a clothing size token from a variant label such as "Black / XL". */
export function sizeFromVariantLabel(label: string): string | null {
  const parts = label
    .split(/[/,·|-]/)
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean);
  for (const part of parts) {
    if ((SIZE_ORDER as readonly string[]).includes(part)) return part;
  }
  const match = new RegExp(`\\b(${SIZE_ORDER.join("|")})\\b`).exec(label.toUpperCase());
  return match ? match[1] : null;
}

/** Available sizes from real variants, in wearing order, without duplicates. */
export function availableSizes(variants: readonly string[]): string[] {
  const found = new Set<string>();
  for (const variant of variants) {
    const size = sizeFromVariantLabel(variant);
    if (size) found.add(size);
  }
  return SIZE_ORDER.filter((size) => found.has(size));
}

export function isClothingProduct(product: {
  title: string;
  category: string;
  variants: readonly string[];
}): boolean {
  if (availableSizes(product.variants).length > 0) return true;
  return CLOTHING_PATTERN.test(`${product.category} ${product.title}`);
}

export type SizeGuideView = {
  /** Sizes that really exist for this product; empty when unknown. */
  sizes: string[];
  /** Owner-entered table from supplier data, or null when not supplied yet. */
  supplierTable: string | null;
  /** True when exact measurements still have to come from the supplier. */
  measurementsPending: boolean;
  tips: string[];
};

export const SIZE_MEASURING_TIPS: readonly string[] = [
  "Najspoľahlivejšie je porovnať rozmery s oblečením, ktoré vám dobre sedí — položte ho naplocho a odmerajte šírku cez hrudník a dĺžku od ramena po spodný okraj.",
  "Ak meriate na tele, meter držte vodorovne okolo najširšej časti hrudníka a nedoťahujte ho.",
  "Ak ste medzi dvoma veľkosťami, pri voľnejšom strihu zvoľte menšiu, pri priliehavejšom väčšiu — presný strih závisí od konkrétneho produktu dodávateľa.",
];

export function sizeGuideForProduct(product: {
  title: string;
  category: string;
  variants: readonly string[];
  sizeGuide?: string;
}): SizeGuideView | null {
  if (!isClothingProduct(product)) return null;
  const supplierTable = product.sizeGuide?.trim() ? product.sizeGuide.trim() : null;
  return {
    sizes: availableSizes(product.variants),
    supplierTable,
    measurementsPending: supplierTable === null,
    tips: [...SIZE_MEASURING_TIPS],
  };
}

export const SIZE_SUPPLIER_NOTE =
  "Presné rozmery v centimetroch závisia od dodávateľa (Printify alebo Printful) a konkrétneho produktu. Doplníme ich zo skutočných údajov dodávateľa pred spustením predaja — dovtedy ich zámerne neuvádzame, aby sme vás nezavádzali odhadom.";
