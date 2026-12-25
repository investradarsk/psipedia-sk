import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";
import { printfulPreviewPhoto } from "./printful-catalog.ts";

export type SharedShopProduct = {
  id: string;
  title: string;
  category: string;
  description: string;
  priceCents: number | null;
  images: string[];
  variants: string[];
  variantImageIndexes: number[][];
  sizeGuide: string;
  photoPersonalization: boolean;
};
export function sharedShopProducts(products: ShopPreviewProduct[]): SharedShopProduct[] {
  return products.flatMap((p, index) => {
    const price = p.priceCents;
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
    const images = [
      ...new Set(
        [p.image, ...(p.gallery ?? []).map((g) => g.url)]
          .map(photo)
          .filter((url): url is string => !!url),
      ),
    ].slice(0, 12);
    const variants = [
      ...new Set(p.variants.filter((v) => v.available === true).map((v) => v.label.slice(0, 100))),
    ].slice(0, 100);
    // Map only validated gallery URLs to customer-facing labels. Neither variant IDs nor
    // supplier identifiers are copied to the response.
    const variantImageIndexes = variants.map((label) => {
      const ids = new Set(
        p.variants
          .filter((v) => v.available === true && v.label.slice(0, 100) === label)
          .flatMap((v) => (v.id ? [v.id] : [])),
      );
      return [
        ...new Set(
          (p.gallery ?? []).flatMap((g) => {
            const url = photo(g.url);
            const index = url ? images.indexOf(url) : -1;
            return index >= 0 && g.variantIds.some((id) => ids.has(id)) ? [index] : [];
          }),
        ),
      ];
    });
    return [
      {
        id: String(index),
        title: title.slice(0, 200),
        category: p.category.slice(0, 100),
        description: p.description
          .replace(/<[^>]*>/g, " ")
          .trim()
          .slice(0, 5000),
        priceCents:
          price !== null && Number.isSafeInteger(price) && price > 0 && price <= 1000000
            ? price
            : null,
        images,
        variants,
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
