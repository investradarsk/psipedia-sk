import { requireAdminPageUser } from "@/lib/admin-auth";
import { AdminShopCatalogWorkspace } from "@/components/admin-shop-catalog-workspace";
import { AdminShopShipping } from "@/components/admin-shop-shipping";
import { AdminPrintifyCatalog } from "@/components/admin-printify-catalog";
import { AdminShopMargins } from "@/components/admin-shop-margins";
import { AdminShopPrintReadiness } from "@/components/admin-shop-print-readiness";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  const {products,catalogue,reference,printful}=await readPrivateSupplierProducts();
  const templateStatus=printful.templates.status;
  const storeStatus=printful.store.status;
  const supplierTools=<>
    <details>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Doprava a náklady dodávateľov</summary>
      <AdminShopShipping />
    </details>
    <aside aria-label="Stav dodávateľa Printful" style={{padding:16,background:"#edf3e9",color:"#174d3a"}}>
      <strong>Printful – iba na čítanie</strong>
      <p>{printful.templates.status==="connected"?`Šablóny: ${printful.templates.products.length} živých produktov`:`Šablóny: ${templateStatus==="unconfigured"?"prepojenie ešte nenastavené – uložené šablóny":templateStatus==="unauthorized"?"prístup odmietnutý – uložené šablóny":"živé údaje nedostupné – uložené šablóny"}`}</p>
      {storeStatus!=="unconfigured"&&<p>{printful.store.status==="connected"?`Predajný kanál: ${printful.store.products.length} produktov`:"Predajný kanál: údaje nedostupné alebo neúplné"}</p>}
      {((printful.templates.status==="connected"&&printful.templates.variantsIncomplete)||(printful.store.status==="connected"&&printful.store.variantsIncomplete))&&<p>Niektoré varianty ešte nemajú overený popis alebo dostupnosť.</p>}
    </aside>
    <details>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Marže a cenotvorba (interné)</summary>
      <AdminShopMargins catalogue={catalogue} reference={reference} />
    </details>
    <details>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Tlačové podklady a párovanie SKU (interné)</summary>
      <AdminShopPrintReadiness catalogue={catalogue} printful={printful} />
    </details>
    <details>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Interné údaje dodávateľa Printify (náklady, varianty a dostupnosť)</summary>
      <AdminPrintifyCatalog catalogue={catalogue} reference={reference} />
    </details>
  </>;
  return <AdminShopCatalogWorkspace products={products} supplierTools={supplierTools}/>;
}
