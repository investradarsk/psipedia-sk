"use client";
import { useMemo, useState } from "react";
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintifyShippingEstimates } from "@/lib/printify-shipping";
import { printifyPriceWithEstimate, type UsdEurReferenceRate } from "@/lib/printify-price";
import {
  computeShopMargin,
  filterShopMarginRows,
  sortShopMarginRows,
  summarizeShopMargins,
  LOW_MARGIN_PERCENT,
  SHOP_MARGIN_PAGE_SIZE,
  type ShopMarginFilter,
  type ShopMarginSort,
} from "@/lib/shop-margin";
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
  const [filter, setFilter] = useState<ShopMarginFilter>("all");
  const [stock,setStock]=useState("all");
  const [sort, setSort] = useState<ShopMarginSort>("worst");
  const [adjustment,setAdjustment]=useState(0);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(SHOP_MARGIN_PAGE_SIZE);

  const rows = useMemo(() => {
    if (catalogue.status !== "connected") return [];
    const shippingByVariant = new Map<string, { cents: number; currency: string }>();
    if (shipping) {
      for (const product of shipping.products) {
        for (const variant of product.variants) {
          shippingByVariant.set(product.productId + ":" + variant.variantId, {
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
          const ship = shippingByVariant.get(product.id + ":" + variant.id);
          const shippingCents =
            ship && catalogue.currency && ship.currency === catalogue.currency ? ship.cents : null;
          return {
            key: product.id + ":" + variant.id,
            product: product.title,
            variant: variant.title,
            available: variant.available,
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
  const visibleRows = sortShopMarginRows(filterShopMarginRows(rows.filter(r=>stock==="all" || String(r.available)===stock), filter, query), sort);
  const simulated = visibleRows.map(row=>{
    const saleCents=row.saleCents==null?null:Math.round(row.saleCents*(100+adjustment)/100);
    return {saleCents, ...computeShopMargin({saleCents,productionCostCents:row.costCents,shippingCents:row.shippingCents})};
  });
  const forecast=summarizeShopMargins(simulated);
  const shownRows = visibleRows.slice(0, visibleCount);

  function resetVisible() {
    setVisibleCount(SHOP_MARGIN_PAGE_SIZE);
  }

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
      <div className={styles.tools}>
        <label>
          Hľadať produkt alebo variant
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              resetVisible();
            }}
            placeholder="napr. labrador, mikina, XL"
          />
        </label>
        <label>
          Stav marže
          <select
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value as ShopMarginFilter);
              resetVisible();
            }}
          >
            <option value="all">Všetky varianty</option>
            <option value="problems">Len problémy (záporná, nízka, neznáma)</option>
            <option value="negative">Záporná marža</option>
            <option value="low">Nízka marža</option>
            <option value="unknown">Neznáma marža</option>
            <option value="ok">V poriadku</option>
          </select>
        </label>
        <label>Dostupnosť v katalógu
          <select value={stock} onChange={event=>{setStock(event.target.value);resetVisible()}}>
            <option value="all">Všetky stavy</option>
            <option value="true">Dostupné</option>
            <option value="false">Nedostupné</option>
            <option value="null">Neoverené</option>
          </select>
        </label>
        <label>
          Triedenie
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as ShopMarginSort);
              resetVisible();
            }}
          >
            <option value="worst">Najhoršia marža prvá</option>
            <option value="best">Najlepšia marža prvá</option>
            <option value="product">Podľa produktu</option>
          </select>
        </label>
      </div>
      <details>
        <summary>Simulovať hromadnú zmenu cien alebo zľavu</summary>
        <label>Zmena ceny filtrovaných variantov · {adjustment} %
          <input type="range" min={-50} max={50} step={1} value={adjustment}
            onChange={event=>setAdjustment(event.target.valueAsNumber)} />
        </label>
        <button type="button" className={styles.button} onClick={()=>setAdjustment(0)}>Obnoviť pôvodné ceny</button>
        <p role="status">Po zmene · stratové {forecast.negative} z {forecast.total} · nízka marža {forecast.low} · neznáma {forecast.unknown} · bez sadzby dopravy {simulated.filter(x=>!x.includesShipping).length}</p>
        <p>Ide o modelový výpočet pred ďalšími poplatkami a daňami. Ceny sa neukladajú.</p>
      </details>
      <p role="status">
        Zobrazených {shownRows.length} z {visibleRows.length} variantov
        {visibleRows.length !== rows.length ? " (po filtri z " + rows.length + ")" : ""}.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Produkt</th>
              <th>Variant</th>
              <th>Dostupnosť</th>
              <th>Predajná cena</th>
              <th>Výrobná cena</th>
              <th>Doprava SK</th>
              <th>Marža</th>
              <th>Marža %</th>
              <th>Stav</th>
              {adjustment!==0 && <th>Skúšobná cena a marža</th>}
            </tr>
          </thead>
          <tbody>
            {shownRows.map((row,i) => (
              <tr key={row.key} data-status={row.margin.status}>
                <td>{row.product}</td>
                <td>{row.variant}</td>
                <td>{row.available===true?"Dostupné":row.available===false?"Nedostupné":"Neoverené"}</td>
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
                {adjustment!==0 && <td>
                  {printifyPriceWithEstimate(simulated[i].saleCents,currency,reference)} · {STATUS_LABEL[simulated[i].status]}
                  {simulated[i].marginPercent!==null && " ("+simulated[i].marginPercent+" %)"}
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>V Printify katalógu zatiaľ nie sú povolené varianty.</p>}
      {rows.length > 0 && !visibleRows.length && (
        <p>Žiadny variant nezodpovedá hľadaniu a filtru.</p>
      )}
      {visibleRows.length > shownRows.length && (
        <button
          type="button"
          className={styles.button}
          onClick={() => setVisibleCount((count) => count + SHOP_MARGIN_PAGE_SIZE)}
        >
          Zobraziť ďalšie (zostáva {visibleRows.length - shownRows.length})
        </button>
      )}
    </section>
  );
}
