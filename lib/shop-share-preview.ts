import { euroPrice, variantEuro, customerDescription } from "./shop-customer-offer.ts";
import { motifGroups } from "./shop-motif-series.ts";
import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";
import { printfulPreviewPhoto } from "./printful-catalog.ts";

export type SharedShopProduct = {
  id: string;
  title: string;
  category: string;
  description: string;
  priceCents: number | null;
  motifSeries?: string;
  breedNames?: string[];
  images: string[];
  variants: string[];
  variantPrices?: (number | null)[];
  variantImageIndexes: number[][];
  sizeGuide: string;
  photoPersonalization: boolean;
};
export function sharedShopProducts(products: ShopPreviewProduct[]): SharedShopProduct[] {
  const groups = motifGroups(products);
  const codes = new Map<ShopPreviewProduct[], string>();
  return products.flatMap((p, index) => {
    const group = groups.get(p);
    if (group && !codes.has(group)) codes.set(group, String(codes.size + 1));

    const title = p.title.trim();
    if (!title || /^(copy of|kópia)/i.test(title)) return [];
    function photo(value: unknown) {
      if (p.supplier === "Printful") return printfulPreviewPhoto(value);
      if (typeof value !== "string" || value.length > 2000) return null;
      try {
        const u = new URL(value);
        if (
          u.protocol !== "https:" ||
          u.hostname !== "images.printify.com" ||
          u.username ||
          u.password ||
          u.port ||
          u.hash ||
          !/^[a-f0-9]{24}$/i.test(p.id) ||
          !u.pathname.startsWith("/mockup/" + p.id + "/")
        )
          return null;
        // Older Admin thumbnails redirect to a different CDN; the shared route intentionally
        // permits only the known supplier origin. Request the same camera directly instead.
        const camera = u.searchParams.get("camera_label");
        const size = u.searchParams.get("s");
        const redirect = u.searchParams.has("use_cdn_redirect");
        u.search = "";
        if (camera && /^[a-z0-9_-]{1,60}$/i.test(camera))
          u.searchParams.set("camera_label", camera);
        if (!redirect && size && /^\d{1,4}$/.test(size)) u.searchParams.set("s", size);
        return u.href;
      } catch {
        return null;
      }
    }
    // A customer-facing label is the only selection key exposed in this private
    // link. A duplicate/truncated label cannot be bound to one supplier SKU.
    const availableLabels = p.variants.filter(v=>v.available===true && v.label.trim()).map(v=>v.label.slice(0,100));
    const labelCounts=new Map<string,number>();
    for(const label of availableLabels) labelCounts.set(label,(labelCounts.get(label)??0)+1);
    const variants=availableLabels.filter(label=>labelCounts.get(label)===1).slice(0,100);
    const variantPrices = p.variants.some((v) => v.retailCents !== undefined)
      ? variants.map((label) => {
          const entries = p.variants.filter(
            (v) => v.available === true && v.label.slice(0, 100) === label,
          );
          return entries.length === 1 ? variantEuro(p, entries[0]) : null;
        })
      : undefined;
    const quotes = variantPrices?.filter((v): v is number => v !== null);
    const price = quotes ? (quotes.length ? Math.min(...quotes) : null) : euroPrice(p);
    // Normalize each URL just once and associate verified galleries to customer-facing label
    // positions. Never copy supplier variant IDs into the response.
    const labelIndex = new Map(variants.map((label, index) => [label, index]));
    const variantIndexById = new Map<string, number>();
    for (const v of p.variants) {
      const idx = labelIndex.get(v.label.slice(0, 100));
      if (v.available === true && v.id && idx !== undefined) variantIndexById.set(v.id, idx);
    }
    const photoVariants = new Map<string, Set<number>>();
    const cover = photo(p.image);
    if (cover) photoVariants.set(cover, new Set());
    for (const g of p.gallery ?? []) {
      const url = photo(g.url);
      if (!url) continue;
      const indexes = photoVariants.get(url) ?? new Set<number>();
      for (const id of g.variantIds) {
        const idx = variantIndexById.get(id);
        if (idx !== undefined) indexes.add(idx);
      }
      photoVariants.set(url, indexes);
    }
    // Preserve the genuine cover, then prioritize new variant coverage over repeated camera
    // angles. The same 12-image cap keeps the large catalogue and guest payload bounded.
    const candidates = [...photoVariants.keys()];
    const images: string[] = [];
    const covered = new Set<number>();
    function addImage(url: string) {
      images.push(url);
      for (const idx of photoVariants.get(url) ?? []) covered.add(idx);
    }
    if (candidates.length) addImage(candidates.shift()!);
    while (candidates.length && images.length < 12) {
      let best = 0,
        bestCoverage = -1;
      for (let i = 0; i < candidates.length; i++) {
        let coverage = 0;
        for (const idx of photoVariants.get(candidates[i]) ?? []) {
          if (!covered.has(idx)) coverage++;
        }
        if (coverage > bestCoverage) {
          best = i;
          bestCoverage = coverage;
        }
      }
      addImage(candidates.splice(best, 1)[0]);
    }
    const variantImageIndexes = variants.map(() => [] as number[]);
    images.forEach((url, imageIndex) => {
      for (const variantIndex of photoVariants.get(url) ?? [])
        variantImageIndexes[variantIndex].push(imageIndex);
    });
    return [
      {
        id: String(index),
        ...(group ? { motifSeries: codes.get(group) } : {}),
        title: title.slice(0, 200),
        ...(p.breedNames?.length ? { breedNames: p.breedNames } : {}),
        category: p.category.slice(0, 100),
        description: customerDescription(p.description).slice(0, 5000),
        priceCents:
          price !== null && Number.isSafeInteger(price) && price > 0 && price <= 1000000
            ? price
            : null,
        images,
        variants,
        ...(variantPrices ? { variantPrices } : {}),
        variantImageIndexes,
        sizeGuide: (p.sizeGuide ?? "")
          .replace(/<[^>]*>/g, " ")
          .trim()
          .slice(0, 2000),
        photoPersonalization: p.photoPersonalization === true,
      },
    ];
  });
}

export async function readShopShareBody(request: Request) {
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return null;
  if (Number(request.headers.get("content-length") ?? 0) > 1024) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  try {
    let bytes = 0,
      raw = "";
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 1024) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    const body: unknown = JSON.parse(raw + decoder.decode());
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
