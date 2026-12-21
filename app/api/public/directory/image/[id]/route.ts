import { env } from "cloudflare:workers";
import { downloadRemoteImage, safeRemoteImageUrl, sha256Text } from "@/lib/notion-sync-shared";
import { serveDirectoryExternalImage } from "@/lib/directory-image-relay";

export const dynamic = "force-dynamic";
type Bindings = { DB?: D1Database; BUCKET?: R2Bucket };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { DB: db, BUCKET: bucket } = env as unknown as Bindings;
  return serveDirectoryExternalImage(id, {
    publishedSource: async (profileId) => {
      if (!db) return null;
      const row = await db.prepare(
        "SELECT image_url FROM directory_profiles WHERE id = ? AND status = 'published' LIMIT 1",
      ).bind(profileId).first<{ image_url: string | null }>();
      return row?.image_url ?? null;
    },
    validate: safeRemoteImageUrl,
    fingerprint: sha256Text,
    fetchPhoto: downloadRemoteImage,
    readCache: bucket ? (key) => bucket.get(key) : undefined,
    writeCache: bucket ? (key, photo, hash) => bucket.put(key, photo.bytes, {
      httpMetadata: { contentType: photo.contentType },
      customMetadata: { sourceHash: hash },
    }) : undefined,
  });
}
