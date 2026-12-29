/** Read-only Printful catalogue, fixed provider endpoints, no order/publish/write operations. */
export type PrintfulBindings = { PRINTFUL_API_TOKEN?: string; PRINTFUL_STORE_ID?: string };
export type PrintfulPreviewVariant = {
  retailCents?: number | null;
  catalogVariantId?: string;
  id: string;
  label: string;
  available: boolean | null;
};
export type PrintfulPreviewImage = { url: string; variantIds: string[]; label?: string };
export type PrintfulPreviewProduct = {
  id: string;
  title: string;
  image: string | null;
  variants: PrintfulPreviewVariant[];
  kind: "template" | "store";
  externalId: string | null;
  gallery?: PrintfulPreviewImage[];
};
type FailureStatus = "unconfigured" | "unauthorized" | "unavailable" | "incomplete";
/**
 * Allowlisted classification of Printful's error message — the raw message
 * itself is never propagated. "missing_scope": the private token was created
 * without the scope this endpoint needs (scopes cannot be added later, a new
 * token is required). "store_context": an account-level token call lacked a
 * usable store context (missing/unknown PRINTFUL_STORE_ID).
 */
export type PrintfulFailureReason = "missing_scope" | "store_context";
export type PrintfulFeed =
  | { status: "connected"; products: PrintfulPreviewProduct[]; variantsIncomplete?: boolean }
  /** httpStatus is the api.printful.com response status only — never a token or body. */
  | { status: FailureStatus; httpStatus?: number; reason?: PrintfulFailureReason };
export type PrintfulCatalogue = { templates: PrintfulFeed; store: PrintfulFeed };
const ORIGIN = "https://api.printful.com";
const LIMIT = 50;
const MAX_PRODUCTS = 1000;
const MAX_VARIANTS = 500;
const MAX_TEMPLATE_VARIANTS = 1000;
const ENRICH_LIMIT = 25;
const CONCURRENCY = 5;
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | null =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Obj) : null;
const int = (x: unknown): number | null =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
const pos = (x: unknown): number | null => {
  const n = int(x);
  return n && n > 0 ? n : null;
};
const text = (x: unknown, n = 200) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const external = (x: unknown) => text(x, 150) || null;

/** Only verified first-party product-preview images (never printable artwork, generic catalogue blanks or arbitrary URLs). */
export function printfulPreviewPhoto(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const u = new URL(value);
    if (
      u.protocol !== "https:" ||
      u.hostname !== "files.cdn.printful.com" ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      u.hash
    )
      return null;
    const template =
      /^\/upload\/product-templates\/[a-f0-9]{2}\/[a-f0-9]{32}(?:_[a-z0-9]{1,12})?(?:\.(?:png|jpe?g|webp))?$/i.test(
        u.pathname,
      );
    const filePreview =
      /^\/files\/[a-f0-9]{3}\/[a-f0-9]{32}_(?:preview|thumb)\.(?:png|jpe?g|webp)$/i.test(
        u.pathname,
      );
    return template || filePreview ? u.href : null;
  } catch {
    return null;
  }
}

type Template = {
  id: number;
  productId: number;
  title: string;
  image: string | null;
  ids: number[];
  externalId: string | null;
};
function templateRow(raw: unknown): Template | null {
  const x = obj(raw);
  if (
    !x ||
    !pos(x.id) ||
    !pos(x.product_id) ||
    !text(x.title) ||
    !Array.isArray(x.available_variant_ids) ||
    x.available_variant_ids.length > MAX_TEMPLATE_VARIANTS ||
    !x.available_variant_ids.every((v) => pos(v))
  )
    return null;
  const ids = [...new Set(x.available_variant_ids as number[])];
  return {
    id: x.id as number,
    productId: x.product_id as number,
    title: text(x.title),
    image: printfulPreviewPhoto(x.mockup_file_url),
    ids,
    externalId: external(x.external_product_id),
  };
}
type SyncRow = {
  id: number;
  title: string;
  image: string | null;
  externalId: string | null;
  ignored: boolean;
};
function addPreview(gallery: PrintfulPreviewImage[], url: string | null, variantId?: string) {
  if (!url) return;
  const found = gallery.find((image) => image.url === url);
  if (found) {
    if (variantId && !found.variantIds.includes(variantId)) found.variantIds.push(variantId);
    return;
  }
  if (gallery.length < 100) gallery.push({ url, variantIds: variantId ? [variantId] : [] });
}
function syncRow(raw: unknown): SyncRow | null {
  const x = obj(raw);
  if (!x || !pos(x.id) || !text(x.name)) return null;
  return {
    id: x.id as number,
    title: text(x.name),
    image: printfulPreviewPhoto(x.thumbnail_url),
    externalId: external(x.external_id),
    ignored: x.is_ignored === true,
  };
}
class CatalogError extends Error {
  readonly status: FailureStatus;
  readonly httpStatus?: number;
  readonly reason?: PrintfulFailureReason;
  constructor(status: FailureStatus, httpStatus?: number, reason?: PrintfulFailureReason) {
    super("Printful catalogue unavailable");
    this.status = status;
    this.httpStatus = httpStatus;
    this.reason = reason;
  }
}
/** Classify Printful's error envelope into an allowlisted reason; raw text stays here. */
function classifyError(envelope: Obj | null): PrintfulFailureReason | undefined {
  const error = obj(envelope?.error);
  const message = [text(error?.message, 300), text(envelope?.result, 300)].join(" ");
  if (/\bscope\b/i.test(message)) return "missing_scope";
  if (/store[_ ]?id|X-PF-Store/i.test(message)) return "store_context";
  return undefined;
}
function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new CatalogError("incomplete");
}
function failure(e: unknown): PrintfulFeed {
  if (e instanceof CatalogError) {
    return {
      status: e.status,
      ...(e.httpStatus ? { httpStatus: e.httpStatus } : {}),
      ...(e.reason ? { reason: e.reason } : {}),
    };
  }
  return { status: "unavailable" };
}
async function grouped<T, R>(items: readonly T[], worker: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCY)
    result.push(...(await Promise.all(items.slice(i, i + CONCURRENCY).map(worker))));
  return result;
}

/** All supplier reads share a bounded timeout. Public blank-product lookup does not send the merchant bearer token. */
export async function readPrintfulCatalogue(
  bindings: PrintfulBindings,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<PrintfulCatalogue> {
  const token = bindings.PRINTFUL_API_TOKEN?.trim();
  if (!token) return { templates: { status: "unconfigured" }, store: { status: "unconfigured" } };
  const storeId = bindings.PRINTFUL_STORE_ID?.trim() || "";
  const validStore = /^[1-9]\d{0,14}$/.test(storeId);
  const overall = AbortSignal.timeout(20_000);
  async function get(path: string, auth = true, store = false): Promise<Obj> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (auth) headers.Authorization = "Bearer " + token;
    if (store) headers["X-PF-Store-Id"] = storeId;
    const response = await fetchImpl(ORIGIN + path, {
      method: "GET",
      headers,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: overall,
    });
    if (!response.ok) {
      let reason: PrintfulFailureReason | undefined;
      try {
        reason = classifyError(obj(await response.json()));
      } catch {
        /* non-JSON error body: status alone still drives diagnostics */
      }
      throw new CatalogError(
        response.status === 401 || response.status === 403 ? "unauthorized" : "unavailable",
        response.status,
        reason,
      );
    }
    if (
      !/\bapplication\/(?:[a-z0-9.+-]+\+)?json\b/i.test(response.headers.get("content-type") ?? "")
    )
      throw new CatalogError("incomplete", response.status);
    const envelope = obj(await response.json());
    if (!envelope || envelope.code !== 200) {
      throw new CatalogError(
        "incomplete",
        typeof envelope?.code === "number" ? envelope.code : response.status,
      );
    }
    return envelope;
  }
  async function list<T>(
    path: string,
    nested: boolean,
    normalize: (x: unknown) => T | null,
    key: (x: T) => number,
    store = false,
    statusAll = false,
  ): Promise<T[]> {
    const rows: T[] = [];
    const ids = new Set<number>();
    let total: number | null = null;
    // Follow the page size Printful actually returns instead of demanding it
    // echo our requested limit: /store/products does not document limit/offset
    // and may page at its own default, which previously made the whole feed
    // "incomplete" despite a successful response.
    for (let offset = 0; offset < MAX_PRODUCTS; ) {
      const envelope = await get(
        path + "?limit=" + LIMIT + "&offset=" + offset + (statusAll ? "&status=all" : ""),
        true,
        store,
      );
      const paging = obj(envelope.paging);
      const result = nested ? obj(envelope.result)?.items : envelope.result;
      requireValid(
        paging &&
          Array.isArray(result) &&
          int(paging.total) !== null &&
          Number(paging.total) <= MAX_PRODUCTS &&
          (paging.offset === undefined || paging.offset === offset) &&
          result.length <= LIMIT,
      );
      if (total === null) total = Number(paging.total);
      requireValid(total === paging.total && rows.length + result.length <= total);
      for (const row of result) {
        const parsed = normalize(row);
        requireValid(parsed && !ids.has(key(parsed)));
        rows.push(parsed);
        ids.add(key(parsed));
      }
      if (rows.length === total) return rows;
      requireValid(result.length > 0);
      offset += result.length;
    }
    throw new CatalogError("incomplete");
  }
  async function templates(): Promise<PrintfulFeed> {
    try {
      // Templates are account-level: Printful documents X-PF-Store-Id only for
      // store endpoints, yet an account token may still demand store context.
      // Send it when configured, but if that is rejected (e.g. the configured
      // store ID is unknown to the account) retry once without it so a bad
      // store ID cannot take the template feed down with the store feed.
      let rows: Template[];
      try {
        rows = await list("/product-templates", true, templateRow, (x) => x.id, validStore);
      } catch (e) {
        if (
          !validStore ||
          !(e instanceof CatalogError) ||
          (e.httpStatus !== 400 && e.httpStatus !== 403)
        )
          throw e;
        rows = await list("/product-templates", true, templateRow, (x) => x.id, false);
      }
      const productIds = [...new Set(rows.map((x) => x.productId))].slice(0, ENRICH_LIMIT);
      const names = new Map<number, Map<number, string>>();
      await grouped(productIds, async (id) => {
        try {
          const r = obj((await get("/products/" + id, false)).result);
          if (obj(r?.product)?.id !== id || !Array.isArray(r?.variants) || r.variants.length > 2000)
            return;
          const map = new Map<number, string>();
          for (const raw of r.variants) {
            const v = obj(raw);
            const vid = pos(v?.id);
            if (!v || !vid || v.product_id !== id || map.has(vid)) continue;
            const label =
              [text(v.color, 80), text(v.size, 80)].filter(Boolean).join(" / ") ||
              text(v.name, 160);
            if (label) map.set(vid, label);
          }
          names.set(id, map);
        } catch {
          /* template remains real; unknown option labels are never fabricated */
        }
      });
      let variantsIncomplete = false;
      const products: PrintfulPreviewProduct[] = rows.map((row) => {
        const mapped = names.get(row.productId);
        const labels = new Set<string>();
        const variants: PrintfulPreviewVariant[] = row.ids.map((id) => {
          const name = mapped?.get(id);
          if (!name) variantsIncomplete = true;
          let label = name || "Variant #" + id;
          if (labels.has(label)) label += " (#" + id + ")";
          labels.add(label);
          // The template declares selectable IDs, not country-specific stock.
          return { id: String(id), label, available: null };
        });
        return {
          id: String(row.id),
          title: row.title,
          image: row.image,
          variants,
          kind: "template",
          externalId: row.externalId,
        };
      });
      return {
        status: "connected",
        products,
        ...(variantsIncomplete ? { variantsIncomplete: true } : {}),
      };
    } catch (e) {
      return failure(e);
    }
  }
  async function syncProducts(): Promise<PrintfulFeed> {
    if (!storeId) return { status: "unconfigured" };
    if (!validStore) return { status: "incomplete" };
    try {
      const rows = (await list("/store/products", false, syncRow, (x) => x.id, true, true)).filter(
        (row) => !row.ignored,
      );
      let variantsIncomplete = false;
      const products = await grouped(rows.slice(0, ENRICH_LIMIT), async (row) => {
        const result: PrintfulPreviewProduct = {
          id: "store:" + storeId + ":" + row.id,
          title: row.title,
          image: row.image,
          variants: [],
          kind: "store",
          externalId: row.externalId,
        };
        try {
          const data = obj((await get("/store/products/" + row.id, true, true)).result);
          const product = syncRow(data?.sync_product);
          requireValid(
            product?.id === row.id &&
              !product.ignored &&
              Array.isArray(data?.sync_variants) &&
              data.sync_variants.length <= MAX_VARIANTS,
          );
          result.title = product.title;
          result.image = product.image ?? row.image;
          const gallery: PrintfulPreviewImage[] = [];
          addPreview(gallery, result.image);
          const seen = new Set<number>();
          const labels = new Set<string>();
          for (const raw of data.sync_variants) {
            const v = obj(raw);
            const id = pos(v?.id);
            requireValid(v && id && v.sync_product_id === row.id && !seen.has(id));
            seen.add(id);
            if (v.is_ignored === true || v.synced !== true) continue;
            let label =
              [text(v.color, 80), text(v.size, 80)].filter(Boolean).join(" / ") ||
              text(v.name, 160);
            if (!label) {
              variantsIncomplete = true;
              continue;
            }
            if (labels.has(label)) label += " (#" + id + ")";
            labels.add(label);
            const unavailable = [
              "discontinued",
              "out_of_stock",
              "disabled",
              "not_available",
            ].includes(String(v.availability_status));
            const amount = String(v.retail_price ?? "");
            const cents = /^\d{1,5}(?:\.\d{1,2})?$/.test(amount)
              ? Math.round(Number(amount) * 100)
              : 0;
            const retailCents =
              v.currency === "EUR" && cents > 0 && cents <= 1000000 ? cents : null;
            result.variants.push({
              id: String(id),
              label,
              retailCents,
              ...(pos(v.variant_id) ? { catalogVariantId: String(v.variant_id) } : {}),
              available: unavailable ? false : v.availability_status === "active" ? true : null,
            });
            // Only a synced variant's explicitly typed, processed preview file.
            // Never use the printable design, generic blank product or source URL.
            if (Array.isArray(v.files))
              for (const rawFile of v.files.slice(0, 20)) {
                const file = obj(rawFile);
                if (file?.type !== "preview" || file.status !== "ok" || file.is_temporary === true)
                  continue;
                addPreview(
                  gallery,
                  printfulPreviewPhoto(file.preview_url) ??
                    printfulPreviewPhoto(file.thumbnail_url),
                  String(id),
                );
              }
          }
          if (gallery.length) {
            result.gallery = gallery;
            result.image = gallery[0].url;
          }
        } catch {
          result.variants = [];
          delete result.gallery;
          variantsIncomplete = true;
        }
        return result;
      });
      for (const row of rows.slice(ENRICH_LIMIT)) {
        variantsIncomplete = true;
        products.push({
          id: "store:" + storeId + ":" + row.id,
          title: row.title,
          image: row.image,
          variants: [],
          kind: "store",
          externalId: row.externalId,
        });
      }
      return {
        status: "connected",
        products,
        ...(variantsIncomplete ? { variantsIncomplete: true } : {}),
      };
    } catch (e) {
      return failure(e);
    }
  }
  const [templateFeed, storeFeed] = await Promise.all([templates(), syncProducts()]);
  return { templates: templateFeed, store: storeFeed };
}
