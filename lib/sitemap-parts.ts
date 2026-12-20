import type { MetadataRoute } from "next";

export const PUBLIC_SITEMAP_PARTS = [
  "pages",
  "articles",
  "breeds",
  "directory",
  "locations",
  "events",
  "help",
] as const;
export type PublicSitemapPart = (typeof PUBLIC_SITEMAP_PARTS)[number];

export function publicSitemapPart(pathname: string): PublicSitemapPart | "index" | null {
  if (pathname === "/sitemap.xml") return "index";
  return PUBLIC_SITEMAP_PARTS.find((part) => pathname === `/sitemap-${part}.xml`) ?? null;
}

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";
const IMAGE_NAMESPACE = "http://www.google.com/schemas/sitemap-image/1.1";
const ENTITY_LIMIT = 50_000;

function xmlText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function sitemapIndexXml(siteUrl: string, parts: readonly PublicSitemapPart[]) {
  if (!parts.length) throw new Error("sitemap-index-empty");
  const entries = parts.map((part) => `  <sitemap><loc>${xmlText(`${siteUrl}/sitemap-${part}.xml`)}</loc></sitemap>`);
  return [XML_DECLARATION, `<sitemapindex xmlns="${SITEMAP_NAMESPACE}">`, ...entries, "</sitemapindex>"].join("\n");
}

export function sitemapUrlsetXml(entries: MetadataRoute.Sitemap) {
  if (!entries.length || entries.length > ENTITY_LIMIT) throw new Error("invalid-sitemap-urlset-count");
  const urls = entries.map(({ url, lastModified, changeFrequency, priority, images }) => {
    const date = lastModified instanceof Date ? lastModified.toISOString() : lastModified;
    return [
      "  <url>",
      `    <loc>${xmlText(url)}</loc>`,
      ...(date ? [`    <lastmod>${xmlText(date)}</lastmod>`] : []),
      ...(changeFrequency ? [`    <changefreq>${changeFrequency}</changefreq>`] : []),
      ...(priority !== undefined ? [`    <priority>${priority}</priority>`] : []),
      ...(images ?? []).map((image) => `    <image:image><image:loc>${xmlText(image)}</image:loc></image:image>`),
      "  </url>",
    ].join("\n");
  });
  const imageNamespace = entries.some(({ images }) => images?.length) ? ` xmlns:image="${IMAGE_NAMESPACE}"` : "";
  return [XML_DECLARATION, `<urlset xmlns="${SITEMAP_NAMESPACE}"${imageNamespace}>`, ...urls, "</urlset>"].join("\n");
}
