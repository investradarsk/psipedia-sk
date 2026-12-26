import { readCanonicalBreedOptions } from "@/lib/breed-options";
import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import {
  readShopCatalogSettings,
  saveShopCatalogSettings,
  shopCatalogDatabase,
} from "@/lib/shop-catalog-store";
import { applyShopCatalogMutation } from "@/lib/shop-catalog-settings";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
export const dynamic = "force-dynamic";
export async function GET() {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  try {
    const db = shopCatalogDatabase();
    const [settings, atlas] = await Promise.all([
      readShopCatalogSettings(db),
      readCanonicalBreedOptions(db),
    ]);
    return Response.json(
      { ...settings, breedOptions: atlas.available ? atlas.options : null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ error: "Nastavenia katalógu sa nepodarilo načítať." }, { status: 503 });
  }
}
export async function PUT(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  try {
    const raw = await request.text();
    if (raw.length > 25000)
      return Response.json({ error: "Úprava je príliš veľká." }, { status: 413 });
    const body = JSON.parse(raw);
    const db = shopCatalogDatabase();
    const settings = await readShopCatalogSettings(db);
    if (body?.revision !== settings.revision)
      return Response.json(
        { error: "Katalóg sa medzičasom zmenil. Obnov stránku." },
        { status: 409 },
      );
    // Product edits always verify actual supplier product and variant IDs again; category edits need no supplier access.
    const products =
      body?.kind === "product"
        ? (await readPrivateSupplierProducts({ enrichMockups: false })).products
        : [];
    const atlas =
      body?.kind === "product" && body?.value?.breedIds !== undefined
        ? await readCanonicalBreedOptions(db)
        : null;
    let updated;
    try {
      updated = applyShopCatalogMutation(
        settings,
        body,
        products,
        undefined,
        atlas?.available ? atlas.options : null,
      );
    } catch (e) {
      return Response.json(
        { error: e instanceof Error ? e.message : "Neplatná úprava." },
        { status: 400 },
      );
    }
    return Response.json(
      await saveShopCatalogSettings(db, settings.revision, updated, auth.user.email),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Úpravu sa nepodarilo uložiť. Obnov stránku a skús znova." },
      { status: 503 },
    );
  }
}
