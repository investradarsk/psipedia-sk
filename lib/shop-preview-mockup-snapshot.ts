import {
  validCachedPrintifyMockups,
  type PrintifyMockupCache,
  type PrintifyImage,
} from "./printify-catalog.ts";

// Aligned with the Printify catalogue read cap (1,500 products): the old
// 1,000-entry cap would drop durable mockups before the catalogue cap.
export const SHOP_PREVIEW_MOCKUP_MAX_ENTRIES = 1_500;
const MAX_ENTRIES = SHOP_PREVIEW_MOCKUP_MAX_ENTRIES;
const MAX_CHARS = 3_000_000;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
type Snapshot = Record<string, { observedAt: number; images: PrintifyImage[] }>;
type SnapshotBucket = Pick<R2Bucket, "get" | "put">;
function key(shopId: number) {
  if (!Number.isSafeInteger(shopId) || shopId < 1) throw Error("Invalid shop");
  // The public /media handler rejects this entire prefix before reading R2.
  return `quarantine/shop-preview-mockups/${shopId}.json`;
}
function safeSnapshot(value: unknown, now: number): Snapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Snapshot = {};
  for (const [id, item] of Object.entries(value).slice(0, MAX_ENTRIES)) {
    if (!/^[a-f0-9]{24}$/i.test(id) || !item || typeof item !== "object") continue;
    const { observedAt, images } = item as { observedAt?: unknown; images?: unknown };
    if (
      typeof observedAt !== "number" ||
      !Number.isFinite(observedAt) ||
      observedAt > now ||
      now - observedAt >= TTL_MS
    )
      continue;
    const safe = validCachedPrintifyMockups(images, id).slice(0, 12);
    if (safe.length) out[id] = { observedAt, images: safe };
  }
  return out;
}
async function read(bucket: SnapshotBucket, shopId: number, now: number) {
  const found = await bucket.get(key(shopId));
  if (!found) return { snapshot: {} as Snapshot, etag: null };
  if (found.size > MAX_CHARS) return { snapshot: {} as Snapshot, etag: found.etag };
  const raw = await found.text();
  if (raw.length > MAX_CHARS) return { snapshot: {} as Snapshot, etag: found.etag };
  let snapshot: Snapshot = {};
  try {
    snapshot = safeSnapshot(JSON.parse(raw), now);
  } catch {
    /* corrupt snapshot is not trusted */
  }
  return { snapshot, etag: found.etag };
}
function trimImages(images: PrintifyImage[], keep: number): PrintifyImage[] {
  if (images.length <= keep) return images;
  const fallback = images.find((image) => image.isDefault) ?? images[0];
  const kept = [fallback, ...images.filter((image) => image !== fallback).slice(0, keep - 1)];
  return images.filter((image) => kept.includes(image));
}
function encode(snapshot: Snapshot) {
  const items = Object.entries(snapshot)
    .sort((a, b) => b[1].observedAt - a[1].observedAt)
    .slice(0, MAX_ENTRIES);
  // Degrade instead of failing the refresh: fewer gallery images per
  // product first (the default/cover image always stays), then the oldest
  // entries, so a full 1,500-product catalogue keeps its cover photos.
  for (const keep of [12, 4, 1]) {
    const raw = JSON.stringify(
      Object.fromEntries(items.map(([id, item]) => [id, { ...item, images: trimImages(item.images, keep) }])),
    );
    if (raw.length <= MAX_CHARS) return raw;
  }
  let bounded = items.map(([id, item]) => [id, { ...item, images: trimImages(item.images, 1) }] as const);
  while (bounded.length > 1) {
    bounded = bounded.slice(0, Math.ceil(bounded.length / 2));
    const raw = JSON.stringify(Object.fromEntries(bounded));
    if (raw.length <= MAX_CHARS) return raw;
  }
  throw Error("Mockup snapshot capacity exceeded");
}
/** Only the deliberate Admin refresh or bounded private background warmer uses writable=true. Guest preview reads no extra
 * supplier mockups and cannot write this private R2 object. Existing local cache is optional. */
export function durableShopPreviewMockups(
  bucket: SnapshotBucket,
  local: PrintifyMockupCache,
  writable = false,
  clock = () => Date.now(),
): PrintifyMockupCache {
  const result: PrintifyMockupCache = {
    get: (shopId, productId) => local.get(shopId, productId),
    set: async () => {},
    async getCatalogue(shopId) {
      const { snapshot } = await read(bucket, shopId, clock());
      const rows = Object.fromEntries(
        Object.entries(snapshot).map(([id, row]) => [id, row.images]),
      );
      if (writable) return rows;
      // Guest may also reuse current, already warmed regional cache; no extra supplier read.
      try {
        const ephemeral = await local.getCatalogue?.(shopId);
        if (ephemeral && typeof ephemeral === "object" && !Array.isArray(ephemeral))
          for (const [id, value] of Object.entries(ephemeral).slice(0, MAX_ENTRIES)) {
            if (!/^[a-f0-9]{24}$/i.test(id)) continue;
            const safe = validCachedPrintifyMockups(value, id).slice(0, 12);
            if (!rows[id]?.length && safe.length) rows[id] = safe;
          }
      } catch {
        /* durable result remains available */
      }
      return rows;
    },
  };
  if (writable)
    result.setCatalogue = async (shopId, updates) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const now = clock();
        const { snapshot, etag } = await read(bucket, shopId, now);
        for (const [id, images] of Object.entries(updates).slice(0, MAX_ENTRIES)) {
          if (!/^[a-f0-9]{24}$/i.test(id)) continue;
          const safe = validCachedPrintifyMockups(images, id).slice(0, 12);
          if (safe.length) snapshot[id] = { observedAt: now, images: safe };
        }
        const updated = await bucket.put(key(shopId), encode(snapshot), {
          httpMetadata: { contentType: "application/json" },
          onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
        });
        if (updated) return;
      }
      throw Error("Concurrent mockup snapshot update");
    };
  return result;
}
