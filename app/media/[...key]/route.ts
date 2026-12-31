import { env } from "cloudflare:workers";
import { RESPONSIVE_MEDIA_WIDTHS } from "@/lib/responsive-media";

export const dynamic = "force-dynamic";

type ImageTransformer = {
  input(stream: ReadableStream): {
    transform(options: { width: number }): {
      output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
    };
  };
};
type MediaBindings = { BUCKET?: R2Bucket; IMAGES?: ImageTransformer };
type RouteProps = { params: Promise<{ key: string[] }> };
const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

// Both GET and HEAD must classify the actual R2 key before getting or
// inspecting an object. Catch-all segments can already contain decoded slashes.
function publicMediaKey(segments: string[] | undefined): string | null {
  if (!segments?.length || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    return null;
  }
  const key = segments.join("/");
  const isUnsafe = (value: string) =>
    /^(?:quarantine|safe|quality-missing-candidates)(?:\/|$)/i.test(value) ||
    value.split("/").some((part) => !part || part === "." || part === "..") ||
    value.includes("\\") || Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
  // Classify both the key used in the actual bucket lookup and any decoded
  // representation; never interpret an encoded private path as public.
  if (segments[0] === "quarantine" || segments[0] === "safe" || segments[0] === "quality-missing-candidates" || isUnsafe(key)) return null;
  let candidate = key;
  for (let attempt = 0; attempt < 4; attempt++) {
    let decoded: string;
    try { decoded = decodeURIComponent(candidate); } catch { break; }
    if (isUnsafe(decoded)) return null;
    if (decoded === candidate) break;
    candidate = decoded;
  }
  return key;
}

function isFacebookVideo(key: string) {
  return /\.(?:mp4|mov)$/i.test(key) && key.startsWith("facebook-images/");
}

function responsiveWidth(request: Request, key: string, bindings: MediaBindings) {
  const requestedWidth = new URL(request.url).searchParams.get("w");
  const width = requestedWidth && /^\d+$/.test(requestedWidth) ? Number(requestedWidth) : 0;
  const raster = /\.(?:jpe?g|png|webp|avif)$/i.test(key);
  return raster && RESPONSIVE_MEDIA_WIDTHS.some((allowed) => allowed === width) && bindings.IMAGES ? width : 0;
}

type MediaObjectMetadata = Pick<R2Object, "size" | "httpEtag" | "writeHttpMetadata">;
function mediaHeaders(object: MediaObjectMetadata, video: boolean) {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", MEDIA_CACHE_CONTROL);
  headers.set("x-content-type-options", "nosniff");
  if (Number.isSafeInteger(object.size) && object.size >= 0) headers.set("content-length", String(object.size));
  if (video) headers.set("accept-ranges", "bytes");
  return headers;
}

export async function GET(request: Request, { params }: RouteProps) {
  const { key: segments } = await params;
  const key = publicMediaKey(segments);
  if (!key) return new Response("Not found", { status: 404 });

  const bindings = env as unknown as MediaBindings;
  const bucket = bindings.BUCKET;
  if (!bucket) return new Response("Not found", { status: 404 });

  const video = isFacebookVideo(key);
  const requestedRange=video?request.headers.get("range"):null;
  // Safari/iOS video controls and seeking need HTTP byte ranges.
  const rangeHeaders=requestedRange&&/^bytes=\d*-\d*$/.test(requestedRange)
    ?new Headers({range:requestedRange}):null;
  let object = await bucket.get(key,rangeHeaders?{range:rangeHeaders}:undefined);
  if (!object) return new Response("Not found", { status: 404 });

  // Only known finite widths and raster images can opt into transformations.
  // Canonical /media/<key> URLs always return the original R2 object.
  const width = responsiveWidth(request, key, bindings);
  if (width && bindings.IMAGES) {
    try {
      const optimized = await bindings.IMAGES
        .input(object.body)
        .transform({ width })
        .output({ format: "image/webp", quality: 76 });
      const result = optimized.response();
      if (!result.ok) throw new Error("Image transformation returned an error");
      const headers = new Headers(result.headers);
      headers.set("content-type", "image/webp");
      headers.set("cache-control", MEDIA_CACHE_CONTROL);
      headers.set("x-content-type-options", "nosniff");
      headers.delete("etag"); // The R2 source ETag does not identify the transformed bytes.
      return new Response(result.body, { status: result.status, headers });
    } catch (error) {
      console.error("responsive_media_transform_failed", error);
      // The transform may have consumed the source stream. A failed variant
      // should still display the original, never a broken image.
      object = await bucket.get(key);
      if (!object) return new Response("Not found", { status: 404 });
    }
  }

  const headers = mediaHeaders(object, video);
  if (video) {
    const range=object.range;
    if(rangeHeaders&&range&&"offset" in range&&"length" in range&&typeof range.offset==="number"&&typeof range.length==="number"){
      headers.set("content-range",`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`);
      headers.set("content-length",String(range.length));
      return new Response(object.body,{status:206,headers});
    }
  }
  return new Response(object.body, { headers });
}

/** Lightweight HEAD for the original object; negotiated responsive variants use
 * the same representation selection as GET so no original ETag or size leaks
 * into transformed responses. The body is never sent. */
export async function HEAD(request: Request, { params }: RouteProps) {
  const { key: segments } = await params;
  const key = publicMediaKey(segments);
  if (!key) return new Response(null, { status: 404 });
  const bindings = env as unknown as MediaBindings;
  const bucket = bindings.BUCKET;
  if (!bucket) return new Response(null, { status: 404 });

  if (responsiveWidth(request, key, bindings)) {
    const response = await GET(request, { params: Promise.resolve({ key: segments }) });
    // Cloudflare Images may have a transformed stream and can fall back to the
    // original R2 bytes. Reusing the GET logic is necessary for honest headers.
    // Cancel it rather than draining or transmitting a redundant body.
    void response.body?.cancel().catch(() => undefined);
    return new Response(null, { status: response.status, headers: response.headers });
  }

  const object = await bucket.head(key);
  if (!object) return new Response(null, { status: 404 });
  return new Response(null, { status: 200, headers: mediaHeaders(object, isFacebookVideo(key)) });
}
