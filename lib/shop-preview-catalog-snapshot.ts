import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";

// Private R2 only: the /media route rejects quarantine before looking up objects.
// This is a demo catalogue, never a source of truth for live fulfilment or charging.
export const SHOP_PREVIEW_FRESH_MS = 15 * 60_000;
export const SHOP_PREVIEW_REFRESH_MS = 5 * 60_000;
const PARTIAL_FRESH_MS = 5 * 60_000;
const MAX_BYTES = 8_000_000;
const MAX_PRODUCTS = 1_000;
type Bucket = Pick<R2Bucket, "get" | "put">;
type Snapshot = { version: 1; observedAt: number; complete: boolean; products: ShopPreviewProduct[] };
function key(scope: string) {
  if (!/^[a-f0-9]{64}$/.test(scope)) throw Error("Invalid preview scope");
  return `quarantine/shop-preview-catalogue/v1/${scope}.json`;
}
// Credentials/merchant settings never enter the stored payload; changing them
// isolates the previous snapshot, even if a different merchant has the same ID.
export async function shopPreviewScope(configuration: readonly (string | undefined)[]) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(configuration)));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
}
function validProduct(value: unknown): value is ShopPreviewProduct {
  if (!value || typeof value !== "object") return false;
  const p = value as ShopPreviewProduct;
  return (p.supplier === "Printify" || p.supplier === "Printful") &&
    typeof p.id === "string" && typeof p.title === "string" && typeof p.category === "string" &&
    typeof p.description === "string" && Array.isArray(p.variants) && p.variants.length <= 1000 &&
    p.variants.every(v => v && typeof v.label === "string") &&
    (p.gallery === undefined || (Array.isArray(p.gallery) && p.gallery.length <= 100 &&
      p.gallery.every(g => g && typeof g.url === "string" && Array.isArray(g.variantIds))));
}
async function read(bucket: Bucket, scope: string, now: number) {
  const item = await bucket.get(key(scope));
  if (!item) return { snapshot: null, etag: null };
  const etag = item.etag;
  if (item.size > MAX_BYTES) return { snapshot: null, etag };
  try {
    const raw = await item.text();
    if (raw.length > MAX_BYTES) return { snapshot: null, etag };
    const data = JSON.parse(raw) as Snapshot;
    if (data.version !== 1 || typeof data.complete !== "boolean" || !Number.isFinite(data.observedAt) || data.observedAt > now ||
      !Array.isArray(data.products) || data.products.length > MAX_PRODUCTS ||
      !data.products.every(validProduct)) return { snapshot: null, etag };
    return { snapshot: data, etag };
  } catch { return { snapshot: null, etag }; }
}
/** Caller must authenticate/check preview access before reading. No public HTML/CDN cache. */
export async function readOrRefreshShopPreview(
  bucket: Bucket | undefined, scope: string,
  load: () => Promise<{ products: ShopPreviewProduct[]; complete: boolean }>,
  options: { maxAge?: number; clock?: () => number } = {},
) {
  const clock = options.clock ?? Date.now;
  const started = clock();
  let previous: Awaited<ReturnType<typeof read>> = { snapshot: null, etag: null };
  if (bucket) try { previous = await read(bucket, scope, started); } catch { /* cache failure is optional */ }
  if (previous.snapshot && started - previous.snapshot.observedAt < Math.min(options.maxAge ?? SHOP_PREVIEW_FRESH_MS, previous.snapshot.complete ? SHOP_PREVIEW_FRESH_MS : PARTIAL_FRESH_MS))
    return { products: previous.snapshot.products, observedAt: previous.snapshot.observedAt, complete: previous.snapshot.complete, source: "snapshot" as const };
  const result = await load();
  // Incomplete/rate-limited suppliers cannot overwrite a complete snapshot.
  // If a still-fresh complete snapshot exists, keep it until its hard expiry.
  if (!result.complete && previous.snapshot?.complete && clock() - previous.snapshot.observedAt < SHOP_PREVIEW_FRESH_MS)
    return { products: previous.snapshot.products, observedAt: previous.snapshot.observedAt, complete: true, source: "snapshot" as const };
  if (bucket && (result.complete || (result.products.length > 0 && !previous.snapshot?.complete)) && result.products.length <= MAX_PRODUCTS && result.products.every(validProduct)) {
    const body = JSON.stringify({ version: 1, observedAt: started, complete: result.complete, products: result.products });
    if (new TextEncoder().encode(body).length <= MAX_BYTES) try {
      // CAS prevents another refresh from being overwritten by a slower response.
      await bucket.put(key(scope), body, { httpMetadata: { contentType: "application/json" },
        onlyIf: previous.etag ? { etagMatches: previous.etag } : { etagDoesNotMatch: "*" } });
    } catch { /* still return live result */ }
  }
  return { ...result, observedAt: started, source: "live" as const };
}
