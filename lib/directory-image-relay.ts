/** Published-directory image relay. No arbitrary request URL is accepted. */
type CachedPhoto = {
  body: ReadableStream;
  uploaded: Date;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
};
type Photo = { bytes: Uint8Array; contentType: string };
type Dependencies = {
  publishedSource: (id: number) => Promise<string | null>;
  validate: (source: string) => URL;
  fingerprint: (source: string) => Promise<string>;
  fetchPhoto: (source: string) => Promise<Photo>;
  readCache?: (key: string) => Promise<CachedPhoto | null>;
  writeCache?: (key: string, photo: Photo, hash: string) => Promise<unknown>;
};
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const notFound = () => new Response("Not found", {
  status: 404, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const success = (body: BodyInit, contentType: string) => new Response(body, {
  headers: { "content-type": contentType, "cache-control": "public, max-age=60, s-maxage=60",
    "x-content-type-options": "nosniff" },
});

export async function serveDirectoryExternalImage(id: string, deps: Dependencies) {
  if (!/^[1-9]\d{0,12}$/.test(id) || !Number.isSafeInteger(Number(id))) return notFound();
  try {
    const raw = await deps.publishedSource(Number(id));
    if (!raw) return notFound();
    const source = deps.validate(raw);
    if (source.hostname === "psipedia.sk" || source.hostname === "www.psipedia.sk") return notFound();
    const hash = await deps.fingerprint(source.toString());
    // One cache object per profile; the source hash prevents an old photograph
    // being returned when an editor changes the URL.
    const key = `directory-external-cache/${id}`;
    let cached: CachedPhoto | null = null;
    try { cached = await deps.readCache?.(key) ?? null; } catch { /* R2 is optional. */ }
    const cachedType = cached?.httpMetadata?.contentType;
    const matches = cached && cachedType && IMAGE_TYPES.has(cachedType) &&
      cached.customMetadata?.sourceHash === hash;
    if (matches && cached && cachedType && Date.now() - cached.uploaded.getTime() < 24 * 60 * 60 * 1000) {
      return success(cached.body, cachedType);
    }
    try {
      const photo = await deps.fetchPhoto(source.toString());
      if (!IMAGE_TYPES.has(photo.contentType) || !photo.bytes.byteLength) return notFound();
      try { await deps.writeCache?.(key, photo, hash); } catch { /* Still serve validated bytes. */ }
      return success(new Uint8Array(photo.bytes).buffer, photo.contentType);
    } catch {
      // Retain a last known good copy only when the current source is identical.
      if (matches && cached && cachedType) return success(cached.body, cachedType);
      return notFound();
    }
  } catch { return notFound(); }
}
