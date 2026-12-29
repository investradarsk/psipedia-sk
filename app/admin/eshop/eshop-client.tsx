"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintfulCatalogue } from "@/lib/printful-catalog";
import type { UsdEurReferenceRate } from "@/lib/printify-price";
import type { ShopShippingSettings } from "@/lib/private-shop-shipping";
import { AdminShopCatalogWorkspace } from "@/components/admin-shop-catalog-workspace";
import { AdminShopShipping } from "@/components/admin-shop-shipping";
import { AdminPrintifyCatalog } from "@/components/admin-printify-catalog";
import { AdminShopMargins } from "@/components/admin-shop-margins";
import { AdminShopPrintReadiness } from "@/components/admin-shop-print-readiness";
import { AdminShopLaunchReadiness } from "@/components/admin-shop-launch-readiness";
import { AdminShopFirstProducts } from "@/components/admin-shop-first-products";
import { AdminShopEmailTemplates } from "@/components/admin-shop-email-templates";
import { AdminShopAnalytics } from "@/components/admin-shop-analytics";
import { AdminShopReviews } from "@/components/admin-shop-reviews";
import { AdminShopVouchers } from "@/components/admin-shop-vouchers";
import { AdminShopComplaints } from "@/components/admin-shop-complaints";
import { AdminShopOrderLifecycle } from "@/components/admin-shop-order-lifecycle";
import { AdminShopSharePreview } from "@/components/admin-shop-share-preview";
import { AdminShopLaunchNotice } from "@/components/admin-shop-launch-notice";
import { SHOP_ADMIN_PANEL_GROUPS } from "@/lib/shop-admin-navigation";
import styles from "./eshop-admin.module.css";
type Preview = {
  products: ShopPreviewProduct[];
  complete: boolean;
  staleSuppliers: string[];
  observedAt: number;
};
type Diagnostics = {
  catalogue: PrintifyCatalogue;
  printful: PrintfulCatalogue;
  reference: UsdEurReferenceRate | null;
  shipping: ShopShippingSettings;
};
const endpoint = "/api/admin/eshop/workspace-data";
async function getData<T>(view: "preview" | "diagnostics", signal?: AbortSignal): Promise<T> {
  const response = await fetch(endpoint + "?view=" + view, {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  if (!response.ok) throw Error("Server momentálne nedokáže načítať údaje.");
  return (await response.json()) as T;
}
function DiagnosticsDetails({
  id,
  summary,
  children,
}: {
  id: string;
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details id={id} className={styles.details} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.summary}>{summary}</summary>
      {open ? children : null}
    </details>
  );
}
/** The authenticated route itself never fetches a supplier feed or serializes its
 * catalogue. Heavy read-only diagnostics run only after an operator requests them. */
export function AdminShopDeferredWorkspace({ publicGateOpen }: { publicGateOpen: boolean }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState("");
  const diagnosticRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    getData<Preview>("preview", request.signal)
      .then((result) => {
        if (!request.signal.aborted) {
          if (!Array.isArray(result.products) || !Array.isArray(result.staleSuppliers))
            throw Error("Neplatný katalóg.");
          setPreview(result);
          setError("");
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setError("Katalóg sa nepodarilo načítať. Skúste znova.");
      });
    return () => request.abort();
  }, [refresh]);
  useEffect(() => () => diagnosticRequest.current?.abort(), []);
  async function loadDiagnostics() {
    if (diagnosticRequest.current) return;
    const controller = new AbortController();
    diagnosticRequest.current = controller;
    setDiagnosticsLoading(true);
    setDiagnosticsError("");
    try {
      const data = await getData<Diagnostics>("diagnostics", controller.signal);
      if (!controller.signal.aborted) setDiagnostics(data);
    } catch {
      if (!controller.signal.aborted)
        setDiagnosticsError(
          "Interné údaje sa nepodarilo načítať. Náhľad obchodu zostáva dostupný.",
        );
    } finally {
      if (diagnosticRequest.current === controller) {
        diagnosticRequest.current = null;
        if (!controller.signal.aborted) setDiagnosticsLoading(false);
      }
    }
  }
  if (!preview)
    return (
      <section className={styles.status} aria-live="polite">
        <strong>Neverejný e-shop</strong>
        <p>{error || "Načítavam katalóg produktov…"}</p>
        {error && (
          <button
            type="button"
            onClick={() => {
              setError("");
              setRefresh((x) => x + 1);
            }}
          >
            Skúsiť znova
          </button>
        )}
        <Link href="/admin">Späť do Adminu</Link>
      </section>
    );
  const { products, staleSuppliers } = preview;
  const catalogue = diagnostics?.catalogue;
  const printful = diagnostics?.printful;
  const shipping = diagnostics?.shipping;
  const reference = diagnostics?.reference;
  const templateStatus = printful?.templates.status;
  const storeStatus = printful?.store.status;
  const templateHttp =
    printful?.templates.status === "connected" ? undefined : printful?.templates.httpStatus;
  const storeHttp = printful?.store.status === "connected" ? undefined : printful?.store.httpStatus;
  const diagnosticControl = (child: ReactNode) =>
    diagnostics ? (
      child
    ) : (
      <div className={styles.status}>
        <p>{diagnosticsError || "Interné údaje dodávateľa načítame iba na vyžiadanie."}</p>
        <button type="button" disabled={diagnosticsLoading} onClick={() => void loadDiagnostics()}>
          {diagnosticsLoading ? "Načítavam interné údaje…" : "Načítať interné údaje"}
        </button>
      </div>
    );
  const supplierNavigation = (
    <nav className={styles.nav} aria-label="Obsah správy e-shopu">
      <h2>Obsah správy e-shopu</h2>
      <p className={styles.navDescription}>
        Panely sú zoskupené podľa témy. Vyberte položku, panel sa rovno otvorí.
      </p>
      <div className={styles.navGroups}>
        {SHOP_ADMIN_PANEL_GROUPS.map((group) => (
          <section key={group.title} className={styles.navGroup}>
            <h3>{group.title}</h3>
            <ul>
              {group.panels.map((panel) => (
                <li key={panel.id}>
                  <a href={`#${panel.id}`} title={panel.description}>
                    {panel.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
  const supplierTools = (
    <>
      <details id="eshop-zdielanie" className={styles.details}>
        <summary className={styles.summary}>Zdieľať neverejný náhľad e-shopu</summary>
        <AdminShopSharePreview />
      </details>
      <details id="eshop-pripravenost" className={styles.details} open>
        <summary className={styles.summary}>Pripravenosť spustenia (prehľad)</summary>
        {diagnosticControl(
          catalogue && printful && shipping ? (
            <AdminShopLaunchReadiness
              catalogue={catalogue}
              printful={printful}
              shipping={shipping}
              publicGateOpen={publicGateOpen}
            />
          ) : null,
        )}
      </details>
      <details id="eshop-prve-produkty" className={styles.details}>
        <summary className={styles.summary}>Návrh prvých produktov (Printify + Printful)</summary>
        <AdminShopFirstProducts />
      </details>
      <details id="eshop-emaily" className={styles.details}>
        <summary className={styles.summary}>Šablóny e-mailov (náhľad, nič sa neodosiela)</summary>
        <AdminShopEmailTemplates />
      </details>
      <details id="eshop-analytika" className={styles.details}>
        <summary className={styles.summary}>
          Analytika obchodu (návrh, meranie nie je zapnuté)
        </summary>
        <AdminShopAnalytics />
      </details>
      <details id="eshop-recenzie" className={styles.details}>
        <summary className={styles.summary}>Recenzie produktov (moderovanie — návrh)</summary>
        <AdminShopReviews />
      </details>
      <details id="eshop-poukazy" className={styles.details}>
        <summary className={styles.summary}>Darčekové poukazy a akcie (návrh)</summary>
        <AdminShopVouchers />
      </details>
      <details id="eshop-zivotny-cyklus" className={styles.details}>
        <summary className={styles.summary}>Životný cyklus objednávky (návrh)</summary>
        <AdminShopOrderLifecycle />
      </details>
      <details id="eshop-reklamacie" className={styles.details}>
        <summary className={styles.summary}>Sledovanie zásielok a reklamácie (návrh)</summary>
        <AdminShopComplaints />
      </details>
      <details id="eshop-oznamenie" className={styles.details}>
        <summary className={styles.summary}>Oznámenie o spustení a sociálne texty (návrh)</summary>
        <AdminShopLaunchNotice />
      </details>
      <details id="eshop-doprava-naklady" className={styles.details}>
        <summary className={styles.summary}>Doprava a náklady dodávateľov</summary>
        <AdminShopShipping />
      </details>
      <aside id="eshop-printful" className={styles.status} aria-label="Stav dodávateľa Printful">
        <strong>Printful – iba na čítanie</strong>
        {diagnosticControl(
          printful ? (
            <>
              <p>
                {printful.templates.status === "connected"
                  ? `Šablóny: ${printful.templates.products.length} živých produktov`
                  : `Šablóny: ${templateStatus === "unconfigured" ? "prepojenie ešte nenastavené – uložené šablóny" : templateStatus === "unauthorized" ? "prístup odmietnutý – uložené šablóny" : "živé údaje nedostupné – uložené šablóny"}${templateHttp ? ` (HTTP ${templateHttp})` : ""}`}
              </p>
              {storeStatus !== "unconfigured" && (
                <p>
                  {printful.store.status === "connected"
                    ? `Predajný kanál: ${printful.store.products.length} produktov`
                    : `Predajný kanál: údaje nedostupné alebo neúplné${storeHttp ? ` (HTTP ${storeHttp})` : ""}`}
                </p>
              )}
              {((printful.templates.status === "connected" &&
                printful.templates.variantsIncomplete) ||
                (printful.store.status === "connected" && printful.store.variantsIncomplete)) && (
                <p>Niektoré varianty ešte nemajú overený popis alebo dostupnosť.</p>
              )}
            </>
          ) : null,
        )}
      </aside>
      <DiagnosticsDetails id="eshop-marze" summary="Marže a cenotvorba (interné)">
        {diagnosticControl(
          catalogue ? <AdminShopMargins catalogue={catalogue} reference={reference} /> : null,
        )}
      </DiagnosticsDetails>
      <DiagnosticsDetails id="eshop-tlac-sku" summary="Tlačové podklady a párovanie SKU (interné)">
        {diagnosticControl(
          catalogue && printful ? (
            <AdminShopPrintReadiness catalogue={catalogue} printful={printful} />
          ) : null,
        )}
      </DiagnosticsDetails>
      <DiagnosticsDetails
        id="eshop-printify"
        summary="Interné údaje dodávateľa Printify (náklady, varianty a dostupnosť)"
      >
        {diagnosticControl(
          catalogue ? <AdminPrintifyCatalog catalogue={catalogue} reference={reference} /> : null,
        )}
      </DiagnosticsDetails>
    </>
  );
  return (
    <AdminShopCatalogWorkspace
      products={products}
      supplierNavigation={supplierNavigation}
      supplierTools={supplierTools}
      supplierWarning={
        staleSuppliers.length
          ? "Dodávateľ nie je momentálne dostupný. Náhľad zobrazuje posledný overený katalóg; predajné údaje a uloženie úprav sa overujú samostatne."
          : !preview.complete
            ? "Dodávateľské údaje sú neúplné. Náhľad zobrazuje dostupné položky; zmeny sa overujú samostatne."
            : undefined
      }
    />
  );
}
