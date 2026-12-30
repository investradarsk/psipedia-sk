import { isPublicShopEnabled } from "./shop-public-catalog.ts";

/**
 * Crawl rules for the shop while it is prepared behind the
 * PSIPEDIA_PUBLIC_SHOP gate. With the gate closed the whole shop answers
 * 404, so crawlers are kept out of /obchod entirely instead of wasting
 * crawl budget on it. Once the owner opens the gate, the catalogue,
 * product, category and info pages become crawlable (they stay noindex
 * until the launch decision), while the cart, checkout, account and
 * shop API stay disallowed for good: they hold per-visitor state and
 * must never be indexed.
 */
export const SHOP_PRIVATE_CRAWL_PATHS = [
  "/obchod/kosik",
  "/obchod/pokladna",
  "/obchod/konto",
  "/api/obchod/",
] as const;

export function shopRobotsDisallowPaths(gateValue: unknown): string[] {
  if (!isPublicShopEnabled(gateValue)) return ["/obchod/", "/api/obchod/"];
  return [...SHOP_PRIVATE_CRAWL_PATHS];
}
