import type { PrintfulPhotoArea } from "./shop-printful-photo-area.ts";
import type { PrintifyBindings } from "./printify-catalog.ts";

export type PrintifyPhotoArea = {
  status: "connected";
  productId: string;
  variantId: number;
  blueprintId: number;
  providerId: number;
  provider: string;
  country: string | null;
  position: string;
  width: number;
  height: number;
};
export type PhotoAreaResult =
  | PrintifyPhotoArea
  | PrintfulPhotoArea
  | {
      status:
        | "unconfigured"
        | "unauthorized"
        | "unavailable"
        | "not_found"
        | "unverified"
        | "rate_limited";
    };
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const safeDimension = (v: unknown): v is number => positive(v) && v <= 7000;
const rows = (v: unknown) =>
  Array.isArray(v) ? v.map(obj).filter((r): r is Record<string, unknown> => !!r) : [];
const positionName = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z0-9_-]{1,60}$/i.test(v);

/** Only merchant-owned product + exact enabled variant, with an unambiguous single printable
 * position. Dimensions come from the provider's catalogue, not a mockup or a client request.
 * Provider location is informational, not a guarantee of EU production or safe-area bounds. */
export async function readPrintifyPhotoArea(
  bindings: PrintifyBindings,
  productId: string,
  variantId: number,
  fetchImpl: typeof fetch = fetch,
): Promise<PhotoAreaResult> {
  if (!/^[a-f0-9]{24}$/i.test(productId) || !positive(variantId)) return { status: "not_found" };
  const token = bindings.PRINTIFY_API_TOKEN?.trim();
  if (!token) return { status: "unconfigured" };
  const signal = AbortSignal.timeout(12_000);
  async function get(path: string) {
    const response = await fetchImpl("https://api.printify.com/v1" + path, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        "User-Agent": "Psipedia.sk",
      },
      cache: "no-store",
      redirect: "manual",
      signal,
    });
    if (!response.ok) throw response.status;
    if (!response.headers.get("content-type")?.toLowerCase().includes("json")) throw 503;
    return (await response.json()) as unknown;
  }
  try {
    const configured = bindings.PRINTIFY_SHOP_ID?.trim();
    if (configured && !/^[1-9]\d*$/.test(configured)) return { status: "unconfigured" };
    let shopId = Number(configured);
    if (!configured) {
      const data = await get("/shops.json");
      const shops = rows(data);
      if (!Array.isArray(data) || data.length !== 1 || shops.length !== 1 || !positive(shops[0].id))
        return { status: "unconfigured" };
      shopId = shops[0].id;
    }
    if (!positive(shopId)) return { status: "unconfigured" };
    const product = obj(await get(`/shops/${shopId}/products/${productId}.json`));
    if (
      !product ||
      product.id !== productId ||
      (product.shop_id !== undefined && product.shop_id !== shopId)
    )
      return { status: "not_found" };
    if (!positive(product.blueprint_id) || !positive(product.print_provider_id))
      return { status: "unverified" };
    const selected = rows(product.variants).filter((v) => v.id === variantId);
    if (
      selected.length !== 1 ||
      selected[0].is_enabled !== true ||
      selected[0].is_available !== true
    )
      return { status: "unverified" };
    const areas = rows(product.print_areas).filter(
      (a) => Array.isArray(a.variant_ids) && a.variant_ids.includes(variantId),
    );
    if (areas.length !== 1) return { status: "unverified" };
    const places = rows(areas[0].placeholders);
    // Do not guess which layer to replace on multi-position/multi-image products.
    if (
      !Array.isArray(areas[0].placeholders) ||
      areas[0].placeholders.length !== 1 ||
      places.length !== 1 ||
      !positionName(places[0].position) ||
      !Array.isArray(places[0].images) ||
      places[0].images.length !== 1 ||
      rows(places[0].images).length !== 1 ||
      (typeof places[0].decoration_method === "string" &&
        /embroidery/i.test(places[0].decoration_method))
    )
      return { status: "unverified" };
    const position = places[0].position;
    const base = `/catalog/blueprints/${product.blueprint_id}/print_providers/${product.print_provider_id}`;
    const catalogue = obj(await get(base + "/variants.json"));
    const variants = rows(catalogue?.variants).filter((v) => v.id === variantId);
    if (variants.length !== 1) return { status: "unverified" };
    const placeholders = rows(variants[0].placeholders).filter((p) => p.position === position);
    if (placeholders.length !== 1) return { status: "unverified" };
    const { width, height } = placeholders[0];
    if (
      typeof placeholders[0].decoration_method === "string" &&
      /embroidery/i.test(placeholders[0].decoration_method)
    )
      return { status: "unverified" };
    if (!safeDimension(width) || !safeDimension(height) || width * height > 25_000_000)
      return { status: "unverified" };
    const provider = obj(await get(`/catalog/print_providers/${product.print_provider_id}.json`));
    if (
      !provider ||
      provider.id !== product.print_provider_id ||
      typeof provider.title !== "string" ||
      !provider.title.trim()
    )
      return { status: "unverified" };
    const location = obj(provider.location);
    const country =
      typeof location?.country === "string" && /^[A-Z]{2}$/.test(location.country)
        ? location.country
        : null;
    return {
      status: "connected",
      productId,
      variantId,
      blueprintId: product.blueprint_id,
      providerId: product.print_provider_id,
      provider: provider.title.trim().slice(0, 150),
      country,
      position,
      width,
      height,
    };
  } catch (e) {
    return {
      status:
        e === 401 || e === 403
          ? "unauthorized"
          : e === 429
            ? "rate_limited"
            : e === 404
              ? "not_found"
              : "unavailable",
    };
  }
}

/** Fit the draft motif in the actual printable rectangle. 10% margin per side is
 * an illustrative choice only; the true print-safe area still needs verification.
 * No interpolation of the source photo beyond its selected crop. */
export function supplierDraftLayout(width: number, height: number, sourcePixels: number) {
  if (
    !safeDimension(width) ||
    !safeDimension(height) ||
    width * height > 25_000_000 ||
    !Number.isFinite(sourcePixels) ||
    sourcePixels < 600
  )
    return null;
  const scale = Math.min((width * 0.8) / 480, (height * 0.8) / 560, sourcePixels / 388, 2400 / 388);
  const photoPixels = Math.floor(388 * scale);
  if (photoPixels < 600) return null;
  const motifWidth = Math.round((480 * photoPixels) / 388),
    motifHeight = Math.round((560 * photoPixels) / 388);
  return {
    photoPixels,
    motifWidth,
    motifHeight,
    left: Math.floor((width - motifWidth) / 2),
    top: Math.floor((height - motifHeight) / 2),
  };
}
