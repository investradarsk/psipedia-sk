/**
 * Sharing data for a gated public shop product. Only the public product
 * title, category and canonical shop path are shared — never prices (they
 * can change), personalization, cart contents or any personal data.
 * Nothing here sends anything; the browser share sheet or clipboard is
 * always triggered by the visitor.
 */

export interface PublicShopShareInput {
  slug: string;
  title: string;
  category?: string;
}

export interface PublicShopShareData {
  title: string;
  text: string;
  url: string;
}

const MAX_TITLE_LENGTH = 120;

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** Canonical public path of a product detail, without tracking parameters. */
export function publicShopProductPath(slug: string): string {
  const cleaned = clean(slug);
  if (!cleaned) return "/obchod";
  return `/obchod/${encodeURIComponent(cleaned)}`;
}

function safeOrigin(origin: string | undefined): string {
  const cleaned = clean(origin);
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

/**
 * Build share title/text/url for a product. The url is absolute only when a
 * valid http(s) origin is supplied; otherwise the canonical path is used.
 */
export function publicShopShareData(
  product: PublicShopShareInput,
  origin?: string,
): PublicShopShareData {
  const productTitle = clean(product.title).slice(0, MAX_TITLE_LENGTH) || "Produkt";
  const category = clean(product.category);
  const text = category
    ? `Pozrite si ${productTitle} (${category}) v obchode Psipedia.sk.`
    : `Pozrite si ${productTitle} v obchode Psipedia.sk.`;
  return {
    title: `${productTitle} | Obchod Psipedia.sk`,
    text,
    url: `${safeOrigin(origin)}${publicShopProductPath(product.slug)}`,
  };
}
