import type { PrintfulBindings } from "./printful-catalog.ts";
import type { PhotoAreaResult } from "./shop-printify-photo-area.ts";

export type PrintfulPhotoArea = {
  status: "connected";
  supplier: "Printful";
  productId: string;
  variantId: number;
  catalogProductId: number;
  printfileId: number;
  technique: string;
  provider: "Printful";
  country: null;
  position: string;
  width: number;
  height: number;
  dpi: number;
};
const obj = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
const pos = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const list = (x: unknown) =>
  Array.isArray(x) ? x.map(obj).filter((v): v is Record<string, unknown> => !!v) : [];
/** Only the template namespace, never a sync-product or sync-variant ID. */
export async function readPrintfulTemplatePhotoArea(
  bindings: PrintfulBindings,
  templateId: string,
  variantId: number,
  fetchImpl: typeof fetch = fetch,
): Promise<PhotoAreaResult> {
  if (!/^[1-9]\d{0,14}$/.test(templateId) || !pos(variantId)) return { status: "not_found" };
  const token = bindings.PRINTFUL_API_TOKEN?.trim();
  const store = bindings.PRINTFUL_STORE_ID?.trim() ?? "";
  if (!token || !/^[1-9]\d{0,14}$/.test(store)) return { status: "unconfigured" };
  const signal = AbortSignal.timeout(12_000);
  async function get(path: string, withStore = false) {
    const response = await fetchImpl("https://api.printful.com" + path, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        ...(withStore ? { "X-PF-Store-Id": store } : {}),
      },
      redirect: "manual",
      cache: "no-store",
      signal,
      credentials: "omit",
    });
    if (!response.ok) throw response.status;
    if (!response.headers.get("content-type")?.toLowerCase().includes("json")) throw 503;
    const envelope = obj(await response.json());
    if (envelope?.code !== 200) throw 503;
    return obj(envelope.result);
  }
  try {
    // Account-level token: send store context like the catalogue reader does,
    // otherwise Printful rejects the template read.
    const template = await get("/product-templates/" + templateId, true);
    if (!template || template.id !== Number(templateId)) return { status: "not_found" };
    if (
      !pos(template.product_id) ||
      !Array.isArray(template.available_variant_ids) ||
      !template.available_variant_ids.every(pos) ||
      !template.available_variant_ids.includes(variantId)
    )
      return { status: "unverified" };
    const placements = list(template.placements);
    if (
      !Array.isArray(template.placements) ||
      template.placements.length !== 1 ||
      placements.length !== 1
    )
      return { status: "unverified" };
    const position = placements[0].placement,
      technique = placements[0].technique_key;
    // Do not generate photographs as embroidery or guess an unspecified technique.
    if (
      typeof position !== "string" ||
      !/^[a-z0-9_-]{1,60}$/i.test(position) ||
      typeof technique !== "string" ||
      !["DTG", "DTF", "SUBLIMATION", "DIGITAL", "CUT-SEW"].includes(technique)
    )
      return { status: "unverified" };
    const info = await get(
      "/mockup-generator/printfiles/" +
        template.product_id +
        "?technique=" +
        encodeURIComponent(technique),
      true,
    );
    if (!info || info.product_id !== template.product_id) return { status: "unverified" };
    const variants = list(info.variant_printfiles).filter((x) => x.variant_id === variantId);
    if (variants.length !== 1) return { status: "unverified" };
    const fileId = obj(variants[0].placements)?.[position];
    if (!pos(fileId)) return { status: "unverified" };
    const files = list(info.printfiles).filter((x) => x.printfile_id === fileId);
    if (files.length !== 1) return { status: "unverified" };
    const { width, height, dpi } = files[0];
    if (
      !pos(width) ||
      !pos(height) ||
      width > 7000 ||
      height > 7000 ||
      width * height > 25_000_000 ||
      !pos(dpi) ||
      dpi > 1200
    )
      return { status: "unverified" };
    return {
      status: "connected",
      supplier: "Printful",
      productId: templateId,
      variantId,
      catalogProductId: template.product_id,
      printfileId: fileId,
      technique,
      provider: "Printful",
      country: null,
      position,
      width,
      height,
      dpi,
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
