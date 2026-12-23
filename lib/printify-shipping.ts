import type { PrintifyBindings, PrintifyCatalogue, PrintifyProduct } from "./printify-catalog";

/**
 * Standard supplier catalogue profile for Slovakia. Deliberately not a
 * checkout quote, customer fee, order endpoint, exchange rate or VAT estimate.
 * Official API: https://developers.printify.com/#retrieve-shipping-information
 * The endpoint requires catalog.read; no broader token access is requested here.
 */
export type PrintifyShippingMoney = { currency: string; minorUnits: number };
export type PrintifyShippingVariant = {
  variantId: string; label: string; match: "SK" | "REST_OF_THE_WORLD";
  firstItem: PrintifyShippingMoney; additionalItem: PrintifyShippingMoney;
};
export type PrintifyShippingProduct = {
  productId: string; title: string;
  status: "available" | "partial" | "unknown" | "unauthorized" | "unavailable";
  /** Standard supplier shipping timeframe if supplied, not a delivery guarantee. */
  handlingDays: number | null;
  variants: PrintifyShippingVariant[];
};
export type PrintifyShippingEstimates = {
  kind: "supplier-catalog-estimate"; country: "SK";
  status: "connected" | "partial" | "unconfigured" | "unauthorized" | "unavailable";
  products: PrintifyShippingProduct[];
};
type Raw = Record<string, unknown>;
type Rate = Pick<PrintifyShippingVariant, "firstItem" | "additionalItem">;
type Profile = { ids: Set<number>; countries: Set<string>; rate: Rate | null };
type ProfileData = { handlingDays: number | null; profiles: Profile[] };
type FetchResult = { status: "ok"; value: ProfileData } | { status: "unauthorized" | "unavailable" };
const API = "https://api.printify.com/v1/catalog/blueprints";
const MAX_PAIRS = 8;
const CONCURRENCY = 3;
const MAX_PROFILE_ROWS = 1000;
const MAX_VARIANT_IDS = 5000;
const MAX_RESPONSE_BYTES = 2_000_000;
const object = (x: unknown): Raw | null => x && typeof x === "object" && !Array.isArray(x) ? x as Raw : null;
const positiveInt = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const minorUnits = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= 10_000_000;
function money(x: unknown): PrintifyShippingMoney | null {
  const value = object(x);
  if (!value || typeof value.currency !== "string" || !/^[A-Z]{3}$/.test(value.currency) || !minorUnits(value.cost)) return null;
  return { currency: value.currency, minorUnits: value.cost };
}
function rate(x: Raw): Rate | null {
  const firstItem = money(x.first_item), additionalItem = money(x.additional_items);
  if (!firstItem || !additionalItem || firstItem.currency !== additionalItem.currency) return null;
  return { firstItem, additionalItem };
}
/** A malformed list cannot prove that Slovakia lacks a specific country profile. Fail closed. */
function normalizeProfiles(input: unknown): ProfileData | null {
  const row = object(input);
  if (!row || !Array.isArray(row.profiles) || row.profiles.length > MAX_PROFILE_ROWS) return null;
  const profiles: Profile[] = [];
  for (const raw of row.profiles) {
    const p = object(raw);
    if (!p || !Array.isArray(p.variant_ids) || !p.variant_ids.length || p.variant_ids.length > MAX_VARIANT_IDS ||
      !p.variant_ids.every(positiveInt) || !Array.isArray(p.countries) || !p.countries.length ||
      p.countries.length > 300 || !p.countries.every(c => typeof c === "string" && /^(?:[A-Z]{2}|REST_OF_THE_WORLD)$/.test(c))) return null;
    // Keep malformed prices in the profile: an invalid explicit SK match must
    // not silently fall through to a rest-of-world fee.
    profiles.push({ ids: new Set(p.variant_ids as number[]), countries: new Set(p.countries as string[]), rate: rate(p) });
  }
  const time = object(row.handling_time);
  const handlingDays = time?.unit === "day" && typeof time.value === "number" &&
    Number.isSafeInteger(time.value) && time.value >= 0 && time.value <= 365 ? time.value : null;
  return { handlingDays, profiles };
}
function sameRate(a: Rate, b: Rate) {
  return a.firstItem.currency === b.firstItem.currency &&
    a.firstItem.minorUnits === b.firstItem.minorUnits && a.additionalItem.minorUnits === b.additionalItem.minorUnits;
}
function selectRate(variant: PrintifyProduct["variants"][number], data: ProfileData): PrintifyShippingVariant | null {
  const options = data.profiles.filter(p => p.ids.has(variant.id));
  const explicit = options.filter(p => p.countries.has("SK"));
  const match = explicit.length ? "SK" : "REST_OF_THE_WORLD";
  // Printify documents REST_OF_THE_WORLD as covering countries without an
  // explicit cost. A variant-specific explicit SK cost always wins.
  const selected = explicit.length ? explicit : options.filter(p => p.countries.has("REST_OF_THE_WORLD"));
  const first = selected[0]?.rate;
  if (!first || selected.some(p => !p.rate || !sameRate(first, p.rate))) return null;
  return { variantId: String(variant.id), label: variant.title, match, ...first };
}
const eligible = (product: PrintifyProduct) => product.variants.filter(v => v.enabled && v.available !== false);
function productResult(product: PrintifyProduct, status: PrintifyShippingProduct["status"],
  variants: PrintifyShippingVariant[] = [], handlingDays: number | null = null): PrintifyShippingProduct {
  return { productId: product.id, title: product.title, status, handlingDays, variants };
}
function forProduct(product: PrintifyProduct, result?: FetchResult): PrintifyShippingProduct {
  if (!result) return productResult(product, "unknown");
  if (result.status !== "ok") return productResult(product, result.status);
  const candidates = eligible(product);
  const variants = candidates.map(v => selectRate(v, result.value)).filter((v): v is PrintifyShippingVariant => v !== null);
  const status = !variants.length ? "unknown" : variants.length === candidates.length ? "available" : "partial";
  return productResult(product, status, variants, variants.length ? result.value.handlingDays : null);
}
/** Parse the documented v1 response into an isolated product estimate, for tests and normalization. */
export function normalizePrintifyShipping(input: unknown, product: PrintifyProduct): PrintifyShippingProduct {
  const data = normalizeProfiles(input);
  return data ? forProduct(product, { status: "ok", value: data }) : productResult(product, "unknown");
}
async function boundedJSON(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type")?.toLowerCase();
  if (!contentType?.includes("application/json") && !contentType?.includes("+json")) throw Error("not JSON");
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_RESPONSE_BYTES) throw Error("response too large");
  const reader = response.body?.getReader();
  if (!reader) throw Error("no response body");
  try {
    let count = 0, output = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > MAX_RESPONSE_BYTES) throw Error("response too large");
      output += decoder.decode(value, { stream: true });
    }
    output += decoder.decode();
    return JSON.parse(output);
  } catch {
    // Drop body without ever exposing returned data or any credentials.
    void reader.cancel().catch(() => undefined);
    throw Error("unreadable response");
  } finally { reader.releaseLock(); }
}
function pair(product: PrintifyProduct): string | null {
  if (!positiveInt(product.blueprintId) || !positiveInt(product.printProviderId) || !eligible(product).length) return null;
  return product.blueprintId + "/" + product.printProviderId;
}
function estimate(status: PrintifyShippingEstimates["status"], products: PrintifyShippingProduct[] = []): PrintifyShippingEstimates {
  return { kind: "supplier-catalog-estimate", country: "SK", status, products };
}
/**
 * Server-side only. Caller authenticates Admin and provides the verified shop
 * catalogue. Never accepts address/PII or follows supplier-returned URL.
 * Fixed GET endpoint, deduplicated and bounded to 8 provider/blueprint pairs,
 * 3 parallel and a single 8-second budget. Optional quote failures cannot
 * change the base catalogue or checkout. No retry on authorization failure.
 */
export async function readPrintifyShippingEstimates(bindings: PrintifyBindings, catalogue: PrintifyCatalogue,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<PrintifyShippingEstimates> {
  const token = bindings.PRINTIFY_API_TOKEN?.trim();
  if (!token || catalogue.status === "unconfigured") return estimate("unconfigured");
  if (catalogue.status === "unauthorized") return estimate("unauthorized");
  if (catalogue.status !== "connected") return estimate("unavailable");
  const products = catalogue.products;
  const unique = [...new Set(products.map(pair).filter((p): p is string => p !== null))].slice(0, MAX_PAIRS);
  const results = new Map<string, FetchResult>();
  const signal = AbortSignal.timeout(8_000);
  async function get(key: string): Promise<FetchResult> {
    try {
      const [blueprint, provider] = key.split("/");
      const response = await fetchImpl(API + "/" + blueprint + "/print_providers/" + provider + "/shipping.json", {
        method: "GET", headers: { Authorization: "Bearer " + token, Accept: "application/json", "User-Agent": "Psipedia.sk" },
        credentials: "omit", redirect: "manual", cache: "no-store", signal,
      });
      if (response.status === 401 || response.status === 403) return { status: "unauthorized" };
      if (!response.ok || response.redirected) return { status: "unavailable" };
      const data = normalizeProfiles(await boundedJSON(response));
      return data ? { status: "ok", value: data } : { status: "unavailable" };
    } catch { return { status: "unavailable" }; }
  }
  for (let i = 0; i < unique.length && !signal.aborted; i += CONCURRENCY) {
    await Promise.all(unique.slice(i, i + CONCURRENCY).map(async key => results.set(key, await get(key))));
    if ([...results.values()].some(r => r.status === "unauthorized")) break;
  }
  const denied = [...results.values()].some(r => r.status === "unauthorized");
  const mapped = products.map(p => {
    const key = pair(p);
    if (!key) return productResult(p, "unknown");
    return forProduct(p, results.get(key) ?? (denied ? { status: "unauthorized" } : undefined));
  });
  const available = mapped.filter(p => p.variants.length > 0).length;
  if (mapped.every(p => p.status === "available")) return estimate("connected", mapped);
  if (available) return estimate("partial", mapped);
  if (denied) return estimate("unauthorized", mapped);
  return estimate("unavailable", mapped);
}
