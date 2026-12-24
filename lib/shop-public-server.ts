import { env } from "cloudflare:workers";
import {
  initialShopShippingSettings,
  type ShopShippingSettings,
} from "@/lib/private-shop-shipping";
import { readShopShippingSettings } from "@/lib/shop-shipping-settings-store";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
import { applyShopCatalog, sortedShopCategories } from "@/lib/shop-catalog-settings";
import { readShopCatalogSettingsReadOnly } from "@/lib/shop-catalog-store";
import {
  findPublicShopProduct,
  isPublicShopEnabled,
  toPublicShopProducts,
  type PublicShopProduct,
} from "@/lib/shop-public-catalog";

/**
 * Server-only public shop data. Returns null while the owner has not enabled
 * the public shop, so routes can answer 404 and nothing is exposed.
 * Products come exclusively from Printify and Printful.
 */
export function isPublicShopGateOpen(): boolean {
  const bindings = env as unknown as { PSIPEDIA_PUBLIC_SHOP?: string };
  return isPublicShopEnabled(bindings.PSIPEDIA_PUBLIC_SHOP);
}

export async function readPublicShopCatalogue() {
  if (!isPublicShopGateOpen()) return null;
  const settings = await readShopCatalogSettingsReadOnly().catch(() => null);
  if (!settings) return null;
  const { products } = await readPrivateSupplierProducts();
  const visible = toPublicShopProducts(applyShopCatalog(settings, products));
  const categories = sortedShopCategories(settings)
    .filter((category) => visible.some((product) => product.category === category.name))
    .map(({ id, name, description }) => ({ id, name, description }));
  return { products: visible, categories };
}

export async function readPublicShopProducts(): Promise<PublicShopProduct[] | null> {
  return (await readPublicShopCatalogue())?.products ?? null;
}

export async function readPublicShopProduct(
  slug: string,
): Promise<PublicShopProduct | null | undefined> {
  if (!isPublicShopGateOpen()) return null;
  const settings = await readShopCatalogSettingsReadOnly().catch(() => null);
  if (!settings) return null;
  const { products } = await readPrivateSupplierProducts();
  return findPublicShopProduct(applyShopCatalog(settings, products), slug) ?? undefined;
}

/** Admin-configured SK/CZ delivery rates for the gated public checkout. */
export async function readPublicShopShippingSettings(): Promise<ShopShippingSettings | null> {
  if (!isPublicShopGateOpen()) return null;
  try {
    return await readShopShippingSettings();
  } catch {
    return initialShopShippingSettings();
  }
}
