import { validCachedPrintifyMockups, type PrintifyMockupCache } from "./printify-catalog";

/**
 * Named Worker cache, isolated from normal public HTML/API caching. Only
 * validated supplier image URLs and variant associations live here, scoped to
 * merchant and product, never tokens or personal data. Failure is harmless.
 */
const CACHE_NAME = "psipedia-private-printify-mockups-v1";
const TTL_SECONDS = 300;
function key(shopId: number, productId: string) {
  return new Request(`https://psipedia.sk/__private-shop-cache/printify/${shopId}/${productId}`);
}
export function printifyMockupCache(): PrintifyMockupCache {
  return {
    async get(shopId,productId) {
      const entry=await (await caches.open(CACHE_NAME)).match(key(shopId,productId));
      if(!entry)return null;
      const raw=await entry.text();
      if(raw.length>250_000)return null;
      return validCachedPrintifyMockups(JSON.parse(raw),productId);
    },
    async set(shopId,productId,images) {
      const safe=validCachedPrintifyMockups(images,productId);
      if (!safe.length) return;
      await (await caches.open(CACHE_NAME)).put(key(shopId,productId),Response.json(safe,{
        headers:{"Cache-Control":`public, max-age=${TTL_SECONDS}`},
      }));
    },
  };
}
