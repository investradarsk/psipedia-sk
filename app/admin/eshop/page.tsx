import { env } from "cloudflare:workers";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { AdminRealShopPreview } from "@/components/admin-real-shop-preview";
import { AdminPrintifyCatalog } from "@/components/admin-printify-catalog";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
import { readEcbUsdRate } from "@/lib/ecb-usd-rate";
import { buildSupplierShopPreview } from "@/lib/shop-supplier-preview";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  const bindings=env as unknown as PrintifyBindings & {SHOP_PREVIEW_SUPPLIERS_JSON?:string};
  const catalogue = await readPrintifyCatalogue(bindings);
  const reference = catalogue.status === "connected" && catalogue.currency === "USD" ? await readEcbUsdRate() : null;
  const products=buildSupplierShopPreview(catalogue,bindings.SHOP_PREVIEW_SUPPLIERS_JSON);
  return <>
    <AdminRealShopPreview products={products} />
    <details>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Interné údaje dodávateľa Printify (náklady, varianty a dostupnosť)</summary>
      <AdminPrintifyCatalog catalogue={catalogue} reference={reference} />
    </details>
  </>;
}
