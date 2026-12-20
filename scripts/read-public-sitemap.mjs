const CANONICAL_ORIGIN = "https://psipedia.sk";
const MAX_CHILDREN = 12;
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

function locations(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)]
    .map((match) => match[1].replace(/&amp;/g, "&"));
}

async function defaultGet(baseUrl, path) {
  const response = await fetch(new URL(path, baseUrl), {
    redirect: "manual",
    headers: { accept: "application/xml, text/xml" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  if (!/xml/i.test(response.headers.get("content-type") ?? "")) throw new Error(`${path} did not return XML`);
  if (Number(response.headers.get("content-length") || "0") > MAX_DOCUMENT_BYTES) throw new Error(`${path} is too large`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error(`${path} has no XML body`);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let xml = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return xml + decoder.decode();
      size += value.byteLength;
      if (size > MAX_DOCUMENT_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new Error(`${path} is too large`);
      }
      xml += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

/** Follow only the canonical bounded one-level sitemap index. Use its paths on
 * the target host (production, preview or local), never the XML's hostname.
 * @param {{ baseUrl?: string, getXml?: (path: string) => Promise<string>, requireIndex?: boolean, only?: string[] }} options
 */
export async function readPublicSitemap({ baseUrl = CANONICAL_ORIGIN, getXml, requireIndex = false, only = [] }) {
  const get = getXml ?? ((path) => defaultGet(baseUrl, path));
  const root = await get("/sitemap.xml");
  if (/<urlset(?:\s|>)/i.test(root) && !requireIndex) {
    return { urls: locations(root), documents: new Map([["/sitemap.xml", root]]) };
  }
  if (!/<sitemapindex(?:\s|>)/i.test(root)) throw new Error("Missing sitemapindex");
  const children = locations(root);
  if (!children.length || children.length > MAX_CHILDREN || new Set(children).size !== children.length) {
    throw new Error("Invalid sitemap index child count or repeated child");
  }
  const paths = children.map((raw) => {
    const url = new URL(raw);
    if (url.origin !== CANONICAL_ORIGIN || url.username || url.password || url.search || url.hash
      || !/^\/sitemap-[a-z]+\.xml$/.test(url.pathname)) {
      throw new Error(`Invalid child sitemap URL: ${raw}`);
    }
    return url.pathname;
  });
  const urls = [];
  const documents = new Map();
  for (const path of paths) {
    if (only.length && !only.includes(path)) continue;
    const xml = await get(path);
    if (/<sitemapindex(?:\s|>)/i.test(xml) || !/<urlset(?:\s|>)/i.test(xml)) throw new Error(`${path} is not a sitemap leaf`);
    const leaf = locations(xml);
    if (!leaf.length) throw new Error(`${path} is empty`);
    urls.push(...leaf);
    documents.set(path, xml);
  }
  for (const path of only) {
    if (!documents.has(path)) throw new Error(`Sitemap index is missing ${path}`);
  }
  return { urls, documents };
}
