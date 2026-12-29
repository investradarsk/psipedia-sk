import { env } from "cloudflare:workers";
import { requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { readShopShareBody } from "@/lib/shop-share-preview";
import { SHOP_SHARE_HEADERS } from "@/lib/shop-share-preview-store";
import { readShopCatalogSettingsReadOnly } from "@/lib/shop-catalog-store";
import {
  readPrintifyCatalogue,
  type PrintifyBindings,
  type PrintifyProduct,
  type PrintifyImage,
} from "@/lib/printify-catalog";
import { printifyMockupCache } from "@/lib/printify-mockup-cache";
import { durableShopPreviewMockups } from "@/lib/shop-preview-mockup-snapshot";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: SHOP_SHARE_HEADERS });
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const body = await readShopShareBody(request);
  const offset = body?.offset;
  if (
    typeof offset !== "number" ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1000 ||
    offset % 6 !== 0
  )
    return reply({ error: "Neplatná dávka." }, 400);
  const bindings = env as unknown as PrintifyBindings & { BUCKET?: R2Bucket };
  if (!bindings.BUCKET) return reply({ error: "Úložisko fotografií nie je dostupné." }, 503);
  try {
    const settings = await readShopCatalogSettingsReadOnly();
    const include = (p: PrintifyProduct) => {
      const edit = settings.edits.find((e) => e.key === "Printify:" + p.id);
      const title = (edit?.title ?? p.title).trim();
      return !edit?.hidden && !!title && !/^(copy of|kópia)/i.test(title);
    };
    const preferredImage = (p: PrintifyProduct, i: PrintifyImage) => {
      const edit = settings.edits.find((e) => e.key === "Printify:" + p.id);
      const ids = edit?.variantIds ?? null;
      const enabled = new Set(
        p.variants
          .filter(
            (v) =>
              v.enabled && (ids === null || (ids.includes(String(v.id)) && v.available !== false)),
          )
          .map((v) => v.id),
      );
      try {
        const u = new URL(i.src);
        return (
          u.protocol === "https:" &&
          u.hostname === "images.printify.com" &&
          !u.username &&
          !u.password &&
          !u.port &&
          !u.hash &&
          u.pathname.startsWith("/mockup/" + p.id + "/") &&
          (!i.variantIds.length || i.variantIds.some((id) => enabled.has(id)))
        );
      } catch {
        return false;
      }
    };
    const hasPhoto = (p: PrintifyProduct) => p.images.some((i) => preferredImage(p, i));
    const catalogue = await readPrintifyCatalogue(bindings, undefined, {
      mockupCache: durableShopPreviewMockups(bindings.BUCKET, printifyMockupCache(), true),
      refreshRange: { offset, include, needsMockups: (p) => !hasPhoto(p), preferredImage },
    });
    if (catalogue.status !== "connected")
      return reply({ error: "Katalóg dodávateľa nie je dostupný. Skúste neskôr." }, 503);
    if (catalogue.refreshError)
      return reply(
        {
          error:
            "Obnova fotografií bola prerušená. Už uložené fotky ostávajú zachované, skúste neskôr.",
        },
        503,
      );
    const products = catalogue.products.filter(include);
    const total = products.length;
    const photos = products.filter(hasPhoto).length;
    const processed = Math.min(offset + 6, total);
    return reply({ processed, total, photos, nextOffset: processed >= total ? null : offset + 6 });
  } catch {
    return reply({ error: "Obnovu fotografií sa nepodarilo dokončiť." }, 503);
  }
}
