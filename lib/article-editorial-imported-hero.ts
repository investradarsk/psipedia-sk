import type { VerifiedEditorialMedia } from "./article-editorial-projection.ts";
import { projectNotionShadowHero } from "./article-editorial-shadow-media.ts";

const ownedKey = /^articles\/\d{4}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:jpg|jpeg|png|webp|avif)$/i;
const digest = /^[a-f0-9]{64}$/;
const format = "notion-file-sha256:";

type HeroFields = {
  image: unknown;
  imageKey: unknown;
  imageAlt: unknown;
  imageCaption: unknown;
  imageCredit: unknown;
  imageCreditUrl: unknown;
};

type Head = { key: string; customMetadata?: Record<string, string> };

function text(value: unknown, limit: number): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > limit) return;
  return value;
}

function creditUrl(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return value;
  } catch { /* not a complete observation */ }
}

/** Deliberately independent of the current Notion page: the Admin object may
 * predate a pending replacement in Notion. Pass HEAD from the configured R2
 * binding for the stored key, never caller-supplied media metadata. */
export function projectImportedAdminHero(article: HeroFields, head?: Head): VerifiedEditorialMedia | undefined {
  const alt = text(article.imageAlt, 250);
  const caption = text(article.imageCaption, 600);
  const credit = text(article.imageCredit, 240);
  const href = creditUrl(article.imageCreditUrl);
  if (alt === undefined || caption === undefined || credit === undefined || href === undefined) return;
  if (article.image === null && article.imageKey === null) {
    return { identity: null, alt, caption, credit, creditUrl: href };
  }
  const key = article.imageKey;
  const hash = head?.customMetadata?.notionSourceHash;
  if (typeof key !== "string" || !ownedKey.test(key) || article.image !== "/media/" + key ||
      head?.key !== key || head.customMetadata?.source !== "notion-sync" ||
      !hash || !digest.test(hash)) return;
  return { identity: format + hash, alt, caption, credit, creditUrl: href };
}

/** Notion supplies a stable file identity only for the supported hosted-file
 * case. A changing signed query, a display filename, or an external URL is
 * never used as a revision proof. Do not mix with a raw-ID-based baseline. */
export async function projectImportedNotionHero(
  page: { properties?: Record<string, unknown> },
): Promise<VerifiedEditorialMedia | undefined> {
  const hero = projectNotionShadowHero(page);
  if (!hero || hero.identity === null) return hero;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hero.identity));
  const hash = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
  return { ...hero, identity: format + hash };
}
