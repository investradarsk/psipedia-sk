import { SITE_URL } from "../config/public-site.ts";

export function normalizeCanonical(value: string | undefined | null) {
  if (!value?.trim()) return "";
  let url: URL;
  try { url = new URL(value.trim(), SITE_URL); } catch { throw new Error("Canonical URL nie je platná."); }
  if (url.protocol !== "https:" || url.hostname !== "psipedia.sk") {
    throw new Error("Canonical URL musí používať doménu https://psipedia.sk.");
  }
  return `${SITE_URL}${url.pathname}`;
}

/** The article-sync receipt covers an explicit override, never the derived
 * article route. Admit only an exact public Psipedia URL that the existing
 * normalizer can preserve without deleting any meaningful URL components. */
export function projectArticleCanonicalOverride(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 700 || !value.startsWith(SITE_URL + "/")) return undefined;
  const path = value.slice(SITE_URL.length);
  if (!/^\/(?:clanky|novinky|steniatka|starostlivost|aktivity|recenzie|podujatia|adresar|pomoc-psom)\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u.test(path))
    return undefined;
  try { return normalizeCanonical(value) === value ? value : undefined; }
  catch { return undefined; }
}
