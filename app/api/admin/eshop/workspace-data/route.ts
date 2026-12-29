import { getAdminApiUser, unauthorizedAdminResponse } from "@/lib/admin-auth";
import {
  readPrivateSupplierProducts,
  readSharedSupplierShopCatalogue,
} from "@/lib/private-supplier-products";
import { readShopShippingSettings } from "@/lib/shop-shipping-settings-store";
import { initialShopShippingSettings } from "@/lib/private-shop-shipping";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
export async function GET(request: Request) {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  const view = new URL(request.url).searchParams.get("view");
  try {
    if (view === "preview") {
      // Same bounded private snapshot as the signed preview. No internal cost data or
      // duplicative live catalogue read. The page shell cannot be killed by this request.
      const { products, complete, staleSuppliers, observedAt } =
        await readSharedSupplierShopCatalogue();
      return Response.json({ products, complete, staleSuppliers, observedAt }, { headers });
    }
    if (view === "diagnostics") {
      // Explicit operator action: live, read-only details. Do not copy the products
      // projection or the private snapshot into this response.
      const [{ catalogue, printful, reference }, shipping] = await Promise.all([
        readPrivateSupplierProducts({ enrichMockups: false }),
        readShopShippingSettings().catch(() => initialShopShippingSettings()),
      ]);
      return Response.json({ catalogue, printful, reference, shipping }, { headers });
    }
    return Response.json({ error: "Neplatná požiadavka." }, { status: 400, headers });
  } catch {
    return Response.json(
      { error: "Údaje dodávateľa sa nepodarilo načítať." },
      { status: 503, headers },
    );
  }
}
