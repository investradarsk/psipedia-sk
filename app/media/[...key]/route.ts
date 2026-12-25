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

export async function GET(request: Request, { params }: RouteProps) {
  const { key: segments } = await params;
  if (!segments?.length || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    return new Response("Not found", { status: 404 });
  }

  const key = segments.join("/");
  // Catch-all params can contain a decoded %2F inside a segment. Classify the
  // actual R2 key, not merely the route segment, before accessing private storage.
  if (segments[0] === "quarantine" || segments[0] === "safe" || segments[0] === "quality-missing-candidates" ||
      /^(?:quarantine|safe|quality-missing-candidates)(?:\/|$)/.test(key)) {
    return new Response("Not found", { status: 404 });
  }

  const bindings = env as unknown as MediaBindings;
  const bucket = bindings.BUCKET;
  if (!bucket) return new Response("Not found", { status: 404 });

  const video=/\.(?:mp4|mov)$/i.test(key)&&segments[0]==="facebook-images";
  const requestedRange=video?request.headers.get("range"):null;
  // Safari/iOS video controls and seeking need HTTP byte ranges.
  const rangeHeaders=requestedRange&&/^bytes=\d*-\d*$/.test(requestedRange)
    ?new Headers({range:requestedRange}):null;
  let object = await bucket.get(key,rangeHeaders?{range:rangeHeaders}:undefined);
  if (!object) return new Response("Not found", { status: 404 });

  // Only known finite widths and raster images can opt into transformations.
  // Canonical /media/<key> URLs always return the original R2 object.
  const requestedWidth = new URL(request.url).searchParams.get("w");
  const width = requestedWidth && /^\d+$/.test(requestedWidth) ? Number(requestedWidth) : 0;
  const raster = /\.(?:jpe?g|png|webp|avif)$/i.test(key);
  if (raster && RESPONSIVE_MEDIA_WIDTHS.some((allowed) => allowed === width) && bindings.IMAGES) {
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

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", MEDIA_CACHE_CONTROL);
  headers.set("x-content-type-options", "nosniff");
  if(video){
    headers.set("accept-ranges","bytes");
    const range=object.range;
    if(rangeHeaders&&range&&"offset" in range&&"length" in range&&typeof range.offset==="number"&&typeof range.length==="number"){
      headers.set("content-range",`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`);
      headers.set("content-length",String(range.length));
      return new Response(object.body,{status:206,headers});
    }
  }
  return new Response(object.body, { headers });
}

/** Meta's video ingestion can inspect headers before fetching the media. */
export async function HEAD(_request:Request,{params}:RouteProps){
  const {key:segments}=await params;
  if(!segments?.length||segments[0]!=="facebook-images"||
    segments.some(segment=>!segment||segment==="."||segment===".."))
    return new Response(null,{status:404});
  const key=segments.join("/");
  if(!/\.(?:mp4|mov)$/i.test(key))return new Response(null,{status:404});
  const bucket=(env as unknown as MediaBindings).BUCKET;
  const object=await bucket?.head(key);
  if(!object)return new Response(null,{status:404});
  const headers=new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-length",String(object.size));
  headers.set("accept-ranges","bytes");
  headers.set("etag",object.httpEtag);
  headers.set("cache-control",MEDIA_CACHE_CONTROL);
  headers.set("x-content-type-options","nosniff");
  return new Response(null,{status:200,headers});
}
