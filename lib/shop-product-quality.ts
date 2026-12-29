/**
 * Kontrola kvality produktov pre admin e-shopu.
 *
 * Čistá funkcia nad produktmi tak, ako ich vidí zákazník (po aplikovaní
 * úprav katalógu, bez skrytých). Len číta: nič nemení u dodávateľov,
 * nezverejňuje a nenastavuje ceny. Blokujúce chyby = produkt sa v tomto
 * stave nedá rozumne predať (bez fotky, ceny, dostupného variantu alebo
 * názvu); varovania = dá sa predať, ale vyzerá nedotiahnuto.
 */

export type ShopProductQualityInput = {
  key: string;
  title: string;
  description: string;
  /** Názov kategórie; "Nezaradené"/prázdne znamená bez kategórie. */
  category: string | null;
  priceCents: number | null;
  image: string | null;
  galleryCount: number;
  variants: readonly { available: boolean | null }[];
};

export type ShopProductIssueCode =
  | "missing-title"
  | "missing-image"
  | "missing-price"
  | "no-available-variant"
  | "short-description"
  | "uncategorized"
  | "duplicate-title"
  | "unverified-availability"
  | "single-photo"
  | "suspiciously-low-price";

export type ShopProductIssue = {
  code: ShopProductIssueCode;
  severity: "blocker" | "warning";
  label: string;
};

export type ShopProductQuality = {
  key: string;
  title: string;
  issues: ShopProductIssue[];
  blockers: number;
  warnings: number;
  /** Bez blokujúcich chýb. */
  ready: boolean;
};

export type ShopProductQualitySummary = {
  total: number;
  ready: number;
  /** Celé percento produktov bez blokujúcich chýb; null pri prázdnom katalógu. */
  readyPercent: number | null;
  withBlockers: number;
  withWarningsOnly: number;
  /** Počty produktov podľa kódu chyby, zostupne. */
  issueCounts: { code: ShopProductIssueCode; label: string; severity: "blocker" | "warning"; count: number }[];
  /** Najhoršie produkty prvé (blokujúce, potom varovania, potom názov). */
  products: ShopProductQuality[];
};

/** Popis kratší než toto zákazníkovi o produkte takmer nič nepovie. */
export const MIN_DESCRIPTION_CHARS = 40;
/** Cena pod 1 € je pri print-on-demand takmer isto preklep. */
export const SUSPICIOUS_PRICE_CENTS = 100;

const LABELS: Record<ShopProductIssueCode, { severity: "blocker" | "warning"; label: string }> = {
  "missing-title": { severity: "blocker", label: "Chýba názov" },
  "missing-image": { severity: "blocker", label: "Chýba fotka" },
  "missing-price": { severity: "blocker", label: "Chýba predajná cena" },
  "no-available-variant": { severity: "blocker", label: "Žiadny dostupný variant" },
  "short-description": { severity: "warning", label: "Chýba alebo je príliš krátky popis" },
  uncategorized: { severity: "warning", label: "Nezaradené do kategórie" },
  "duplicate-title": { severity: "warning", label: "Duplicitný názov s iným produktom" },
  "unverified-availability": { severity: "warning", label: "Dostupnosť variantov neoverená" },
  "single-photo": { severity: "warning", label: "Len jedna fotka" },
  "suspiciously-low-price": { severity: "warning", label: "Podozrivo nízka cena (pod 1 €)" },
};

function issue(code: ShopProductIssueCode): ShopProductIssue {
  return { code, ...LABELS[code] };
}

/** Názov na porovnanie duplicít: bez diakritiky, veľkých písmen a medzier navyše. */
export function normalizedProductTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("sk")
    .replace(/\s+/g, " ")
    .trim();
}

export function assessShopProductQuality(
  products: readonly ShopProductQualityInput[],
): ShopProductQualitySummary {
  const titleCounts = new Map<string, number>();
  for (const product of products) {
    const normalized = normalizedProductTitle(product.title);
    if (normalized) titleCounts.set(normalized, (titleCounts.get(normalized) ?? 0) + 1);
  }

  const assessed: ShopProductQuality[] = products.map((product) => {
    const issues: ShopProductIssue[] = [];
    const title = product.title.trim();
    if (!title) issues.push(issue("missing-title"));
    const photos = Math.max(product.galleryCount, product.image ? 1 : 0);
    if (photos === 0) issues.push(issue("missing-image"));
    else if (photos === 1) issues.push(issue("single-photo"));
    if (product.priceCents === null || product.priceCents <= 0) issues.push(issue("missing-price"));
    else if (product.priceCents < SUSPICIOUS_PRICE_CENTS)
      issues.push(issue("suspiciously-low-price"));
    const available = product.variants.filter((v) => v.available === true).length;
    const unverified = product.variants.filter((v) => v.available === null).length;
    if (product.variants.length === 0 || (available === 0 && unverified === 0))
      issues.push(issue("no-available-variant"));
    else if (available === 0) issues.push(issue("unverified-availability"));
    if (product.description.trim().length < MIN_DESCRIPTION_CHARS)
      issues.push(issue("short-description"));
    const category = product.category?.trim() ?? "";
    if (!category || category.toLocaleLowerCase("sk") === "nezaradené")
      issues.push(issue("uncategorized"));
    if (title && (titleCounts.get(normalizedProductTitle(title)) ?? 0) > 1)
      issues.push(issue("duplicate-title"));

    const blockers = issues.filter((i) => i.severity === "blocker").length;
    return {
      key: product.key,
      title: title || "(bez názvu)",
      issues,
      blockers,
      warnings: issues.length - blockers,
      ready: blockers === 0,
    };
  });

  assessed.sort(
    (a, b) =>
      b.blockers - a.blockers ||
      b.warnings - a.warnings ||
      a.title.localeCompare(b.title, "sk"),
  );

  const counts = new Map<ShopProductIssueCode, number>();
  for (const product of assessed)
    for (const i of product.issues) counts.set(i.code, (counts.get(i.code) ?? 0) + 1);
  const issueCounts = [...counts.entries()]
    .map(([code, count]) => ({ code, count, ...LABELS[code] }))
    .sort(
      (a, b) =>
        Number(b.severity === "blocker") - Number(a.severity === "blocker") ||
        b.count - a.count ||
        a.label.localeCompare(b.label, "sk"),
    );

  const ready = assessed.filter((p) => p.ready).length;
  return {
    total: assessed.length,
    ready,
    readyPercent: assessed.length ? Math.round((ready / assessed.length) * 100) : null,
    withBlockers: assessed.length - ready,
    withWarningsOnly: assessed.filter((p) => p.ready && p.warnings > 0).length,
    issueCounts,
    products: assessed,
  };
}
