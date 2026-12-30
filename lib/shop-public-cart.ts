import {
  publicVariantPrice,
  parsePublicShopSlug,
  type PublicShopProduct,
} from "./shop-public-catalog.ts";

/**
 * Public shop cart logic (pure, no storage or network).
 * The cart lives only in the visitor's browser. It never creates an order,
 * a payment or a supplier request; checkout stays disabled until the owner
 * decides on the seller, trade licence and Stripe.
 * Products come exclusively from Printify and Printful via the public
 * catalogue projection, so supplier costs never reach the cart.
 */

export const PUBLIC_CART_MAX_QUANTITY = 99;
export const PUBLIC_CART_MAX_ITEMS = 50;
export const PUBLIC_CART_MAX_PERSONALIZATION = 40;

export type PublicCartItem = {
  slug: string;
  title: string;
  image: string;
  priceCents: number;
  variant: string;
  quantity: number;
  /** Optional name printed on the product; empty when not personalised. */
  personalization: string;
};

export type PublicCartTotals = { count: number; subtotalCents: number };

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string"
    ? value
        // Bidi/format controls would reorder the printed personalisation.
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, max)
    : "";

const cleanQuantity = (value: unknown): number => {
  const quantity = typeof value === "number" ? Math.floor(value) : Number.NaN;
  if (!Number.isFinite(quantity) || quantity < 1) return 0;
  return Math.min(quantity, PUBLIC_CART_MAX_QUANTITY);
};

export function publicCartItemKey(
  item: Pick<PublicCartItem, "slug" | "variant" | "personalization">,
): string {
  return `${item.slug}\n${item.variant}\n${item.personalization}`;
}

function mergeItems(items: readonly PublicCartItem[]): PublicCartItem[] {
  const merged = new Map<string, PublicCartItem>();
  for (const item of items) {
    const key = publicCartItemKey(item);
    const existing = merged.get(key);
    if (existing) {
      existing.quantity = Math.min(existing.quantity + item.quantity, PUBLIC_CART_MAX_QUANTITY);
    } else if (merged.size < PUBLIC_CART_MAX_ITEMS) {
      merged.set(key, { ...item });
    }
  }
  return [...merged.values()];
}

/** Adds a catalogue product variant; invalid variant or quantity is a no-op. */
export function addPublicCartItem(
  items: readonly PublicCartItem[],
  product: PublicShopProduct,
  options: { variant: string; quantity?: number; personalization?: string },
): PublicCartItem[] {
  const variant = cleanText(options.variant, 100);
  const quantity = cleanQuantity(options.quantity ?? 1);
  if (!parsePublicShopSlug(product.slug) || !product.variants.includes(variant) || !quantity) {
    return [...items];
  }
  return mergeItems([
    ...items,
    {
      slug: product.slug,
      title: product.title,
      image: product.image,
      priceCents: publicVariantPrice(product, variant),
      variant,
      quantity,
      personalization: cleanText(options.personalization, PUBLIC_CART_MAX_PERSONALIZATION),
    },
  ]);
}

export function removePublicCartItem(
  items: readonly PublicCartItem[],
  key: string,
): PublicCartItem[] {
  return items.filter((item) => publicCartItemKey(item) !== key);
}

/**
 * Undoes a removal: puts the item back at its old position (clamped to the
 * current list), merging quantity when the same item was re-added meanwhile.
 * A full list that does not already hold the item refuses the restore
 * (restored: false) instead of silently dropping something else.
 */
export function restoreRemovedPublicCartItem(
  items: readonly PublicCartItem[],
  item: PublicCartItem,
  index: number,
): { items: PublicCartItem[]; restored: boolean } {
  const key = publicCartItemKey(item);
  if (items.some((entry) => publicCartItemKey(entry) === key)) {
    return { items: mergeItems([...items, item]), restored: true };
  }
  if (items.length >= PUBLIC_CART_MAX_ITEMS) return { items: [...items], restored: false };
  const at = Number.isFinite(index)
    ? Math.min(Math.max(Math.floor(index), 0), items.length)
    : items.length;
  const next = [...items];
  next.splice(at, 0, { ...item });
  return { items: next, restored: true };
}

/** Quantity below 1 removes the item; quantity is capped per item. */
export function setPublicCartQuantity(
  items: readonly PublicCartItem[],
  key: string,
  quantity: number,
): PublicCartItem[] {
  const next = cleanQuantity(quantity);
  if (!next) return removePublicCartItem(items, key);
  return items.map((item) =>
    publicCartItemKey(item) === key ? { ...item, quantity: next } : item,
  );
}

/** Changing a variant merges with an identical item already in the cart. */
export function changePublicCartVariant(
  items: readonly PublicCartItem[],
  key: string,
  variant: string,
  product: PublicShopProduct,
): PublicCartItem[] {
  const nextVariant = cleanText(variant, 100);
  if (!product.variants.includes(nextVariant)) return [...items];
  return mergeItems(
    items.map((item) =>
      publicCartItemKey(item) === key && item.slug === product.slug
        ? { ...item, variant: nextVariant, priceCents: publicVariantPrice(product, nextVariant) }
        : item,
    ),
  );
}

export function publicCartTotals(items: readonly PublicCartItem[]): PublicCartTotals {
  return items.reduce<PublicCartTotals>(
    (totals, item) => ({
      count: totals.count + item.quantity,
      subtotalCents: totals.subtotalCents + item.priceCents * item.quantity,
    }),
    { count: 0, subtotalCents: 0 },
  );
}

/**
 * Reconciles a stored cart with the current catalogue: products or variants
 * that are no longer offered drop out, titles, photos and EUR prices refresh
 * from the catalogue so a stale stored price is never shown as current.
 */
export function reconcilePublicCart(
  items: readonly PublicCartItem[],
  products: readonly PublicShopProduct[],
): PublicCartItem[] {
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const result: PublicCartItem[] = [];
  for (const item of items) {
    const product = bySlug.get(item.slug);
    if (!product || !product.variants.includes(item.variant)) continue;
    result.push({
      ...item,
      title: product.title,
      image: product.image,
      priceCents: publicVariantPrice(product, item.variant),
    });
  }
  return mergeItems(result);
}

/** Parses the browser-stored cart; anything malformed is dropped, never thrown. */
export function parseStoredPublicCart(raw: string | null): PublicCartItem[] {
  if (!raw || raw.length > 50_000) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: PublicCartItem[] = [];
  for (const entry of parsed.slice(0, PUBLIC_CART_MAX_ITEMS)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const slug = cleanText(row.slug, 60);
    const title = cleanText(row.title, 200);
    const rawImage = cleanText(row.image, 2000);
    // Only web or site-relative photos render; anything else (javascript:,
    // data:, …) drops to empty and reconcile restores the catalogue photo.
    const image = /^(https?:\/\/|\/(?![/\\]))/.test(rawImage) ? rawImage : "";
    const variant = cleanText(row.variant, 100);
    const quantity = cleanQuantity(row.quantity);
    const priceCents =
      typeof row.priceCents === "number" &&
      Number.isSafeInteger(row.priceCents) &&
      row.priceCents > 0 &&
      row.priceCents <= 1_000_000
        ? row.priceCents
        : 0;
    if (!parsePublicShopSlug(slug) || !title || !variant || !quantity || !priceCents) {
      continue;
    }
    items.push({
      slug,
      title,
      image,
      priceCents,
      variant,
      quantity,
      personalization: cleanText(row.personalization, PUBLIC_CART_MAX_PERSONALIZATION),
    });
  }
  return mergeItems(items);
}

/**
 * Save-for-later list: same item shape as the cart (variant, personalization
 * and quantity are kept), stored separately in the browser and never counted
 * in cart totals or checkout. Moving never loses an item: when the
 * destination already holds PUBLIC_CART_MAX_ITEMS distinct items and the
 * moved item is not among them, the move is a no-op (moved: false).
 */
export type PublicCartSavedMove = {
  items: PublicCartItem[];
  saved: PublicCartItem[];
  moved: boolean;
};

function moveBetweenLists(
  from: readonly PublicCartItem[],
  to: readonly PublicCartItem[],
  key: string,
): { from: PublicCartItem[]; to: PublicCartItem[]; moved: boolean } {
  const item = from.find((entry) => publicCartItemKey(entry) === key);
  if (!item) return { from: [...from], to: [...to], moved: false };
  const alreadyThere = to.some((entry) => publicCartItemKey(entry) === key);
  if (!alreadyThere && to.length >= PUBLIC_CART_MAX_ITEMS) {
    return { from: [...from], to: [...to], moved: false };
  }
  return {
    from: removePublicCartItem(from, key),
    to: mergeItems([...to, item]),
    moved: true,
  };
}

/** Moves a cart item to the save-for-later list, merging duplicates. */
export function movePublicCartItemToSaved(
  items: readonly PublicCartItem[],
  saved: readonly PublicCartItem[],
  key: string,
): PublicCartSavedMove {
  const result = moveBetweenLists(items, saved, key);
  return { items: result.from, saved: result.to, moved: result.moved };
}

/** Moves a saved item back into the cart, merging duplicates. */
export function restoreSavedPublicCartItem(
  items: readonly PublicCartItem[],
  saved: readonly PublicCartItem[],
  key: string,
): PublicCartSavedMove {
  const result = moveBetweenLists(saved, items, key);
  return { items: result.to, saved: result.from, moved: result.moved };
}
