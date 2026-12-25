/** Read-only Printify merchant catalogue. Never sends orders, writes or publishes products. */
const API = "https://api.printify.com/v1";
const PAGE_LIMIT = 25;
const MAX_PAGES = 10;
const MAX_SHOPS = 10;
// Bound optional reads, but never spend a second request on one product before
// every coverless product has had its first chance.
const MAX_EXTRA_REQUESTS = 36;
const EXTRA_CONCURRENCY = 6;
const MAX_PRODUCT_IMAGES = 100;
type Obj = Record<string, unknown>;
export type PrintifyVariant = {
  id: number;
  title: string;
  priceCents: number | null;
  costCents: number | null;
  enabled: boolean;
  available: boolean | null;
  isDefault: boolean;
};
export type PrintifyImage = { src: string; variantIds: number[]; isDefault: boolean; position: string };
export type PrintifyProduct = {
  id: string;
  title: string;
  description?: string;
  /** Optional catalogue identifiers, supplied by the merchant product API. */
  blueprintId?: number;
  printProviderId?: number;
  visible: boolean | null;
  locked: boolean;
  variants: PrintifyVariant[];
  images: PrintifyImage[];
};
export type PrintifyShop = { id: number; title: string; channel: string };
export type PrintifyCatalogue =
  | { status: "unconfigured" | "unauthorized" | "unavailable" | "choose_shop" | "incomplete"; shops?: PrintifyShop[]; diagnostic?: string }
  | { status: "connected"; shop: PrintifyShop; products: PrintifyProduct[]; currency: string | null };
export type PrintifyBindings = {
  PRINTIFY_API_TOKEN?: string;
  PRINTIFY_SHOP_ID?: string;
  /** Set only after verifying the currency in the merchant account. */
  PRINTIFY_PRICE_CURRENCY?: string;
};
const obj = (x: unknown): Obj | null =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? x as Obj : null;
const int = (x: unknown): number | null =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const pos = (x: unknown): number | null => { const n = int(x); return n && n > 0 ? n : null; };
const text = (x: unknown, n = 200) => typeof x === "string" ? x.trim().slice(0, n) : "";
const bool = (x: unknown): boolean | null => typeof x === "boolean" ? x : null;
function supplierDescription(input:unknown) {
  if(typeof input!=="string")return "";
  return input.slice(0,20000)
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi,"")
    .replace(/<\/?(?:p|br|div|li|ul|ol)\b[^>]*>/gi,"\n")
    .replace(/<[^<>]*>/g,"")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g,x=>({"&nbsp;":" ","&amp;":"&","&lt;":"<","&gt;":">","&quot;":"\"","&#39;":"'"} as Record<string,string>)[x]??x)
    .replace(/\n{3,}/g,"\n\n").trim().slice(0,5000);
}

function safeMockupUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    // Keep private catalogue rendering restricted to first-party Printify mockups.
    return url.protocol === "https:" && url.hostname === "images.printify.com" &&
      !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}
export function normalizePrintifyProduct(input: unknown, expectedShop: number): PrintifyProduct | null {
  const x = obj(input);
  if (!x || typeof x.id !== "string" || !/^[a-f0-9]{24}$/i.test(x.id) ||
      (x.shop_id !== undefined && x.shop_id !== expectedShop) || !text(x.title)) return null;
  if (!Array.isArray(x.variants) || (x.images != null && !Array.isArray(x.images))) return null;
  const variants = new Map<number, PrintifyVariant>();
  for (const raw of x.variants) {
    const v = obj(raw);
    if (!v) continue;
    const id = pos(v.id);
    if (!id || !text(v.title) || variants.has(id)) continue;
    variants.set(id, {
      id, title: text(v.title), priceCents: int(v.price), costCents: int(v.cost),
      enabled: v.is_enabled === true, available: bool(v.is_available), isDefault: v.is_default === true,
    });
  }
  const images = normalizeImages(x.images, new Set(variants.keys()));
  const blueprintId=pos(x.blueprint_id),printProviderId=pos(x.print_provider_id);
  return { ...(blueprintId?{blueprintId}:{}), ...(printProviderId?{printProviderId}:{}), id: x.id, title: text(x.title), description:supplierDescription(x.description), visible: bool(x.visible), locked: x.is_locked === true, variants: [...variants.values()], images };
}

function normalizeImages(input: unknown, variantIds: Set<number>, selectedOnly = false): PrintifyImage[] {
  if (!Array.isArray(input)) return [];
  const images = new Map<string, PrintifyImage>();
  for (const raw of input.slice(0, 1000)) {
    const i = obj(raw);
    const src = safeMockupUrl(i?.src);
    if (!i || !src || (selectedOnly && (i.selected !== true || i.type !== "GENERATED"))) continue;
    const ids = Array.isArray(i.variant_ids)
      ? i.variant_ids.filter((id): id is number => typeof id === "number" && variantIds.has(id)) : [];
    // Repeated supplier URLs may explicitly represent several selected variants.
    const existing = images.get(src);
    if (existing) {
      existing.variantIds = [...new Set([...existing.variantIds, ...ids])];
      existing.isDefault ||= i.is_default === true;
      continue;
    }
    if (images.size >= MAX_PRODUCT_IMAGES) continue;
    images.set(src, {src, variantIds: [...new Set(ids)], isDefault: i.is_default === true, position: text(i.position, 50)});
  }
  return [...images.values()];
}
function productMockup(image: PrintifyImage, productId: string): boolean {
  return new URL(image.src).pathname.startsWith("/mockup/" + productId + "/");
}

function normalizeShops(input: unknown): PrintifyShop[] | null {
  if (!Array.isArray(input) || input.length > MAX_SHOPS) return null;
  const shops = new Map<number, PrintifyShop>();
  for (const raw of input) {
    const s = obj(raw);
    const id = pos(s?.id);
    if (!s || !id || !text(s.title) || shops.has(id)) return null;
    shops.set(id, { id, title: text(s.title), channel: text(s.sales_channel, 50) });
  }
  return [...shops.values()];
}
class CatalogueError extends Error {
  readonly status: "unauthorized" | "unavailable" | "incomplete";
  readonly diagnostic?: string;
  constructor(status: "unauthorized" | "unavailable" | "incomplete", diagnostic?: string) {
    super("Printify catalogue unavailable");
    this.status = status;
    this.diagnostic = diagnostic;
  }
}
/** Request only fixed first-party API URLs. The credential never enters render data or error messages. */
export async function readPrintifyCatalogue(bindings: PrintifyBindings, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<PrintifyCatalogue> {
  const token = bindings.PRINTIFY_API_TOKEN?.trim();
  if (!token) return { status: "unconfigured" };
  const rawCurrency = bindings.PRINTIFY_PRICE_CURRENCY?.trim().toUpperCase();
  const currency = rawCurrency && ["EUR", "USD", "GBP", "CZK", "PLN"].includes(rawCurrency) ? rawCurrency : null;
  let stage = "shops";
  async function get(path: string, extraSignal?: AbortSignal): Promise<unknown> {
    stage = path === "/shops.json" ? "shops" : "products";
    const response = await fetchImpl(API + path, {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "Psipedia.sk" },
      redirect: "manual", cache: "no-store", signal: extraSignal ?? AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 403) throw new CatalogueError("unauthorized");
    if (!response.ok) throw new CatalogueError("unavailable", `${stage}: HTTP ${response.status}`);
    const contentType = response.headers.get("content-type");
    if (!contentType?.toLowerCase().includes("application/json") && !contentType?.toLowerCase().includes("+json")) throw new CatalogueError("unavailable", `${stage}: non-JSON response`);
    try { return await response.json(); } catch { throw new CatalogueError("unavailable", `${stage}: invalid JSON`); }
  }
  try {
    const shops = normalizeShops(await get("/shops.json"));
    if (!shops) return { status: "incomplete" };
    const configured = bindings.PRINTIFY_SHOP_ID?.trim();
    const shop = configured ? shops.find((s) => String(s.id) === configured) : shops.length === 1 ? shops[0] : undefined;
    if (!shop) return { status: "choose_shop", shops };
    const products = new Map<string, PrintifyProduct>();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = obj(await get(`/shops/${shop.id}/products.json?limit=${PAGE_LIMIT}&page=${page}`));
      if (!result || !Array.isArray(result.data) || result.current_page !== page ||
          !pos(result.last_page) || result.data.length > PAGE_LIMIT) return { status: "incomplete" };
      for (const item of result.data) {
        const product = normalizePrintifyProduct(item, shop.id);
        if (!product || products.has(product.id)) return { status: "incomplete" };
        products.set(product.id, product);
      }
      if (page >= Number(result.last_page)) {
        // Draft list rows often omit their generated mockups entirely. The
        // old first-twelve cutoff made every older draft permanently photoless.
        // Query the supplier selection endpoint for missing covers first; use
        // product details only as a fallback, and enrich one-photo galleries
        // with remaining budget. All requests stay read-only and first-party.
        const signal = AbortSignal.timeout(15_000);
        let budget = MAX_EXTRA_REQUESTS;
        function usable(p: PrintifyProduct, images = p.images) {
          const enabled = new Set(p.variants.filter(v => v.enabled).map(v => v.id));
          return images.filter(i => productMockup(i,p.id) &&
            (!i.variantIds.length || i.variantIds.some(id => enabled.has(id))));
        }
        function merge(p: PrintifyProduct, images: PrintifyImage[]) {
          const entries = new Map(usable(p).map(i => [i.src,i]));
          for (const i of usable(p, images)) {
            const existing = entries.get(i.src);
            if (existing) {
              existing.variantIds = [...new Set([...existing.variantIds,...i.variantIds])];
              existing.isDefault ||= i.isDefault;
            } else if (entries.size < MAX_PRODUCT_IMAGES) entries.set(i.src,i);
          }
          if (entries.size) p.images = [...entries.values()];
        }
        async function selection(p: PrintifyProduct) {
          const ids = new Set(p.variants.map(v => v.id));
          const path = `/shops/${shop!.id}/products/${p.id}/mockup-selection.json`;
          try { merge(p, normalizeImages(await get(path,signal),ids,true)); }
          catch {/* Verified snapshot remains available. */}
        }
        async function detail(p: PrintifyProduct) {
          const path = `/shops/${shop!.id}/products/${p.id}.json`;
          try {
            const info = normalizePrintifyProduct(await get(path,signal),shop!.id);
            if (info?.id !== p.id) return;
            if(!p.description && info.description) p.description=info.description;
            if(!p.blueprintId && info.blueprintId && (!p.printProviderId || p.printProviderId===info.printProviderId)) p.blueprintId=info.blueprintId;
            if(!p.printProviderId && info.printProviderId && (!p.blueprintId || p.blueprintId===info.blueprintId)) p.printProviderId=info.printProviderId;
            merge(p,info.images);
          } catch {/* Optional enrichment cannot fail the catalogue. */}
        }
        async function run(rows: PrintifyProduct[], read: (p: PrintifyProduct) => Promise<void>) {
          for (let i=0;i<rows.length && budget>0 && !signal.aborted;i+=EXTRA_CONCURRENCY) {
            const batch=rows.slice(i,i+Math.min(EXTRA_CONCURRENCY,budget));
            budget-=batch.length;
            await Promise.all(batch.map(read));
          }
        }
        const all=[...products.values()];
        const coverless=all.filter(p=>usable(p).length===0);
        const sparse=all.filter(p=>usable(p).length===1);
        await run(coverless,selection);
        await run(coverless.filter(p=>usable(p).length===0),detail);
        await run(sparse,detail);
        await run(sparse.filter(p=>usable(p).length<2),selection);
        return {status:"connected",shop,products:[...products.values()],currency};
      }
      // Never follow a returned URL, which could send the merchant bearer token elsewhere.
    }
    return { status: "incomplete" };
  } catch (e) {
    // Don't return/log response bodies, raw URLs, headers, stack traces or the token.
    if (e instanceof CatalogueError) return { status: e.status, ...(e.diagnostic ? { diagnostic: e.diagnostic } : {}) };
    const kind = e instanceof Error ? (["AbortError", "TimeoutError", "TypeError", "NetworkError"].includes(e.name) ? e.name : "request error") : "request error";
    return { status: "unavailable", diagnostic: `${stage}: ${kind}` };
  }
}

