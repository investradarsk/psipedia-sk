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


import { readOrRefreshShopPreview, shopPreviewScope, SHOP_PREVIEW_REFRESH_MS } from "@/lib/shop-preview-catalog-snapshot";
import { activeShopPreview } from "@/lib/shop-share-preview-store";

/** Shared demo only. A complete, bounded private snapshot avoids supplier I/O on guest opens. */
export async function readSharedSupplierShopCatalogue(refresh = false) {
  const bindings = env as unknown as PrintifyBindings & PrintfulBindings & { SHOP_PREVIEW_SUPPLIERS_JSON?: string; BUCKET?: R2Bucket };
  const scope = await shopPreviewScope([
    bindings.PRINTIFY_API_TOKEN, bindings.PRINTIFY_SHOP_ID, bindings.PRINTIFY_PRICE_CURRENCY,
    bindings.PRINTFUL_API_TOKEN, bindings.PRINTFUL_STORE_ID, bindings.SHOP_PREVIEW_SUPPLIERS_JSON,
  ]);
  return readOrRefreshShopPreview(bindings.BUCKET, scope, async () => {
    const { products, catalogue, printful } = await readSupplierShopCatalogue({ sharedPreview: true });
    const healthy = (status: string) => status === "connected" || status === "unconfigured";
    return { products, complete: healthy(catalogue.status) && healthy(printful.templates.status) && healthy(printful.store.status) };
  }, refresh ? { maxAge: SHOP_PREVIEW_REFRESH_MS } : {});
}

/** Reuse the existing worker schedule, only while a private preview link is active. */
export async function warmSharedSupplierShopCatalogue(db: D1Database) {
  if (!(await activeShopPreview(db))) return;
  await readSharedSupplierShopCatalogue(true);
}
