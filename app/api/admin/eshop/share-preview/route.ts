import { getAdminApiUser, requireAdminMutation, unauthorizedAdminResponse } from "@/lib/admin-auth";
import { shopCatalogDatabase } from "@/lib/shop-catalog-store";
import {
  activeShopPreview,
  issueShopPreview,
  revokeShopPreview,
  SHOP_SHARE_HEADERS,
} from "@/lib/shop-share-preview-store";
import { readShopShareBody } from "@/lib/shop-share-preview";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: SHOP_SHARE_HEADERS });
export async function GET() {
  if (!(await getAdminApiUser())) return unauthorizedAdminResponse();
  try {
    return reply({ active: await activeShopPreview(shopCatalogDatabase()) });
  } catch {
    return reply({ error: "Stav odkazu sa nepodarilo načítať." }, 503);
  }
}
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response || !auth.user) return auth.response ?? unauthorizedAdminResponse();
  const body = await readShopShareBody(request);
  if (body?.action !== "create" && body?.action !== "revoke")
    return reply({ error: "Neplatná požiadavka." }, 400);
  try {
    const db = shopCatalogDatabase();
    if (body.action === "revoke") {
      await revokeShopPreview(db);
      return reply({ active: null });
    }
    const { token, expiresAt } = await issueShopPreview(db);
    return reply({ active: { expiresAt }, link: "https://psipedia.sk/autorizacia/eshop#" + token });
  } catch {
    return reply({ error: "Odkaz sa nepodarilo upraviť." }, 503);
  }
}
