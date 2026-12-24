import { env } from "cloudflare:workers";
import {
  initialShopShippingSettings,
  type ShopShippingSettings,
} from "@/lib/private-shop-shipping";
import { readShopShippingSettings } from "@/lib/shop-shipping-settings-store";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
import { isPublicShopCatalogAvailable } from "@/lib/shop-public-errors";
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

export type PublicShopCatalog =
  | { state: "closed" }
  | { state: "unavailable" }
  | { state: "ready"; products: PublicShopProduct[] };

/**
 * Catalogue with a friendly failure state: a closed gate stays 404, while
 * a supplier outage is reported as unavailable so pages can explain it
 * instead of looking empty or throwing a technical error at the customer.
 */
export async function readPublicShopCatalog(): Promise<PublicShopCatalog> {
  if (!isPublicShopGateOpen()) return { state: "closed" };
  try {
    const { products, catalogue, printful } = await readPrivateSupplierProducts();
    const available = isPublicShopCatalogAvailable([
      catalogue.status,
      printful.templates.status,
      printful.store.status,
    ]);
    if (!available) return { state: "unavailable" };
    return { state: "ready", products: toPublicShopProducts(products) };
  } catch {
    return { state: "unavailable" };
  }
}

export async function readPublicShopProducts(): Promise<PublicShopProduct[] | null> {
  const catalog = await readPublicShopCatalog();
  if (catalog.state === "closed") return null;
  return catalog.state === "ready" ? catalog.products : [];
}

export async function readPublicShopProduct(
  slug: string,
): Promise<PublicShopProduct | null | undefined> {
  if (!isPublicShopGateOpen()) return null;
  try {
    const { products } = await readPrivateSupplierProducts();
    return findPublicShopProduct(products, slug) ?? undefined;
  } catch {
    return undefined;
  }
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
