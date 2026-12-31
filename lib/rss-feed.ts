export type RssArticleItem = {
  href: string;
  title: string;
  excerpt: string;
  author: string;
  category: string;
  dateIso: string;
  publishedAtIso?: string;
  image?: string;
};

function escapeXml(value: string) {
  // XML 1.0 excludes control characters, lone surrogates and noncharacters FFFE/FFFF.
  const valid = Array.from(value).filter((char) => {
    const code = char.codePointAt(0)!;
    return code === 9 || code === 10 || code === 13 ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000;
  }).join("");
  return valid
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function absoluteHttpsUrl(raw: string | undefined, siteUrl: string, localOnly = false) {
  const value = raw?.trim();
  if (!value || value.includes("\\") || Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
  const relative = value.startsWith("/") && !value.startsWith("//");
  if (!relative && !/^https:\/\//i.test(value)) return null;
  try {
    const site = new URL(siteUrl);
    const url = new URL(value, site);
    if (url.protocol !== "https:" || url.username || url.password ||
        ((relative || localOnly) && url.origin !== site.origin)) return null;
    // Never emit same-site protected storage keys or administrative endpoints.
    if (url.origin === site.origin) {
      let path = url.pathname;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (/^\/(?:admin|api)(?:\/|$)/i.test(path) ||
            /^\/media\/(?:quarantine|safe|quality-missing-candidates)(?:\/|$)/i.test(path) ||
            path.split("/").some(part => part === "." || part === "..") ||
            path.includes("\\")) return null;
        const decoded = decodeURIComponent(path);
        if (decoded === path) break;
        path = decoded;
      }
      if (/^\/(?:admin|api)(?:\/|$)/i.test(path) ||
          /^\/media\/(?:quarantine|safe|quality-missing-candidates)(?:\/|$)/i.test(path)) return null;
    }
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function articleDate(article: RssArticleItem) {
  const published = article.publishedAtIso;
  if (published && validDay(published.slice(0, 10)) &&
      /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(published)) {
    const date = new Date(published);
    if (Number.isFinite(date.getTime())) return date.toUTCString();
  }
  // Old date-only seed rows do not contain a publication time; use UTC midnight.
  return validDay(article.dateIso) ? new Date(article.dateIso + "T00:00:00Z").toUTCString() : null;
}

export function renderArticleRssFeed({
  siteUrl, siteName, siteDescription, articles,
}: {
  siteUrl: string;
  siteName: string;
  siteDescription: string;
  articles: readonly RssArticleItem[];
}) {
  const items = articles.slice(0, 50).map((article) => {
    const url = absoluteHttpsUrl(article.href, siteUrl, true);
    if (!url) return "";
    const image = absoluteHttpsUrl(article.image, siteUrl);
    const date = articleDate(article);
    return `
    <item>
      <title>${escapeXml(article.title)}</title>
      <link>${escapeXml(url)}</link>
      <guid isPermaLink="true">${escapeXml(url)}</guid>
      <description>${escapeXml(article.excerpt)}</description>${date ? `
      <pubDate>${date}</pubDate>` : ""}
      <dc:creator>${escapeXml(article.author)}</dc:creator>
      <category>${escapeXml(article.category)}</category>${image ? `
      <media:content url="${escapeXml(image)}" medium="image" />` : ""}
    </item>`;
  }).join("");

  // RSS 2.0 enclosure requires a known MIME type AND byte length. Summary rows
  // have neither, so use optional Media RSS content without inventing metadata
  // or performing a network request per article.
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(siteName)} – nové články a novinky</title>
    <link>${escapeXml(siteUrl)}</link>
    <description>${escapeXml(siteDescription)}</description>
    <language>sk-SK</language>
    <atom:link href="${escapeXml(new URL("/feed.xml", siteUrl).href)}" rel="self" type="application/rss+xml" />${items}
  </channel>
</rss>`;
}
