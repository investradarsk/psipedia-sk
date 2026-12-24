import { env } from "cloudflare:workers";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
import { readPrintfulCatalogue, type PrintfulBindings } from "@/lib/printful-catalog";
import { readEcbUsdRate } from "@/lib/ecb-usd-rate";
import { buildSupplierShopPreview } from "@/lib/shop-supplier-preview";

/** Server-only helper. Call only after Admin authentication or an explicit public-shop gate check; never pass raw supplier metadata to a public component. */
export async function readPrivateSupplierProducts() {
  const bindings = env as unknown as PrintifyBindings &
    PrintfulBindings & { SHOP_PREVIEW_SUPPLIERS_JSON?: string };
  const [catalogue, printful] = await Promise.all([
    readPrintifyCatalogue(bindings),
    readPrintfulCatalogue(bindings),
  ]);
  const reference =
    catalogue.status === "connected" && catalogue.currency === "USD"
      ? await readEcbUsdRate()
      : null;
  const products = buildSupplierShopPreview(
    catalogue,
    bindings.SHOP_PREVIEW_SUPPLIERS_JSON,
    printful,
  );
  return { products, catalogue, reference, printful };
}
