import type { PrintifyCatalogue, PrintifyProduct } from "./printify-catalog";
import type { PrintfulCatalogue } from "./printful-catalog";
export type ShopPreviewImage = { url: string; variantIds: string[]; label?: string };
type Category = "Oblečenie" | "Domov" | "Doplnky" | "Ostatné";
export type ShopPreviewProduct = {
  id: string;
  supplier: "Printify" | "Printful";
  title: string;
  category: string;
  description: string;
  priceCents: number | null;
  priceCurrency?: string | null;
  motifSeries?: string;
  breedNames?: string[];
  blueprintId?: number;
  printfulTemplate?: true;
  image: string | null;
  gallery?: ShopPreviewImage[];
  variants: {
    retailCents?: number | null;
    id?: string;
    label: string;
    available: boolean | null;
  }[];
  live: boolean;
  sizeGuide?: string;
  photoPersonalization?: boolean;
};
type ConfigRow = {
  id: string;
  category: Category;
  description: string;
  priceCents: number | null;
  image: string | null;
  title: string;
  variants: string[];
};
type RecordValue = Record<string, unknown>;
const obj = (x: unknown): RecordValue | null =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as RecordValue) : null;
const clip = (x: unknown, n = 200) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const category = (v: unknown): Category =>
  v === "Oblečenie" || v === "Domov" || v === "Doplnky" ? v : "Ostatné";
const cents = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 1000000 ? v : null;
function photo(value: unknown, supplier: "Printify" | "Printful", id: string): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    if (supplier === "Printify")
      return u.hostname === "images.printify.com" && u.pathname.startsWith("/mockup/" + id + "/")
        ? u.href
        : null;
    return u.hostname === "files.cdn.printful.com" &&
      /^\/upload\/product-templates\/[a-f0-9]{2}\/[a-f0-9]{32}_t$/.test(u.pathname) &&
      !u.search
      ? u.href
      : null;
  } catch {
    return null;
  }
}
const coverGallery = (image: string | null): ShopPreviewImage[] =>
  image ? [{ url: image, variantIds: [] }] : [];
const positionLabel = (position: string) =>
  (
    ({
      front: "Predná strana",
      back: "Zadná strana",
      left: "Ľavá strana",
      right: "Pravá strana",
    }) as Record<string, string>
  )[position];
function printifyGallery(p: PrintifyProduct, fallback: string | null): ShopPreviewImage[] {
  const enabled = new Set(p.variants.filter((v) => v.enabled).map((v) => v.id));
  const images = new Map<string, ShopPreviewImage>();
  // Supplier-designated cover first, and a known disabled-only option is never shown.
  for (const item of [...p.images].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))) {
    const url = photo(item.src, "Printify", p.id);
    const ids = item.variantIds.filter((id) => enabled.has(id)).map(String);
    if (!url || (item.variantIds.length && !ids.length)) continue;
    const existing = images.get(url);
    if (existing) {
      existing.variantIds = [...new Set([...existing.variantIds, ...ids])];
      continue;
    }
    const label = positionLabel(item.position);
    images.set(url, { url, variantIds: [...new Set(ids)], ...(label ? { label } : {}) });
  }
  return images.size ? [...images.values()].slice(0, 100) : coverGallery(fallback);
}
function parseRows(values: unknown, supplier: "Printify" | "Printful"): ConfigRow[] {
  if (!Array.isArray(values) || values.length > 50) return [];
  const seen = new Set<string>();
  const out: ConfigRow[] = [];
  for (const raw of values) {
    const row = obj(raw);
    if (!row) continue;
    const id = clip(row.id, 40);
    if (
      !(supplier === "Printify" ? /^[a-f0-9]{24}$/i.test(id) : /^\d{1,15}$/.test(id)) ||
      seen.has(id)
    )
      continue;
    seen.add(id);
    const image = photo(row.image, supplier, id);
    const title = clip(row.title),
      variants = Array.isArray(row.variants)
        ? [...new Set(row.variants.map((x) => clip(x, 100)).filter(Boolean))].slice(0, 100)
        : [];
    if (supplier === "Printful" && (!image || !title)) continue;
    out.push({
      id,
      category: category(row.category),
      description: clip(row.description, 350),
      priceCents: cents(row.priceCents),
      image,
      title,
      variants,
    });
  }
  return out;
}
/** Only the authenticated Admin page calls this. Verified snapshot URLs live in a runtime secret, not source. */
// Printify publishes the numeric retail amount in the selling channel's currency.
// Only the private Psipedia EUR channel opts in. Costs keep the feed currency.
export function demoRetailCurrency(source: string | null) {
  return source === "USD" ? "EUR" : source;
}

export function buildSupplierShopPreview(
  catalogue: PrintifyCatalogue,
  raw?: string,
  printful?: PrintfulCatalogue,
  options: { euroDemo?: boolean } = {},
): ShopPreviewProduct[] {
  let config: RecordValue | null = null;
  try {
    if (raw && raw.length <= 100000) config = obj(JSON.parse(raw));
  } catch {
    /* invalid optional data stays unavailable */
  }
  const pconfig = new Map(parseRows(config?.printify, "Printify").map((r) => [r.id, r]));
  const products: ShopPreviewProduct[] = [];
  if (catalogue.status === "connected")
    for (const p of catalogue.products) {
      const conf = pconfig.get(p.id);
      // Keep the entire actual supplier gallery; verified snapshot is a fallback only.
      const gallery = printifyGallery(p, conf?.image ?? null);
      const retailCurrency = options.euroDemo
        ? demoRetailCurrency(catalogue.currency)
        : catalogue.currency;
      const variantPrices = p.variants
        .filter((v) => v.enabled && v.priceCents !== null && v.priceCents > 0)
        .map((v) => v.priceCents as number);
      const supplierPrice = variantPrices.length ? Math.min(...variantPrices) : null;
      products.push({
        id: p.id,
        supplier: "Printify",
        title: p.title,
        category: conf?.category ?? "Ostatné",
        description: p.description || conf?.description || "",
        priceCents:
          retailCurrency === "EUR"
            ? (supplierPrice ?? conf?.priceCents ?? null)
            : (conf?.priceCents ?? supplierPrice),
        priceCurrency: conf?.priceCents != null ? "EUR" : retailCurrency,
        ...(p.blueprintId ? { blueprintId: p.blueprintId } : {}),
        image: gallery[0]?.url ?? null,
        gallery,
        variants: p.variants
          .filter((v) => v.enabled)
          .map((v) => ({
            id: String(v.id),
            label: v.title,
            available: v.available,
            ...(retailCurrency === "EUR" && supplierPrice !== null
              ? { retailCents: v.priceCents }
              : {}),
          })),
        live: true,
      });
    }
  const saved = parseRows(config?.printful, "Printful");
  const savedById = new Map(saved.map((p) => [p.id, p]));
  const templates = printful?.templates;
  if (templates?.status === "connected")
    for (const p of templates.products) {
      const conf = savedById.get(p.id);
      // A template has catalog variant IDs, whereas a store row has sync IDs.
      // Merge only unique external product AND catalog variant matches.
      const linked =
        p.externalId && printful?.store.status === "connected"
          ? printful.store.products.filter((row) => row.externalId === p.externalId)
          : [];
      const source = linked.length === 1 ? linked[0].variants : [];
      const matched = p.variants.map((v) => {
        const found = source.filter((row) => row.catalogVariantId === v.id);
        return found.length === 1 ? found[0] : null;
      });
      const hasRetail = matched.some((row) => !!row?.retailCents);
      const variants = p.variants.map((v, i) => ({
        ...v,
        available: matched[i] ? matched[i]!.available : v.available,
        ...(hasRetail ? { retailCents: matched[i]?.retailCents ?? null } : {}),
      }));
      const prices = variants.flatMap((v) =>
        v.available !== false && v.retailCents ? [v.retailCents] : [],
      );
      const price = hasRetail
        ? prices.length
          ? Math.min(...prices)
          : null
        : (conf?.priceCents ?? null);
      products.push({
        id: p.id,
        supplier: "Printful",
        printfulTemplate: true,
        title: p.title,
        category: conf?.category ?? "Ostatné",
        description: conf?.description ?? "",
        priceCents: price,
        priceCurrency: price !== null ? "EUR" : null,
        image: p.image ?? conf?.image ?? null,
        gallery: p.gallery?.length ? p.gallery : coverGallery(p.image ?? conf?.image ?? null),
        variants,
        live: true,
      });
    }
  else
    for (const p of saved)
      products.push({
        id: p.id,
        supplier: "Printful",
        title: p.title,
        category: p.category,
        description: p.description,
        priceCents: p.priceCents,
        priceCurrency: p.priceCents != null ? "EUR" : null,
        image: p.image,
        gallery: coverGallery(p.image),
        variants: p.variants.map((label) => ({ label, available: null })),
        live: false,
      });
  if (printful?.store.status === "connected") {
    // Template and synced product identifiers are different namespaces. Skip exact explicit external-ID matches only.
    const known = new Set(
      templates?.status === "connected"
        ? templates.products.map((p) => p.externalId).filter(Boolean)
        : [],
    );
    for (const p of printful.store.products)
      if (!p.externalId || !known.has(p.externalId)) {
        const prices = p.variants.flatMap((v) =>
          v.available !== false && v.retailCents ? [v.retailCents] : [],
        );
        products.push({
          id: p.id,
          supplier: "Printful",
          title: p.title,
          category: "Ostatné",
          description: "",
          priceCents: prices.length ? Math.min(...prices) : null,
          priceCurrency: prices.length ? "EUR" : null,
          image: p.image,
          gallery: p.gallery?.length ? p.gallery : coverGallery(p.image),
          variants: p.variants,
          live: true,
        });
      }
  }
  return products;
}
