import { env } from "cloudflare:workers";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { ShopStorefrontPreview } from "@/components/admin-shop-storefront-preview";
import { AdminPrintifyCatalog } from "@/components/admin-printify-catalog";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  const catalogue = await readPrintifyCatalogue(env as unknown as PrintifyBindings);
  return <>
    <AdminPrintifyCatalog catalogue={catalogue} />
    <details open={catalogue.status !== "connected"}>
      <summary style={{ padding: 16, cursor: "pointer", background: "#edf3e9", color: "#174d3a", fontWeight: 700 }}>Rozpracovaný dizajn zákazníckeho e-shopu (iba simulácia)</summary>
      <ShopStorefrontPreview />
    </details>
  </>;
}
