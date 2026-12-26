/**
 * Private print-file and supplier-SKU readiness for the admin shop.
 *
 * The registry is internal bookkeeping only: nothing is uploaded to Printify
 * or Printful, no public price changes, and a variant counts as launch-ready
 * only when its print file is verified and its supplier SKU is mapped exactly
 * once. Unknown or missing data is reported, never guessed.
 */
export type ShopSupplier = "printify" | "printful";

export type PrintFileStatus = "missing" | "draft" | "ready" | "verified";

export type PrintVariantRef = {
  /** Stable key: supplier + supplier product id + supplier variant id. */
  key: string;
  supplier: ShopSupplier;
  productTitle: string;
  variantTitle: string;
};

export type PrintRegistryEntry = {
  /** Print file name as prepared locally, e.g. "motif-front.png". */
  fileName: string;
  widthPx: number | null;
  heightPx: number | null;
  /** Placement on the product, e.g. "front", "back", "left chest". */
  placement: string;
  status: PrintFileStatus;
  /** Supplier SKU this variant maps to; empty when not mapped yet. */
  sku: string;
  /** Artwork origin evidence, e.g. "originálna grafika pre Psipediu, 2026-12-26". */
  artworkOrigin?: string;
  /** Licence / rights note for the artwork and any fonts or photos used. */
  licenseNote?: string;
  /** True once a person checked the artwork does not copy a third-party design. */
  rightsChecked?: boolean;
};

/** Below this longest side a print file is flagged as probably too small. */
export const MIN_PRINT_LONG_SIDE_PX = 1500;

export type PrintReadinessIssue =
  | "missing_file"
  | "file_not_verified"
  | "missing_dimensions"
  | "low_resolution"
  | "missing_placement"
  | "missing_sku"
  | "duplicate_sku"
  | "missing_artwork_origin"
  | "missing_license_evidence";

export type PrintVariantReadiness = {
  key: string;
  ready: boolean;
  issues: PrintReadinessIssue[];
};

export type PrintReadinessSummary = {
  total: number;
  ready: number;
  blocked: number;
  /** Whole percent of ready variants; null when there are no variants. */
  readyPercent: number | null;
  issueCounts: Record<PrintReadinessIssue, number>;
};

export function printVariantKey(
  supplier: ShopSupplier,
  productId: string,
  variantId: string,
): string {
  return supplier + ":" + productId + ":" + variantId;
}

function validDimension(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Assess every variant against the registry. A SKU is duplicate when the same
 * supplier + SKU (case-insensitive) is mapped to more than one variant.
 */
export function assessPrintReadiness(
  variants: readonly PrintVariantRef[],
  registry: Readonly<Record<string, PrintRegistryEntry>>,
): { variants: PrintVariantReadiness[]; summary: PrintReadinessSummary } {
  const skuOwners = new Map<string, number>();
  for (const variant of variants) {
    const sku = registry[variant.key]?.sku.trim().toLowerCase();
    if (!sku) continue;
    const mapKey = variant.supplier + ":" + sku;
    skuOwners.set(mapKey, (skuOwners.get(mapKey) ?? 0) + 1);
  }

  const issueCounts: Record<PrintReadinessIssue, number> = {
    missing_file: 0,
    file_not_verified: 0,
    missing_dimensions: 0,
    low_resolution: 0,
    missing_placement: 0,
    missing_sku: 0,
    duplicate_sku: 0,
    missing_artwork_origin: 0,
    missing_license_evidence: 0,
  };

  const assessed = variants.map((variant) => {
    const entry = registry[variant.key];
    const issues: PrintReadinessIssue[] = [];
    if (!entry || !entry.fileName.trim()) {
      issues.push("missing_file");
    } else {
      if (entry.status !== "verified") issues.push("file_not_verified");
      if (!validDimension(entry.widthPx) || !validDimension(entry.heightPx)) {
        issues.push("missing_dimensions");
      } else if (Math.max(entry.widthPx, entry.heightPx) < MIN_PRINT_LONG_SIDE_PX) {
        issues.push("low_resolution");
      }
      if (!entry.placement.trim()) issues.push("missing_placement");
      if (!entry.artworkOrigin?.trim()) issues.push("missing_artwork_origin");
      if (!entry.licenseNote?.trim() || entry.rightsChecked !== true) {
        issues.push("missing_license_evidence");
      }
    }
    const sku = entry?.sku.trim().toLowerCase() ?? "";
    if (!sku) {
      issues.push("missing_sku");
    } else if ((skuOwners.get(variant.supplier + ":" + sku) ?? 0) > 1) {
      issues.push("duplicate_sku");
    }
    for (const issue of issues) issueCounts[issue] += 1;
    return { key: variant.key, ready: issues.length === 0, issues };
  });

  const ready = assessed.filter((item) => item.ready).length;
  return {
    variants: assessed,
    summary: {
      total: assessed.length,
      ready,
      blocked: assessed.length - ready,
      readyPercent: assessed.length === 0 ? null : Math.round((ready / assessed.length) * 100),
      issueCounts,
    },
  };
}

/** Parse an untrusted registry (e.g. from localStorage); drops invalid rows. */
export function parsePrintRegistry(value: unknown): Record<string, PrintRegistryEntry> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const statuses: PrintFileStatus[] = ["missing", "draft", "ready", "verified"];
  const registry: Record<string, PrintRegistryEntry> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const text = (field: unknown) => (typeof field === "string" ? field.trim().slice(0, 200) : "");
    const dimension = (field: unknown) =>
      validDimension(field as number) ? (field as number) : null;
    registry[key.slice(0, 300)] = {
      fileName: text(row.fileName),
      widthPx: dimension(row.widthPx),
      heightPx: dimension(row.heightPx),
      placement: text(row.placement),
      status: statuses.includes(row.status as PrintFileStatus)
        ? (row.status as PrintFileStatus)
        : "missing",
      sku: text(row.sku),
      artworkOrigin: text(row.artworkOrigin),
      licenseNote: text(row.licenseNote),
      rightsChecked: row.rightsChecked === true,
    };
  }
  return registry;
}
