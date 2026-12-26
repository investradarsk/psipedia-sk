import { env } from "cloudflare:workers";
import { readPrintifyCatalogue, type PrintifyBindings } from "@/lib/printify-catalog";
import { readPrintfulCatalogue, type PrintfulBindings } from "@/lib/printful-catalog";
import { readEcbUsdRate } from "@/lib/ecb-usd-rate";
import { buildSupplierShopPreview } from "@/lib/shop-supplier-preview";
import { printifyMockupCache } from "@/lib/printify-mockup-cache";
import { durableShopPreviewMockups } from "@/lib/shop-preview-mockup-snapshot";

/** Server-only helper. Call only after Admin authentication or an explicit public-shop gate check; never pass raw supplier metadata to a public component. */
export async function readSupplierShopCatalogue(
  options: { privatePreview?: boolean; sharedPreview?: boolean; enrichMockups?: boolean } = {},
) {
  const bindings = env as unknown as PrintifyBindings &
    PrintfulBindings & { SHOP_PREVIEW_SUPPLIERS_JSON?: string; BUCKET?: R2Bucket };
  const localCache =
    options.privatePreview || options.sharedPreview ? printifyMockupCache() : undefined;
  const mockupCache =
    options.sharedPreview && bindings.BUCKET && localCache
      ? durableShopPreviewMockups(bindings.BUCKET, localCache)
      : localCache;
  const [catalogue, printful] = await Promise.all([
    readPrintifyCatalogue(bindings, undefined, {
      enrichMockups: options.sharedPreview ? false : options.enrichMockups,
      mockupCache,
    }),
    readPrintfulCatalogue(bindings),
  ]);
  const products = buildSupplierShopPreview(
    catalogue,
    bindings.SHOP_PREVIEW_SUPPLIERS_JSON,
    printful,
    { euroDemo: !!(options.privatePreview || options.sharedPreview) },
  );
  return { products, catalogue, printful };
}

/** Authenticated Admin only: the supplier currency estimate is not customer data. */
export async function readPrivateSupplierProducts(options: { enrichMockups?: boolean } = {}) {
  const { products, catalogue, printful } = await readSupplierShopCatalogue({
    privatePreview: true,
    ...options,
  });
  const reference =
    catalogue.status === "connected" && catalogue.currency === "USD"
      ? await readEcbUsdRate()
      : null;
  return { products, catalogue, reference, printful };
}
