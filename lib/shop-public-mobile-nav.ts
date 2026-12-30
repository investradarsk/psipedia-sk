/**
 * Mobile bottom navigation state for the gated public shop.
 *
 * `aria-current="page"` belongs only to the exact page; a tab that merely
 * covers the current section (a product detail under "Obchod", checkout
 * under "Košík") gets `aria-current="true"` so screen readers do not claim
 * the shopper is on the tab's own page.
 */
export function shopMobileNavCurrent(
  pathname: string | null,
  href: string,
): "page" | "true" | undefined {
  if (!pathname) return undefined;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === href) return "page";
  if (href === "/obchod/kosik" && path === "/obchod/pokladna") return "true";
  if (
    href === "/obchod" &&
    path.startsWith("/obchod/") &&
    path !== "/obchod/kosik" &&
    path !== "/obchod/konto" &&
    path !== "/obchod/pokladna"
  ) {
    return "true";
  }
  return undefined;
}

/** Slovak cart count for accessible names, e.g. "Košík, 2 položky". */
export function shopCartCountLabel(count: number): string {
  if (count === 1) return "1 položka";
  if (count >= 2 && count <= 4) return `${count} položky`;
  return `${count} položiek`;
}
