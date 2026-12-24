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
import { initialShopShippingSettings } from "@/lib/private-shop-shipping";
import { readShopShippingSettings } from "@/lib/shop-shipping-settings-store";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  const { products, catalogue, reference, printful } = await readPrivateSupplierProducts();
  const shipping = await readShopShippingSettings().catch(() => initialShopShippingSettings());
  const templateStatus = printful.templates.status;
  const storeStatus = printful.store.status;
  const supplierTools = (
    <>
      <details open>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Pripravenosť spustenia (prehľad)
        </summary>
        <AdminShopLaunchReadiness
          catalogue={catalogue}
          printful={printful}
          shipping={shipping}
          publicGateOpen={isPublicShopGateOpen()}
        />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Návrh prvých produktov (Printify + Printful)
        </summary>
        <AdminShopFirstProducts />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Šablóny e-mailov (náhľad, nič sa neodosiela)
        </summary>
        <AdminShopEmailTemplates />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Analytika obchodu (návrh, meranie nie je zapnuté)
        </summary>
        <AdminShopAnalytics />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Recenzie produktov (moderovanie — návrh)
        </summary>
        <AdminShopReviews />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Darčekové poukazy a akcie (návrh)
        </summary>
        <AdminShopVouchers />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Sledovanie zásielok a reklamácie (návrh)
        </summary>
        <AdminShopComplaints />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Doprava a náklady dodávateľov
        </summary>
        <AdminShopShipping />
      </details>
      <aside
        aria-label="Stav dodávateľa Printful"
        style={{ padding: 16, background: "#edf3e9", color: "#174d3a" }}
      >
        <strong>Printful – iba na čítanie</strong>
        <p>
          {printful.templates.status === "connected"
            ? `Šablóny: ${printful.templates.products.length} živých produktov`
            : `Šablóny: ${templateStatus === "unconfigured" ? "prepojenie ešte nenastavené – uložené šablóny" : templateStatus === "unauthorized" ? "prístup odmietnutý – uložené šablóny" : "živé údaje nedostupné – uložené šablóny"}`}
        </p>
        {storeStatus !== "unconfigured" && (
          <p>
            {printful.store.status === "connected"
              ? `Predajný kanál: ${printful.store.products.length} produktov`
              : "Predajný kanál: údaje nedostupné alebo neúplné"}
          </p>
        )}
        {((printful.templates.status === "connected" && printful.templates.variantsIncomplete) ||
          (printful.store.status === "connected" && printful.store.variantsIncomplete)) && (
          <p>Niektoré varianty ešte nemajú overený popis alebo dostupnosť.</p>
        )}
      </aside>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Marže a cenotvorba (interné)
        </summary>
        <AdminShopMargins catalogue={catalogue} reference={reference} />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Tlačové podklady a párovanie SKU (interné)
        </summary>
        <AdminShopPrintReadiness catalogue={catalogue} printful={printful} />
      </details>
      <details>
        <summary
          style={{
            padding: 16,
            cursor: "pointer",
            background: "#edf3e9",
            color: "#174d3a",
            fontWeight: 700,
          }}
        >
          Interné údaje dodávateľa Printify (náklady, varianty a dostupnosť)
        </summary>
        <AdminPrintifyCatalog catalogue={catalogue} reference={reference} />
      </details>
    </>
  );
  return <AdminShopCatalogWorkspace products={products} supplierTools={supplierTools} />;
}
