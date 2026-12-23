import { env } from "cloudflare:workers";
import { readPrivateSupplierProducts } from "@/lib/private-supplier-products";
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
export async function readPublicShopProducts(): Promise<PublicShopProduct[] | null> {
  const bindings = env as unknown as { PSIPEDIA_PUBLIC_SHOP?: string };
  if (!isPublicShopEnabled(bindings.PSIPEDIA_PUBLIC_SHOP)) return null;
  const { products } = await readPrivateSupplierProducts();
  return toPublicShopProducts(products);
}

export async function readPublicShopProduct(
  slug: string,
): Promise<PublicShopProduct | null | undefined> {
  const bindings = env as unknown as { PSIPEDIA_PUBLIC_SHOP?: string };
  if (!isPublicShopEnabled(bindings.PSIPEDIA_PUBLIC_SHOP)) return null;
  const { products } = await readPrivateSupplierProducts();
  return findPublicShopProduct(products, slug) ?? undefined;
}
