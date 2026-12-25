import { env } from "cloudflare:workers";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
import { readPrintfulCatalogue, type PrintfulBindings } from "@/lib/printful-catalog";
import { readEcbUsdRate } from "@/lib/ecb-usd-rate";
import { buildSupplierShopPreview } from "@/lib/shop-supplier-preview";
import { printifyMockupCache } from "@/lib/printify-mockup-cache";

/** Server-only helper. Call only after Admin authentication or an explicit public-shop gate check; never pass raw supplier metadata to a public component. */
export async function readSupplierShopCatalogue(options: { privatePreview?: boolean; enrichMockups?: boolean } = {}) {
  const bindings = env as unknown as PrintifyBindings &
    PrintfulBindings & { SHOP_PREVIEW_SUPPLIERS_JSON?: string };
  const [catalogue, printful] = await Promise.all([
    readPrintifyCatalogue(bindings, undefined, {enrichMockups: options.enrichMockups, mockupCache: options.privatePreview ? printifyMockupCache() : undefined}),
    readPrintfulCatalogue(bindings),
  ]);
  const products = buildSupplierShopPreview(
    catalogue,
    bindings.SHOP_PREVIEW_SUPPLIERS_JSON,
    printful,
  );
  return { products, catalogue, printful };
}

/** Authenticated Admin only: the supplier currency estimate is not customer data. */
export async function readPrivateSupplierProducts(options: { enrichMockups?: boolean } = {}) {
  const { products, catalogue, printful } = await readSupplierShopCatalogue({privatePreview:true,...options});
  const reference =
    catalogue.status === "connected" && catalogue.currency === "USD"
      ? await readEcbUsdRate()
      : null;
  return { products, catalogue, reference, printful };
}
