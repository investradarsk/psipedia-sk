/** Central catalogue foundation. Call only from authenticated Admin operations.
 * Inventory only established public image namespaces; never list private buckets,
 * candidate objects, raw partner uploads, or videos. R2 remains the byte store.
 */
export const ADMIN_MEDIA_PREFIXES = [
  "articles", "authors", "breeds", "events", "directory", "help", "lost-found",
  "eshops", "section-visuals", "facebook-images", "media-library",
] as const;
export type AdminMediaPrefix = typeof ADMIN_MEDIA_PREFIXES[number];
const extensions: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif",
};
export function adminMediaIdentity(key: string) {
  const segments = key.split("/");
  if (!ADMIN_MEDIA_PREFIXES.some(prefix => prefix === segments[0]) ||
      segments.length !== 3 || !/^\d{4}$/.test(segments[1]) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(segments[2])) return null;
  const mime = extensions[segments[2].split(".").pop()?.toLowerCase() ?? ""];
  if (!mime || !segments[2].includes(".")) return null;
  return { key, prefix: segments[0] as AdminMediaPrefix, mime, url: "/media/" + key };
}

export function inventoryMediaObject(object: R2Object) {
  const identity = adminMediaIdentity(object.key);
  if (!identity || !Number.isSafeInteger(object.size) || object.size <= 0 ||
      !Number.isFinite(object.uploaded.getTime())) return null;
  const declared = object.httpMetadata?.contentType?.toLowerCase().split(";")[0].trim();
  if (declared && declared !== identity.mime) return null;
  const filename = object.customMetadata?.originalName?.replace(/[\r\n]/g, "").trim().slice(0,160)
    || object.key.split("/").pop()!;
  return { ...identity, filename, size: object.size, uploadedAt: object.uploaded.toISOString() };
}

/** A bounded, resumable import. Existing metadata, archived state and gallery
 * choices are preserved on repeat import. Never put/delete/get image bytes.
 * Caller controls pagination and authorization. No automatic production scan.
 */
export async function importAdminMediaPage(db: D1Database, bucket: R2Bucket, prefix: AdminMediaPrefix, cursor?: string) {
  if (!ADMIN_MEDIA_PREFIXES.includes(prefix)) throw new Error("Unsupported media prefix");
  const options = {prefix: prefix + "/", limit: 40, cursor,
    include: ["httpMetadata", "customMetadata"]};
  const page = await bucket.list(options);
  let eligible = 0;
  let inserted = 0;
  for (const object of page.objects) {
    const item = inventoryMediaObject(object);
    if (!item || item.prefix !== prefix) continue;
    eligible++;
    if (await registerAdminMediaObject(db,item)) inserted++;
  }
  return { scanned: page.objects.length, eligible, inserted,
    nextCursor: page.truncated ? page.cursor : null };
}

export async function registerAdminMediaObject(db: D1Database, item: NonNullable<ReturnType<typeof inventoryMediaObject>>) {
  const results = await db.batch([
    db.prepare(`INSERT INTO admin_media_library_items
      (object_key,filename,mime_type,byte_size,uploaded_at) VALUES (?,?,?,?,?)
      ON CONFLICT(object_key) DO NOTHING`).bind(item.key,item.filename,item.mime,item.size,item.uploadedAt),
    db.prepare(`INSERT INTO admin_media_library_members(gallery_id,object_key)
      SELECT id,? FROM admin_media_library_galleries
      WHERE source_prefix=? AND changes()=1
      ON CONFLICT(gallery_id,object_key) DO NOTHING`).bind(item.key,item.prefix),
  ]);
  return results[0]?.meta.changes === 1;
}
