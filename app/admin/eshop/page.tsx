import { requireAdminPageUser } from "@/lib/admin-auth";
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
import { initialShopShippingSettings } from "@/lib/private-shop-shipping";
import { readShopShippingSettings } from "@/lib/shop-shipping-settings-store";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
import { SHOP_ADMIN_PANEL_GROUPS } from "@/lib/shop-admin-navigation";
import styles from "./eshop-admin.module.css";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  const { products, catalogue, reference, printful, staleSuppliers } = await readPrivateSupplierProducts();
  const shipping = await readShopShippingSettings().catch(() => initialShopShippingSettings());
  const templateStatus = printful.templates.status;
  const storeStatus = printful.store.status;
  const templateHttp =
    printful.templates.status === "connected" ? undefined : printful.templates.httpStatus;
  const storeHttp = printful.store.status === "connected" ? undefined : printful.store.httpStatus;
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
        <AdminShopLaunchReadiness
          catalogue={catalogue}
          printful={printful}
          shipping={shipping}
          publicGateOpen={isPublicShopGateOpen()}
        />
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
        {((printful.templates.status === "connected" && printful.templates.variantsIncomplete) ||
          (printful.store.status === "connected" && printful.store.variantsIncomplete)) && (
          <p>Niektoré varianty ešte nemajú overený popis alebo dostupnosť.</p>
        )}
      </aside>
      <details id="eshop-marze" className={styles.details}>
        <summary className={styles.summary}>Marže a cenotvorba (interné)</summary>
        <AdminShopMargins catalogue={catalogue} reference={reference} />
      </details>
      <details id="eshop-tlac-sku" className={styles.details}>
        <summary className={styles.summary}>Tlačové podklady a párovanie SKU (interné)</summary>
        <AdminShopPrintReadiness catalogue={catalogue} printful={printful} />
      </details>
      <details id="eshop-printify" className={styles.details}>
        <summary className={styles.summary}>
          Interné údaje dodávateľa Printify (náklady, varianty a dostupnosť)
        </summary>
        <AdminPrintifyCatalog catalogue={catalogue} reference={reference} />
      </details>
    </>
  );
  return (
    <AdminShopCatalogWorkspace
      products={products}
      supplierNavigation={supplierNavigation}
      supplierTools={supplierTools}
      supplierWarning={staleSuppliers.length ? "Dodávateľ nie je momentálne dostupný. Náhľad zobrazuje posledný overený katalóg; predajné údaje a uloženie úprav sa overujú samostatne." : undefined}
    />
  );
}
