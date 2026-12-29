import { env } from "cloudflare:workers";
import { readPrintifyCatalogue, type PrintifyBindings, type PrintifyProduct } from "@/lib/printify-catalog";
import { readPrintfulCatalogue, type PrintfulBindings, type PrintfulCatalogue } from "@/lib/printful-catalog";
import { readEcbUsdRate } from "@/lib/ecb-usd-rate";
import { buildSupplierShopPreview } from "@/lib/shop-supplier-preview";
import { printifyMockupCache } from "@/lib/printify-mockup-cache";
import { durableShopPreviewMockups } from "@/lib/shop-preview-mockup-snapshot";
import { readShopCatalogSettingsReadOnly } from "@/lib/shop-catalog-store";
import { readOrRefreshShopPreview, shopPreviewScope, SHOP_PREVIEW_REFRESH_MS, type ShopPreviewHealth } from "@/lib/shop-preview-catalog-snapshot";
import { activeShopPreview } from "@/lib/shop-share-preview-store";
type Bindings = PrintifyBindings & PrintfulBindings & { SHOP_PREVIEW_SUPPLIERS_JSON?: string; BUCKET?: R2Bucket };
const supplierBindings=()=>env as unknown as Bindings;
const previewScope=(bindings: Bindings)=>shopPreviewScope([
    bindings.PRINTIFY_API_TOKEN, bindings.PRINTIFY_SHOP_ID, bindings.PRINTIFY_PRICE_CURRENCY,
    bindings.PRINTFUL_API_TOKEN, bindings.PRINTFUL_STORE_ID, bindings.SHOP_PREVIEW_SUPPLIERS_JSON,
]);
function supplierHealth(printify: string, printful: PrintfulCatalogue): ShopPreviewHealth {
  const healthy=(status: string)=>status==="connected"||status==="unconfigured";
  const state=(status:string)=>status==="connected"?"connected":status==="unavailable"||status==="incomplete"?"transient":"excluded";
  const feeds=[printful.templates.status,printful.store.status];
  return {Printify:state(printify),Printful:feeds.every(healthy)?(feeds.includes("connected")?"connected":"excluded"):feeds.includes("unauthorized")?"excluded":"transient"};
}
function snapshotResult(result: Awaited<ReturnType<typeof readSupplierShopCatalogue>>) {
  const {products,catalogue,printful}=result;
  const healthy=(status: string)=>status==="connected"||status==="unconfigured";
  return {products,complete:healthy(catalogue.status)&&healthy(printful.templates.status)&&healthy(printful.store.status),health:supplierHealth(catalogue.status,printful)};
}

/** Server-only helper. Call only after Admin authentication or an explicit public-shop gate check; never pass raw supplier metadata to a public component. */
export async function readSupplierShopCatalogue(
  options: { privatePreview?: boolean; sharedPreview?: boolean; enrichMockups?: boolean; warmMockups?: {slot:number;include:(p:PrintifyProduct)=>boolean} } = {},
) {
  const bindings = supplierBindings();
  const localCache =
    options.privatePreview || options.sharedPreview ? printifyMockupCache() : undefined;
  const mockupCache =
    (options.sharedPreview || options.privatePreview) && bindings.BUCKET && localCache
      ? durableShopPreviewMockups(bindings.BUCKET, localCache, !!options.warmMockups)
      : localCache;
  const [catalogue, printful] = await Promise.all([
    readPrintifyCatalogue(bindings, undefined, {
      enrichMockups: options.warmMockups ? true : options.sharedPreview ? false : options.enrichMockups,
      refreshMissing: options.warmMockups,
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

/** Authenticated Admin only: internal costs/availability always reflect the actual
 * supplier response. Only the demo list may fall back to last observed products.
 * Explicit enrichMockups:false is the mutation validation path and must stay live. */
export async function readPrivateSupplierProducts(options: { enrichMockups?: boolean } = {}) {
  const result = await readSupplierShopCatalogue({privatePreview:true,enrichMockups:false});
  const {catalogue}=result;
  const reference = catalogue.status === "connected" && catalogue.currency === "USD" ? await readEcbUsdRate() : null;
  if (options.enrichMockups === false) return {...result,reference,staleSuppliers:[]};
  const bindings=supplierBindings();
  const preview=await readOrRefreshShopPreview(bindings.BUCKET,await previewScope(bindings),async()=>snapshotResult(result),{maxAge:0,write:false});
  return {...result,products:preview.products,reference,staleSuppliers:preview.staleSuppliers};
}

/** Shared demo only. A complete, bounded private snapshot avoids supplier I/O on guest opens. */
export async function readSharedSupplierShopCatalogue(refresh = false) {
  const bindings = supplierBindings();
  return readOrRefreshShopPreview(bindings.BUCKET, await previewScope(bindings), async () => {
    // Guest reads may never add supplier photo-selection requests or write the mockup
    // store. Only the existing five-minute warmer for an active private link may.
    let warmMockups: {slot:number;include:(p:PrintifyProduct)=>boolean}|undefined;
    if(refresh && bindings.BUCKET) {
      const settings=await readShopCatalogSettingsReadOnly();
      const hidden=new Set(settings.edits.filter(e=>e.hidden).map(e=>e.key));
      warmMockups={slot:Math.floor(Date.now()/SHOP_PREVIEW_REFRESH_MS),include:p=>!hidden.has("Printify:"+p.id)&&!/^(copy of|kópia)/i.test(p.title.trim())};
    }
    const result = warmMockups ? await readSupplierShopCatalogue({ sharedPreview: true, warmMockups }) : await readSupplierShopCatalogue({ sharedPreview: true });
    return snapshotResult(result);
  }, refresh ? { maxAge: SHOP_PREVIEW_REFRESH_MS } : {});
}

/** Reuse the existing worker schedule, only while a private preview link is active. */
export async function warmSharedSupplierShopCatalogue(db: D1Database) {
  if (!(await activeShopPreview(db))) return;
  await readSharedSupplierShopCatalogue(true);
}
