import {
  validCachedPrintifyMockups,
  type PrintifyMockupCache,
  type PrintifyImage,
} from "./printify-catalog";

/**
 * Named Worker cache, isolated from normal public HTML/API caching. Only
 * validated supplier image URLs and variant associations live here, scoped to
 * merchant and product, never tokens or personal data. Failure is harmless.
 */
const CACHE_NAME = "psipedia-private-printify-mockups-v1";
const TTL_SECONDS = 300;
const MAX_ENTRIES = 500;
const MAX_SNAPSHOT_CHARS = 1_000_000;
type Snapshot = Record<string, { observedAt: number; images: PrintifyImage[] }>;
const writes = new Map<number, Promise<void>>();
function snapshotKey(shopId: number) {
  return new Request(`https://psipedia.sk/__private-shop-cache/printify/${shopId}/catalogue`);
}
async function readSnapshot(shopId: number): Promise<Snapshot> {
  const hit = await (await caches.open(CACHE_NAME)).match(snapshotKey(shopId));
  if (!hit) return {};
  const raw = await hit.text();
  if (raw.length > MAX_SNAPSHOT_CHARS) return {};
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: Snapshot = {};
  const now = Date.now();
  for (const [id, value] of Object.entries(data).slice(0, MAX_ENTRIES)) {
    if (!/^[a-f0-9]{24}$/i.test(id) || !value || typeof value !== "object") continue;
    const { observedAt, images } = value as { observedAt?: unknown; images?: unknown };
    if (
      typeof observedAt !== "number" ||
      !Number.isFinite(observedAt) ||
      observedAt > now ||
      now - observedAt >= TTL_SECONDS * 1000
    )
      continue;
    const safe = validCachedPrintifyMockups(images, id).slice(0, 12);
    if (safe.length) out[id] = { observedAt, images: safe };
  }
  return out;
}
async function updateSnapshot(shopId: number, updates: Record<string, PrintifyImage[]>) {
  // Serialize writes within an isolate; a cache is best effort across isolates.
  const previous = writes.get(shopId) ?? Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(async () => {
      const snapshot = await readSnapshot(shopId);
      for (const [id, images] of Object.entries(updates).slice(0, MAX_ENTRIES)) {
        if (!/^[a-f0-9]{24}$/i.test(id)) continue;
        const safe = validCachedPrintifyMockups(images, id).slice(0, 12);
        if (safe.length) snapshot[id] = { observedAt: Date.now(), images: safe };
      }
      const items = Object.entries(snapshot)
        .sort((a, b) => b[1].observedAt - a[1].observedAt)
        .slice(0, MAX_ENTRIES);
      let bounded = Object.fromEntries(items);
      let raw = JSON.stringify(bounded);
      if (raw.length > MAX_SNAPSHOT_CHARS) {
        bounded = Object.fromEntries(
          items.map(([id, item]) => [id, { ...item, images: item.images.slice(0, 1) }]),
        );
        raw = JSON.stringify(bounded);
      }
      if (raw.length <= MAX_SNAPSHOT_CHARS)
        await (
          await caches.open(CACHE_NAME)
        ).put(
          snapshotKey(shopId),
          new Response(raw, {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${TTL_SECONDS}`,
            },
          }),
        );
    });
  writes.set(shopId, next);
  try {
    await next;
  } finally {
    if (writes.get(shopId) === next) writes.delete(shopId);
  }
}
function key(shopId: number, productId: string) {
  return new Request(`https://psipedia.sk/__private-shop-cache/printify/${shopId}/${productId}`);
}
export function printifyMockupCache(): PrintifyMockupCache {
  return {
    async getCatalogue(shopId) {
      const snapshot = await readSnapshot(shopId);
      return Object.fromEntries(Object.entries(snapshot).map(([id, row]) => [id, row.images]));
    },
    async setCatalogue(shopId, updates) {
      await updateSnapshot(shopId, updates);
    },
    async get(shopId, productId) {
      const entry = await (await caches.open(CACHE_NAME)).match(key(shopId, productId));
      if (!entry) return null;
      const raw = await entry.text();
      if (raw.length > 250_000) return null;
      return validCachedPrintifyMockups(JSON.parse(raw), productId);
    },
    async set(shopId, productId, images) {
      const safe = validCachedPrintifyMockups(images, productId);
      if (!safe.length) return;
      await (
        await caches.open(CACHE_NAME)
      ).put(
        key(shopId, productId),
        Response.json(safe, {
          headers: { "Cache-Control": `public, max-age=${TTL_SECONDS}` },
        }),
      );
      await updateSnapshot(shopId, { [productId]: safe });
    },
  };
}
