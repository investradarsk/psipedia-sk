"use client";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintfulCatalogue } from "@/lib/printful-catalog";
import {
  assessPrintReadiness,
  parsePrintRegistry,
  printVariantKey,
  MIN_PRINT_LONG_SIDE_PX,
  type PrintFileStatus,
  type PrintReadinessIssue,
  type PrintRegistryEntry,
  type PrintVariantRef,
} from "@/lib/shop-print-readiness";
import styles from "./admin-shop-print-readiness.module.css";

const STORAGE_KEY = "psipedia-shop-print-registry-v1";

const STATUS_LABEL: Record<PrintFileStatus, string> = {
  missing: "Chýba",
  draft: "Návrh",
  ready: "Pripravený",
  verified: "Overený",
};

const ISSUE_LABEL: Record<PrintReadinessIssue, string> = {
  missing_file: "chýba tlačový súbor",
  file_not_verified: "súbor nie je overený",
  missing_dimensions: "chýbajú rozmery",
  low_resolution: "nízke rozlíšenie",
  missing_placement: "chýba umiestnenie",
  missing_sku: "chýba SKU",
  duplicate_sku: "duplicitné SKU",
  missing_artwork_origin: "chýba pôvod grafiky",
  missing_license_evidence: "chýba licencia / kontrola práv",
};

const EMPTY_ENTRY: PrintRegistryEntry = {
  fileName: "",
  widthPx: null,
  heightPx: null,
  placement: "",
  status: "missing",
  sku: "",
  artworkOrigin: "",
  licenseNote: "",
  rightsChecked: false,
};

let storedRegistryCache: Record<string, PrintRegistryEntry> | null = null;

function readStoredRegistry(): Record<string, PrintRegistryEntry> {
  if (storedRegistryCache) return storedRegistryCache;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    storedRegistryCache = raw ? parsePrintRegistry(JSON.parse(raw)) : {};
  } catch {
    // A broken local registry must never block the admin page.
    storedRegistryCache = {};
  }
  return storedRegistryCache;
}

const EMPTY_REGISTRY: Record<string, PrintRegistryEntry> = {};

function collectVariants(
  catalogue: PrintifyCatalogue,
  printful: PrintfulCatalogue,
): PrintVariantRef[] {
  const variants: PrintVariantRef[] = [];
  if (catalogue.status === "connected") {
    for (const product of catalogue.products) {
      for (const variant of product.variants) {
        if (!variant.enabled) continue;
        variants.push({
          key: printVariantKey("printify", product.id, String(variant.id)),
          supplier: "printify",
          productTitle: product.title,
          variantTitle: variant.title,
        });
      }
    }
  }
  for (const feed of [printful.templates, printful.store]) {
    if (feed.status !== "connected") continue;
    for (const product of feed.products) {
      for (const variant of product.variants) {
        variants.push({
          key: printVariantKey("printful", product.id, variant.id),
          supplier: "printful",
          productTitle: product.title,
          variantTitle: variant.label,
        });
      }
    }
  }
  return variants;
}

/**
 * Private print-file registry and supplier-SKU pairing. Entries live only in
 * this browser (localStorage) until a reviewed server store exists; nothing
 * is uploaded to Printify/Printful and no price changes.
 */
export function AdminShopPrintReadiness({
  catalogue,
  printful,
}: {
  catalogue: PrintifyCatalogue;
  printful: PrintfulCatalogue;
}) {
  const variants = useMemo(() => collectVariants(catalogue, printful), [catalogue, printful]);
  const storedRegistry = useSyncExternalStore(
    () => () => {},
    readStoredRegistry,
    () => EMPTY_REGISTRY,
  );
  const [edits, setEdits] = useState<Record<string, PrintRegistryEntry> | null>(null);
  const registry = edits ?? storedRegistry;

  function update(key: string, patch: Partial<PrintRegistryEntry>) {
    const next = {
      ...registry,
      [key]: { ...(registry[key] ?? EMPTY_ENTRY), ...patch },
    };
    setEdits(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep editing in memory when storage is unavailable.
    }
  }

  const { variants: assessed, summary } = assessPrintReadiness(variants, registry);
  const issuesByKey = new Map(assessed.map((item) => [item.key, item]));

  if (!variants.length) {
    return (
      <section className={styles.panel} aria-label="Tlačové podklady a párovanie SKU">
        <p>
          Varianty sa zobrazia po prepojení Printify alebo Printful katalógu. Evidencia tlačových
          súborov a SKU je zatiaľ prázdna.
        </p>
      </section>
    );
  }

  return (
    <section className={styles.panel} aria-label="Tlačové podklady a párovanie SKU">
      <p>
        Interná evidencia: tlačový súbor, rozmery, umiestnenie, stav, SKU dodávateľa, pôvod grafiky
        a licencia pre každý variant. Ukladá sa len v tomto prehliadači, nič sa nenahráva k
        dodávateľom. Variant je pripravený na spustenie, keď je súbor overený (dlhšia strana aspoň{" "}
        {MIN_PRINT_LONG_SIDE_PX.toLocaleString("sk-SK")} px), SKU je spárované práve raz a pôvod aj
        práva ku grafike sú skontrolované.
      </p>
      <p>
        Pripravenosť na spustenie:{" "}
        <strong>
          {summary.ready} z {summary.total} variantov
          {summary.readyPercent === null ? "" : ` (${summary.readyPercent} %)`}
        </strong>{" "}
        · blokovaných {summary.blocked} · chýba súbor {summary.issueCounts.missing_file} · chýba SKU{" "}
        {summary.issueCounts.missing_sku} · duplicitné SKU {summary.issueCounts.duplicate_sku}
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Dodávateľ</th>
              <th>Produkt / variant</th>
              <th>Tlačový súbor</th>
              <th>Šírka px</th>
              <th>Výška px</th>
              <th>Umiestnenie</th>
              <th>Stav súboru</th>
              <th>SKU dodávateľa</th>
              <th>Pôvod grafiky</th>
              <th>Licencia / práva</th>
              <th>Práva skontrolované</th>
              <th>Pripravenosť</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((variant) => {
              const entry = registry[variant.key] ?? EMPTY_ENTRY;
              const readiness = issuesByKey.get(variant.key);
              const label = `${variant.productTitle} – ${variant.variantTitle}`;
              return (
                <tr key={variant.key} data-ready={readiness?.ready ? "yes" : "no"}>
                  <td>{variant.supplier === "printify" ? "Printify" : "Printful"}</td>
                  <td>
                    {variant.productTitle}
                    <br />
                    <span className={styles.muted}>{variant.variantTitle}</span>
                  </td>
                  <td>
                    <input
                      aria-label={`Tlačový súbor pre ${label}`}
                      value={entry.fileName}
                      placeholder="motif-front.png"
                      onChange={(event) => update(variant.key, { fileName: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Šírka v px pre ${label}`}
                      inputMode="numeric"
                      value={entry.widthPx ?? ""}
                      onChange={(event) =>
                        update(variant.key, {
                          widthPx: event.target.value ? Number(event.target.value) || null : null,
                        })
                      }
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Výška v px pre ${label}`}
                      inputMode="numeric"
                      value={entry.heightPx ?? ""}
                      onChange={(event) =>
                        update(variant.key, {
                          heightPx: event.target.value ? Number(event.target.value) || null : null,
                        })
                      }
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Umiestnenie pre ${label}`}
                      value={entry.placement}
                      placeholder="front"
                      onChange={(event) => update(variant.key, { placement: event.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={`Stav súboru pre ${label}`}
                      value={entry.status}
                      onChange={(event) =>
                        update(variant.key, { status: event.target.value as PrintFileStatus })
                      }
                    >
                      {(Object.keys(STATUS_LABEL) as PrintFileStatus[]).map((status) => (
                        <option key={status} value={status}>
                          {STATUS_LABEL[status]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`SKU dodávateľa pre ${label}`}
                      value={entry.sku}
                      placeholder="SKU"
                      onChange={(event) => update(variant.key, { sku: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Pôvod grafiky pre ${label}`}
                      value={entry.artworkOrigin ?? ""}
                      placeholder="Originálna grafika pre Psipediu"
                      onChange={(event) =>
                        update(variant.key, { artworkOrigin: event.target.value })
                      }
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Licencia grafiky pre ${label}`}
                      value={entry.licenseNote ?? ""}
                      placeholder="Vlastná tvorba, bez cudzích prvkov"
                      onChange={(event) => update(variant.key, { licenseNote: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Práva ku grafike skontrolované pre ${label}`}
                      checked={entry.rightsChecked === true}
                      onChange={(event) =>
                        update(variant.key, { rightsChecked: event.target.checked })
                      }
                    />
                  </td>
                  <td>
                    {readiness?.ready ? (
                      <span className={styles.ready}>Pripravený</span>
                    ) : (
                      <span className={styles.blocked}>
                        {readiness?.issues.map((issue) => ISSUE_LABEL[issue]).join(", ")}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
