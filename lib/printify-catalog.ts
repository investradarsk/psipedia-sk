/** Read-only Printify merchant catalogue. Never sends orders, writes or publishes products. */
const API = "https://api.printify.com/v1";
// Printify caps the product list at 50 rows per page, so a larger catalogue
// needs more pages, not a larger limit. The product cap is the real bound:
// 1,500 products is 30 full pages, or 60 pages at the legacy 25-row size
// observed from this shop, plus one empty probe page that confirms the end
// when the last reported page is exactly full.
const PAGE_LIMIT = 50;
const LEGACY_PAGE_LIMIT = 25;
const MAX_PRODUCTS = 1500;
const MAX_PAGES = MAX_PRODUCTS / LEGACY_PAGE_LIMIT + 1;
// Pages the supplier already reported are fetched in small parallel batches
// instead of one round trip per page: 30 pages become 10 rounds, and even a
// full 1,500-product read stays far below Printify's 600 requests/minute
// account limit. Probing past the reported end stays sequential, because
// that end is unknown and speculative pages would be wasted requests.
const PAGE_CONCURRENCY = 3;
// One shared deadline for the whole page walk, on top of the per-request
// timeout, so a slow supplier cannot hold a catalogue read open for
// MAX_PAGES sequential timeouts.
const PAGE_WALK_TIMEOUT_MS = 45_000;
const MAX_SHOPS = 10;
// Bound optional reads, but never spend a second request on one product before
// every coverless product has had its first chance.
const MAX_EXTRA_REQUESTS = 36;
const LARGE_CATALOGUE_EXTRA_REQUESTS = 12;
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
  | { status: "connected"; shop: PrintifyShop; products: PrintifyProduct[]; currency: string | null; refreshError?: boolean };
export type PrintifyBindings = {
  PRINTIFY_API_TOKEN?: string;
  PRINTIFY_SHOP_ID?: string;
  /** Set only after verifying the currency in the merchant account. */
  PRINTIFY_PRICE_CURRENCY?: string;
};
export type PrintifyMockupCache = {
  get(shopId: number, productId: string): Promise<unknown>;
  set(shopId: number, productId: string, images: PrintifyImage[]): Promise<void>;
  getCatalogue?(shopId: number): Promise<unknown>;
  setCatalogue?(shopId: number, updates: Record<string, PrintifyImage[]>): Promise<void>;
};
type CatalogueOptions = {
  mockupCache?: PrintifyMockupCache; enrichMockups?: boolean;
  refreshMissing?: { slot: number; include: (product: PrintifyProduct) => boolean };
  refreshRange?: {
    offset: number; include: (product: PrintifyProduct) => boolean;
    needsMockups?: (product: PrintifyProduct) => boolean;
    preferredImage?: (product: PrintifyProduct, image: PrintifyImage) => boolean;
  };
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
    if (i.variant_ids !== undefined && !Array.isArray(i.variant_ids)) continue;
    const ids = Array.isArray(i.variant_ids)
      ? i.variant_ids.filter((id): id is number => typeof id === "number" && variantIds.has(id)) : [];
    // A known association must never become an unassociated cover merely
    // because none of its variant IDs belong to this current product.
    if (Array.isArray(i.variant_ids) && i.variant_ids.length && !ids.length) continue;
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
/** A cache is an optimization, never a source of credentials or arbitrary URLs. */
export function validCachedPrintifyMockups(value: unknown, productId: string): PrintifyImage[] {
  if (!Array.isArray(value) || value.length > MAX_PRODUCT_IMAGES) return [];
  const rows: PrintifyImage[] = [];
  for (const raw of value) {
    const i = obj(raw);
    const src = safeMockupUrl(i?.src);
    if (!i || !src || !Array.isArray(i.variantIds) ||
        !i.variantIds.every(id => typeof id === "number" && !!pos(id))) continue;
    const image = { src, variantIds: [...new Set(i.variantIds)] as number[], isDefault: i.isDefault === true, position: text(i.position,50) };
    if (productMockup(image, productId)) rows.push(image);
  }
  return rows;
}
async function cachedImages(cache: PrintifyMockupCache | undefined, shopId: number, productId: string) {
  try { return validCachedPrintifyMockups(await cache?.get(shopId,productId),productId); }
  catch { return []; }
}
async function cacheImages(cache: PrintifyMockupCache | undefined, shopId: number, productId: string, images: PrintifyImage[]) {
  if (!images.length) return;
  try { await cache?.set(shopId,productId,validCachedPrintifyMockups(images,productId)); }
  catch { /* Optional cache failure must not stop supplier reads. */ }
}
function nextPageHint(value: unknown, expected: number): boolean {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value, API);
    return url.protocol === "https:" && url.hostname === "api.printify.com" &&
      !url.username && !url.password && !url.port && url.searchParams.get("page") === String(expected);
  } catch { return false; }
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
export async function readPrintifyCatalogue(bindings: PrintifyBindings, fetchImpl: typeof fetch = (input, init) => fetch(input, init), options: CatalogueOptions = {}): Promise<PrintifyCatalogue> {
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
    let maxReportedTotal = 0, maxReportedLastPage = 1;
    let finished = false;
    const pageDeadline = AbortSignal.timeout(PAGE_WALK_TIMEOUT_MS);
    // Page 1 is read alone so a small catalogue never spends speculative
    // requests. After that, pages inside the reported range are fetched in
    // parallel batches but always validated and inserted in page order, so
    // ordering, duplicate detection and every fail-closed check below behave
    // exactly as the old sequential walk. A batch page past a terminal or
    // invalid earlier page is discarded unread, including its fetch error.
    for (let page = 1; page <= MAX_PAGES && !finished;) {
      const batchSize =
        page === 1
          ? 1
          : page <= maxReportedLastPage
            ? Math.min(PAGE_CONCURRENCY, maxReportedLastPage - page + 1)
            : 1;
      const batchPages = Array.from({ length: batchSize }, (_, i) => page + i);
      const settled = await Promise.allSettled(
        batchPages.map((batchPage) =>
          get(
            `/shops/${shop.id}/products.json?limit=${PAGE_LIMIT}&page=${batchPage}`,
            AbortSignal.any([AbortSignal.timeout(15_000), pageDeadline]),
          ),
        ),
      );
      for (const [index, outcome] of settled.entries()) {
        const currentPage = batchPages[index];
        if (outcome.status === "rejected") throw outcome.reason;
        const result = obj(outcome.value);
        if (!result || !Array.isArray(result.data) || result.current_page !== currentPage ||
            !pos(result.last_page) || result.data.length > PAGE_LIMIT) return { status: "incomplete", diagnostic: "products: invalid pagination" };
        const perPage = result.per_page === undefined ? null : pos(result.per_page);
        const total = result.total === undefined ? null : int(result.total);
        if ((result.per_page !== undefined && (!perPage || perPage > PAGE_LIMIT || result.data.length > perPage)) ||
            (result.total !== undefined && total === null))
          return { status: "incomplete", diagnostic: "products: invalid total or page size" };
        maxReportedTotal = Math.max(maxReportedTotal, total ?? 0);
        maxReportedLastPage = Math.max(maxReportedLastPage, Number(result.last_page));
        if (maxReportedLastPage > MAX_PAGES || maxReportedTotal > MAX_PRODUCTS)
          return { status: "incomplete", diagnostic: "products: pagination safety limit" };
        if (!result.data.length && (currentPage <= maxReportedLastPage && currentPage !== 1 || products.size < maxReportedTotal))
          return { status: "incomplete", diagnostic: "products: missing reported results" };
        for (const item of result.data) {
          const product = normalizePrintifyProduct(item, shop.id);
          if (!product || products.has(product.id)) return { status: "incomplete", diagnostic: "products: invalid or duplicate product" };
          products.set(product.id, product);
        }
        // The reported total can understate the real catalogue, so the cap
        // is enforced on rows actually read, never by silently truncating.
        if (products.size > MAX_PRODUCTS)
          return { status: "incomplete", diagnostic: "products: pagination safety limit" };
        const reportedMore = currentPage < maxReportedLastPage || products.size < maxReportedTotal || nextPageHint(result.next_page_url,currentPage+1);
        // A full page, including the legacy 25-row response observed in the shop,
        // can understate last_page/total. Probe the next fixed page; never follow
        // provider-returned URLs. A short nonempty last page or an empty probe
        // confirms exhaustion. Underreported totals are not allowed to hide rows.
        const full = result.data.length === (perPage ?? PAGE_LIMIT) ||
          result.data.length === PAGE_LIMIT || result.data.length === LEGACY_PAGE_LIMIT;
        if (!reportedMore && !full) { finished = true; break; }
        if (!result.data.length) return { status: "incomplete", diagnostic: "products: empty nonterminal page" };
      }
      page += batchSize;
    }
    if (!finished || products.size < maxReportedTotal) return { status: "incomplete", diagnostic: "products: incomplete pagination" };
        // Draft list rows often omit their generated mockups entirely. The
        // old first-twelve cutoff made every older draft permanently photoless.
        // Query the supplier selection endpoint for missing covers first; use
        // product details only as a fallback, and enrich one-photo galleries
        // with remaining budget. All requests stay read-only and first-party.
        const signal = AbortSignal.timeout(15_000);
        let budget = options.refreshRange ? LARGE_CATALOGUE_EXTRA_REQUESTS : products.size > MAX_EXTRA_REQUESTS ? LARGE_CATALOGUE_EXTRA_REQUESTS : MAX_EXTRA_REQUESTS;
        let refreshError = false;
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
        const catalogueUpdates: Record<string, PrintifyImage[]> = {};
        const all=[...products.values()];
        // One shop-scoped cache lookup, independent of catalogue size. The current supplier
        // list defines product identity and enabled variants; cached URLs are only enrichment.
        try {
          const snapshot = obj(await options.mockupCache?.getCatalogue?.(shop.id));
          if (snapshot) for (const p of all) {
            merge(p, validCachedPrintifyMockups(snapshot[p.id], p.id));
          }
        } catch { if(options.refreshRange||options.refreshMissing)refreshError=true; }
        // Bearer preview merges already observed galleries; it may never trigger extra
        // mockup-selection/detail reads or write the durable snapshot.
        if (options.enrichMockups === false) return {status:"connected",shop,products:all,currency};
        const needsCover = (p: PrintifyProduct) => options.refreshRange?.needsMockups?.(p) ?? usable(p).length===0;
        async function saveObserved(p: PrintifyProduct) {
          const images = usable(p);
          const preferred = options.refreshRange?.preferredImage;
          if(preferred)images.sort((a,b)=>Number(preferred(p,b))-Number(preferred(p,a)));
          if (!images.length) return;
          if (options.mockupCache?.setCatalogue) catalogueUpdates[p.id] = images;
          else await cacheImages(options.mockupCache,shop!.id,p.id,images);
        }
        async function selection(p: PrintifyProduct) {
          const ids = new Set(p.variants.map(v => v.id));
          const path = `/shops/${shop!.id}/products/${p.id}/mockup-selection.json`;
          const cached=await cachedImages(options.mockupCache,shop!.id,p.id);
          if(cached.length){merge(p,cached);if(!needsCover(p)){if(options.refreshRange)await saveObserved(p);return;}}
          try {
            merge(p, normalizeImages(await get(path,signal),ids,true));
            await saveObserved(p);
          } catch(e) {if((options.refreshRange||options.refreshMissing) && !(e instanceof CatalogueError && e.diagnostic?.includes("HTTP 404")))refreshError=true;}
        }
        async function detail(p: PrintifyProduct) {
          const path = `/shops/${shop!.id}/products/${p.id}.json`;
          const cached=await cachedImages(options.mockupCache,shop!.id,p.id);
          if(cached.length){merge(p,cached);if(options.refreshRange?!needsCover(p):usable(p).length>=2){if(options.refreshRange)await saveObserved(p);return;}}
          try {
            const info = normalizePrintifyProduct(await get(path,signal),shop!.id);
            if (info?.id !== p.id) return;
            if(!p.description && info.description) p.description=info.description;
            if(!p.blueprintId && info.blueprintId && (!p.printProviderId || p.printProviderId===info.printProviderId)) p.blueprintId=info.blueprintId;
            if(!p.printProviderId && info.printProviderId && (!p.blueprintId || p.blueprintId===info.blueprintId)) p.printProviderId=info.printProviderId;
            merge(p,info.images);
            await saveObserved(p);
          } catch(e) {if((options.refreshRange||options.refreshMissing) && !(e instanceof CatalogueError && e.diagnostic?.includes("HTTP 404")))refreshError=true;}
        }
        async function run(rows: PrintifyProduct[], read: (p: PrintifyProduct) => Promise<void>) {
          for (let i=0;i<rows.length && budget>0 && !signal.aborted && !refreshError;i+=EXTRA_CONCURRENCY) {
            const batch=rows.slice(i,i+Math.min(EXTRA_CONCURRENCY,budget));
            budget-=batch.length;
            await Promise.all(batch.map(read));
          }
        }
        const eligibleMissing = options.refreshMissing ? all.filter(p=>options.refreshMissing!.include(p)&&needsCover(p)).sort((a,b)=>a.id.localeCompare(b.id)) : [];
        // Rotate bounded background batches; unresolved products must not block later ones.
        const start = eligibleMissing.length ? (Math.floor(options.refreshMissing!.slot)*6)%eligibleMissing.length : 0;
        const target = options.refreshRange
          ? all.filter(options.refreshRange.include).sort((a,b)=>a.id.localeCompare(b.id)).slice(options.refreshRange.offset,options.refreshRange.offset+6)
          : options.refreshMissing ? [...eligibleMissing.slice(start),...eligibleMissing.slice(0,start)].slice(0,6) : all;
        const coverless=target.filter(needsCover);
        const sparse=(options.refreshRange||options.refreshMissing)?[]:target.filter(p=>usable(p).length===1);
        // Selection reads alone can exhaust the whole budget on a large
        // catalogue, leaving new drafts (whose mockups are often only in the
        // product detail) permanently photoless. Fall back per product,
        // counting both reads against the same bounded budget.
        let coverRequests=0;
        for(let i=0;i<coverless.length&&coverRequests<budget&&!signal.aborted&&!refreshError;i+=EXTRA_CONCURRENCY){
          const batch=coverless.slice(i,i+EXTRA_CONCURRENCY);
          await Promise.all(batch.map(async p=>{
            if(coverRequests>=budget||refreshError)return;
            coverRequests++;await selection(p);
            if(needsCover(p)&&!refreshError&&coverRequests<budget){coverRequests++;await detail(p);}
          }));
        }
        budget-=coverRequests;
        await run(sparse,detail);
        await run(sparse.filter(p=>usable(p).length<2),selection);
        try {
          if (Object.keys(catalogueUpdates).length) await options.mockupCache?.setCatalogue?.(shop.id,catalogueUpdates);
        } catch { if(options.refreshRange||options.refreshMissing)refreshError=true; }
        return {status:"connected",shop,products:[...products.values()],currency,...((options.refreshRange||options.refreshMissing)&&refreshError?{refreshError:true}:{})};
  } catch (e) {
    // Don't return/log response bodies, raw URLs, headers, stack traces or the token.
    if (e instanceof CatalogueError) return { status: e.status, ...(e.diagnostic ? { diagnostic: e.diagnostic } : {}) };
    const kind = e instanceof Error ? (["AbortError", "TimeoutError", "TypeError", "NetworkError"].includes(e.name) ? e.name : "request error") : "request error";
    return { status: "unavailable", diagnostic: `${stage}: ${kind}` };
  }
}


export type PrintifyMockupResult =
  | { status: "connected"; images: PrintifyImage[] }
  | { status: "not_found" | "unconfigured" | "unauthorized" | "unavailable" | "rate_limited" };

/** Read one private product's actual selected mockups lazily. Identity is scoped
 * to the configured merchant shop, and no caller-supplied URLs are accepted. */
export async function readPrintifyProductMockups(
  bindings: PrintifyBindings,
  productId: string,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  cache?: PrintifyMockupCache,
): Promise<PrintifyMockupResult> {
  if (!/^[a-f0-9]{24}$/i.test(productId)) return { status: "not_found" };
  const token=bindings.PRINTIFY_API_TOKEN?.trim();
  if (!token) return {status:"unconfigured"};
  const signal=AbortSignal.timeout(12_000);
  async function get(path: string) {
    const response=await fetchImpl(API+path, {
      method:"GET", headers:{Authorization:"Bearer "+token,Accept:"application/json","User-Agent":"Psipedia.sk"},
      cache:"no-store",redirect:"manual",signal,
    });
    if (!response.ok) return {status:response.status, data:null};
    if (!response.headers.get("content-type")?.toLowerCase().includes("json")) return {status:503,data:null};
    try {return {status:response.status,data:await response.json() as unknown};}
    catch {return {status:503,data:null};}
  }
  const statusOf=(code:number): PrintifyMockupResult =>
    ({status:code===401||code===403?"unauthorized":code===429?"rate_limited":code===404?"not_found":"unavailable"});
  try {
    const configured=bindings.PRINTIFY_SHOP_ID?.trim();
    // A configured numeric ID is already the private merchant scope. If it is
    // absent, resolve the shop from the authenticated shop list, never a URL param.
    let shopId=configured && /^\d+$/.test(configured)?pos(Number(configured)):null;
    if(configured&&!shopId)return {status:"unconfigured"};
    if(!shopId){
      const response=await get("/shops.json");
      if(response.status!==200)return statusOf(response.status);
      const shops=normalizeShops(response.data);
      if(!shops||shops.length!==1)return {status:"unconfigured"};
      shopId=shops[0].id;
    }
    const cached=await cachedImages(cache,shopId,productId);
    if(cached.length)return {status:"connected",images:cached};
    const path=`/shops/${shopId}/products/${productId}`;
    const selected=await get(path+"/mockup-selection.json");
    if (selected.status === 401 || selected.status === 403 || selected.status === 429) return statusOf(selected.status);
    if (selected.status === 200 && Array.isArray(selected.data)) {
      // The endpoint itself is scoped to the merchant shop and product; keep
      // only actual selected generated mockups and explicit numeric IDs.
      const rows=selected.data.filter(raw=>{
        const item=obj(raw);
        return item && (item.variant_ids===undefined || Array.isArray(item.variant_ids) &&
          item.variant_ids.every(id=>typeof id==="number"&&!!pos(id)));
      });
      const ids=new Set(rows.flatMap(raw=>{
        const row=obj(raw);return Array.isArray(row?.variant_ids)?row.variant_ids as number[]:[];
      }));
      const images=normalizeImages(rows,ids,true).filter(i=>productMockup(i,productId));
      if(images.length){await cacheImages(cache,shopId,productId,images);return {status:"connected",images};}
    }
    // A malformed/empty selection may still have valid product-detail photos.
    // Avoid secondary requests after rate limit, auth or upstream outages.
    if(selected.status!==200&&selected.status!==404)return statusOf(selected.status);
    const detail=await get(path+".json");
    if(detail.status!==200)return statusOf(detail.status);
    const product=normalizePrintifyProduct(detail.data,shopId);
    if(product?.id!==productId)return {status:"not_found"};
    const images=product.images.filter(i=>productMockup(i,productId));
    await cacheImages(cache,shopId,productId,images);
    return {status:"connected",images};
  } catch {return {status:"unavailable"};}
}
