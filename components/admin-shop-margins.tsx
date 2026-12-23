"use client";
import { useMemo, useState } from "react";
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintifyShippingEstimates } from "@/lib/printify-shipping";
import { printifyPriceWithEstimate, type UsdEurReferenceRate } from "@/lib/printify-price";
import { computeShopMargin, summarizeShopMargins, LOW_MARGIN_PERCENT } from "@/lib/shop-margin";
import styles from "./admin-shop-margins.module.css";

const STATUS_LABEL = {
  ok: "V poriadku",
  low: "Nízka marža",
  negative: "Záporná marža",
  unknown: "Neznáma",
} as const;

/**
 * Private pricing overview: supplier production cost (+ optional SK shipping
 * estimate) against the Printify sale price. Read-only; it never changes a
 * public or supplier price.
 */
export function AdminShopMargins({
  catalogue,
  reference = null,
}: {
  catalogue: PrintifyCatalogue;
  reference?: UsdEurReferenceRate | null;
}) {
  const [shipping, setShipping] = useState<PrintifyShippingEstimates | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (catalogue.status !== "connected") return [];
    const shippingByVariant = new Map<string, { cents: number; currency: string }>();
    if (shipping) {
      for (const product of shipping.products) {
        for (const variant of product.variants) {
          shippingByVariant.set(variant.variantId, {
            cents: variant.firstItem.minorUnits,
            currency: variant.firstItem.currency,
          });
        }
      }
    }
    return catalogue.products.flatMap((product) =>
      product.variants
        .filter((variant) => variant.enabled)
        .map((variant) => {
          const ship = shippingByVariant.get(String(variant.id));
          const shippingCents =
            ship && catalogue.currency && ship.currency === catalogue.currency ? ship.cents : null;
          return {
            key: product.id + ":" + variant.id,
            product: product.title,
            variant: variant.title,
            saleCents: variant.priceCents,
            costCents: variant.costCents,
            shippingCents,
            margin: computeShopMargin({
              saleCents: variant.priceCents,
              productionCostCents: variant.costCents,
              shippingCents,
            }),
          };
        }),
    );
  }, [catalogue, shipping]);

  if (catalogue.status !== "connected") {
    return (
      <section className={styles.panel} aria-label="Marže a cenotvorba">
        <p>Marže sa zobrazia po prepojení Printify katalógu (predajná a výrobná cena variantov).</p>
      </section>
    );
  }

  const summary = summarizeShopMargins(rows.map((row) => row.margin));
  const currency = catalogue.currency;

  async function loadShipping() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/eshop/shipping", { cache: "no-store" });
      if (!response.ok) throw new Error("shipping");
      setShipping((await response.json()) as PrintifyShippingEstimates);
    } catch {
      setError("Dopravu sa nepodarilo načítať. Marže nižšie sú bez dopravy.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.panel} aria-label="Marže a cenotvorba">
      <p>
        Interný prehľad: predajná cena v Printify mínus výrobná cena
        {shipping ? " a odhad dopravy na Slovensko (prvý kus)" : " (bez dopravy)"}. Nič tu nemení
        verejné ani dodávateľské ceny. Nízka marža je pod {LOW_MARGIN_PERCENT} % z predajnej ceny.
      </p>
      <p>
        Variantov: {summary.total} · v poriadku {summary.ok} · nízka marža {summary.low} · záporná{" "}
        {summary.negative} · neznáma {summary.unknown}
      </p>
      {!shipping && (
        <button type="button" className={styles.button} onClick={loadShipping} disabled={loading}>
          {loading ? "Načítavam dopravu…" : "Započítať dopravu na Slovensko"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {shipping && shipping.status !== "connected" && (
        <p>
          Doprava je dostupná len čiastočne alebo vôbec ({shipping.status}); varianty bez sadzby
          majú maržu bez dopravy.
        </p>
      )}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Produkt</th>
              <th>Variant</th>
              <th>Predajná cena</th>
              <th>Výrobná cena</th>
              <th>Doprava SK</th>
              <th>Marža</th>
              <th>Marža %</th>
              <th>Stav</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} data-status={row.margin.status}>
                <td>{row.product}</td>
                <td>{row.variant}</td>
                <td>{printifyPriceWithEstimate(row.saleCents, currency, reference)}</td>
                <td>{printifyPriceWithEstimate(row.costCents, currency, reference)}</td>
                <td>
                  {row.shippingCents === null
                    ? "—"
                    : printifyPriceWithEstimate(row.shippingCents, currency, reference)}
                </td>
                <td>
                  {row.margin.marginCents === null
                    ? "Neznáma"
                    : printifyPriceWithEstimate(row.margin.marginCents, currency, reference)}
                </td>
                <td>
                  {row.margin.marginPercent === null
                    ? "—"
                    : row.margin.marginPercent.toLocaleString("sk-SK") + " %"}
                </td>
                <td>
                  <span className={styles.badge} data-status={row.margin.status}>
                    {STATUS_LABEL[row.margin.status]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>V Printify katalógu zatiaľ nie sú povolené varianty.</p>}
    </section>
  );
}
