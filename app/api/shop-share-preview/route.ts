import { readCanonicalBreedOptions } from "@/lib/breed-options";
import {
  SHOP_SHARE_HEADERS,
  readShopPreviewAccess,
  validShopPreviewToken,
} from "@/lib/shop-share-preview-store";
import { readShopShareBody, sharedShopProducts } from "@/lib/shop-share-preview";
import { shopCatalogDatabase, readShopCatalogSettingsReadOnly } from "@/lib/shop-catalog-store";
import { readSharedSupplierShopCatalogue } from "@/lib/private-supplier-products";
import { applyShopCatalog } from "@/lib/shop-catalog-settings";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: SHOP_SHARE_HEADERS });
const invalid = () => reply({ error: "Odkaz už nie je platný. Požiadajte o nový odkaz." }, 404);
export async function POST(request: Request) {
  const body = await readShopShareBody(request);
  if (!body || (body.action !== "read" && body.action !== "check"))
    return reply({ error: "Neplatná požiadavka." }, 400);
  if (!validShopPreviewToken(body.token)) return invalid();
  try {
    const db = shopCatalogDatabase();
    const access = await readShopPreviewAccess(db, body.token);
    if (!access) return invalid();
    if (body.action === "check") return reply(access);
    const settings = await readShopCatalogSettingsReadOnly(db);
    const { products, complete, observedAt, source } = await readSharedSupplierShopCatalogue();
    const atlas = settings.edits.some((edit) => edit.breedIds?.length)
      ? await readCanonicalBreedOptions(db)
      : null;
    // Revocation/expiry during the supplier call must also fail closed.
    if (!(await readShopPreviewAccess(db, body.token))) return invalid();
    return reply({
      ...access,
      complete, observedAt, source,
      products: sharedShopProducts(applyShopCatalog(settings, products, atlas?.options)),
    });
  } catch {
    return reply({ error: "Náhľad momentálne nie je dostupný. Skúste neskôr." }, 503);
  }
}
