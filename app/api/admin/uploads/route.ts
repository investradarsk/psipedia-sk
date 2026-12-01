import { env } from "cloudflare:workers";
import { adminMediaIdentity, registerAdminMediaObject, mediaContentHash } from "@/lib/admin-media-library";
import { requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";

import { facebookImageDb, requireFacebookImageSchema, FacebookImageSchemaUnavailable } from "@/lib/facebook-image-store";

export const dynamic = "force-dynamic";
type UploadBindings = { BUCKET?: R2Bucket; DB?: D1Database };
const ALLOWED_TYPES = new Map([["image/jpeg", "jpg"],["image/png", "png"],["image/webp", "webp"],["image/avif", "avif"]]);
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const ALLOWED_FOLDERS = new Set(["articles", "authors", "breeds", "events", "directory", "help", "lost-found", "eshops", "section-visuals", "facebook-images", "media-library"]);
function detectedImageType(bytes: Uint8Array) { const decoder = new TextDecoder(); if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"; if (bytes.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((byte,index)=>bytes[index]===byte)) return "image/png"; if (bytes.length >= 12 && decoder.decode(bytes.slice(0,4)) === "RIFF" && decoder.decode(bytes.slice(8,12)) === "WEBP") return "image/webp"; if (bytes.length >= 16 && decoder.decode(bytes.slice(4,8)) === "ftyp") { const brands = decoder.decode(bytes.slice(8,Math.min(bytes.length,40))); if (brands.includes("avif") || brands.includes("avis")) return "image/avif"; } return null; }
function safeFileName(value: string | null) { if (!value) return "obrazok"; try { return decodeURIComponent(value).replace(/[\r\n]/g, "").slice(0,160) || "obrazok"; } catch { return "obrazok"; } }
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true }); if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const user = auth.user;
  const bucket = (env as unknown as UploadBindings).BUCKET; if (!bucket) return Response.json({ error: "Úložisko obrázkov zatiaľ nie je pripojené." }, { status: 503 });
  try {
    const declaredLength = Number(request.headers.get("content-length") || "0"); if (declaredLength > MAX_FILE_SIZE) return Response.json({ error: "Obrázok môže mať najviac 8 MB." }, { status: 413 });
    const requestedFolder = request.headers.get("x-upload-folder"); const folder = requestedFolder && ALLOWED_FOLDERS.has(requestedFolder) ? requestedFolder : "articles";
    if (folder === "facebook-images") {
      await requireFacebookImageSchema(facebookImageDb());
      if (!["image/jpeg","image/png","image/webp"].includes(request.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase() ?? "")) return Response.json({error:"Použi JPG, PNG alebo WebP."},{status:415});
    }
    const declaredType = request.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase() ?? ""; if (!ALLOWED_TYPES.has(declaredType)) return Response.json({ error: "Použi obrázok JPG, PNG, WebP alebo AVIF." }, { status: 415 });
    const body = await request.arrayBuffer(); if (!body.byteLength) return Response.json({ error: "Vyber obrázok na nahratie." }, { status: 400 }); if (body.byteLength > MAX_FILE_SIZE) return Response.json({ error: "Obrázok môže mať najviac 8 MB." }, { status: 413 });
    const actualType = detectedImageType(new Uint8Array(body)); if (!actualType || actualType !== declaredType) return Response.json({ error: "Obsah súboru nezodpovedá obrázku JPG, PNG, WebP alebo AVIF." }, { status: 415 });
    const db = (env as unknown as UploadBindings).DB;
    const sha256 = await mediaContentHash(body);
    // Exact-byte deduplication for central library uploads. Other editors retain
    // existing folder-specific upload semantics and publishing validations.
    if(folder==="media-library"&&db){
      try{
        const match=await db.prepare("SELECT object_key,filename FROM admin_media_library_items WHERE sha256=? AND byte_size=? AND archived_at IS NULL AND mime_type=? ORDER BY uploaded_at,object_key LIMIT 1").bind(sha256,body.byteLength,actualType).first<{object_key:string;filename:string}>();
        if(match&&adminMediaIdentity(match.object_key)&&await bucket.head(match.object_key))
          return Response.json({imageUrl:"/media/"+match.object_key,imageKey:match.object_key,filename:match.filename,storedBytes:body.byteLength,reused:true},{status:200});
      }catch{console.warn("admin_media_dedup_lookup_deferred");}
    }
    const extension = ALLOWED_TYPES.get(actualType)!; const originalName = safeFileName(request.headers.get("x-file-name")); const year = new Date().getUTCFullYear(); const key = `${folder}/${year}/${crypto.randomUUID()}.${extension}`;
    await bucket.put(key, body, { httpMetadata: { contentType: actualType, cacheControl: "public, max-age=31536000, immutable" }, customMetadata: { uploadedBy: user.email, originalName, sha256 } });
    // Catalogue is additive: never break existing uploads before migration or
    // on a transient D1 failure. The inventory can reconcile a missed entry.
    if (db) {
      try { const identity = adminMediaIdentity(key); if (identity) await registerAdminMediaObject(db, {...identity, filename:originalName, size:body.byteLength, uploadedAt:new Date().toISOString(),sha256}); }
      catch { console.warn("admin_media_catalogue_registration_deferred"); }
    }
    return Response.json({ imageUrl: `/media/${key}`, imageKey: key, filename: originalName, storedBytes: body.byteLength }, { status: 201 });
  } catch (error) { if (error instanceof FacebookImageSchemaUnavailable) return Response.json({error:error.message},{status:503}); return Response.json({ error: error instanceof Error ? error.message : "Obrázok sa nepodarilo nahrať." }, { status: 500 }); }
}
