import { SITE_URL } from "../config/public-site.ts";
import type { VerifiedEditorialOgImage } from "./article-editorial-projection.ts";
import { canonicalArticleR2Key, canonicalShadowHeroIdentity } from "./article-editorial-shadow-media.ts";
import { ARTICLE_NOTION_SEO_PROPERTIES } from "./notion-article-seo-properties.ts";

export type StoredArticleOgPointer = { ogImageUrl: string | null; ogImageKey: string | null };

async function proveR2Pointer(
  key: string, bucket: Pick<R2Bucket, "head">,
): Promise<VerifiedEditorialOgImage | undefined> {
  const identity = canonicalShadowHeroIdentity(key, await bucket.head(key));
  return identity ? { key, identity, url: SITE_URL + "/media/" + key } : undefined;
}

export async function readNotionArticleOgPointer(
  page: { properties?: Record<string, unknown> }, bucket: Pick<R2Bucket, "head">,
): Promise<VerifiedEditorialOgImage | null | undefined> {
  const prop = page.properties?.[ARTICLE_NOTION_SEO_PROPERTIES.ogImageUrl.name];
  if (!prop || typeof prop !== "object" || Array.isArray(prop)) return undefined;
  const { type, url, has_more } = prop as Record<string, unknown>;
  if (type !== "url" || has_more === true) return undefined;
  if (url === null) return null;
  const prefix = SITE_URL + "/media/";
  const key = typeof url === "string" && url.startsWith(prefix)
    ? canonicalArticleR2Key(url.slice(prefix.length)) : undefined;
  // No fetch. A valid same-site key is the only input ever sent to R2 HEAD.
  return key ? proveR2Pointer(key, bucket) : undefined;
}

export async function readAdminArticleOgPointer(
  stored: StoredArticleOgPointer, bucket: Pick<R2Bucket, "head">,
): Promise<VerifiedEditorialOgImage | null | undefined> {
  if (stored.ogImageUrl === null && stored.ogImageKey === null) return null;
  const key = canonicalArticleR2Key(stored.ogImageKey);
  if (!key || !(stored.ogImageUrl === "/media/" + key || stored.ogImageUrl === SITE_URL + "/media/" + key)) return undefined;
  return proveR2Pointer(key, bucket);
}
