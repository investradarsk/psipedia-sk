import { variantEuro } from "./shop-customer-offer.ts";
import { photoDraftMatchesLine, type LocalPhotoDraft } from "./shop-private-photo.ts";
import type { ShopPreviewProduct } from "./shop-supplier-preview";

/** Private, client-side checkout sandbox. These lines are not supplier orders. */
export const SHOP_CART_MAX_QUANTITY = 99;
export const SHOP_CART_MAX_LINES = 100;
export const SHOP_CART_MAX_NAME = 25;
export type ShopCartVariant = { key: string; label: string };
export type ShopCartLine = {
  photo?: string;
  photoDraft?: LocalPhotoDraft;
  id: string;
  productId: string;
  supplier: ShopPreviewProduct["supplier"];
  title: string;
  variant: string;
  variantKey: string;
  variants: ShopCartVariant[];
  owner: string;
  dog: string;
  cents: number;
  quantity: number;
};
export type ShopCartDraft = {
  variant: string;
  owner: string;
  dog: string;
  quantity: number;
};

function validPrice(cents: unknown): cents is number {
  return (
    typeof cents === "number" && Number.isSafeInteger(cents) && cents >= 1 && cents <= 1_000_000
  );
}
export function validCartQuantity(quantity: unknown): quantity is number {
  return (
    typeof quantity === "number" &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= SHOP_CART_MAX_QUANTITY
  );
}
function validNames(draft: ShopCartDraft) {
  return (
    typeof draft.owner === "string" &&
    typeof draft.dog === "string" &&
    draft.owner.trim().length <= SHOP_CART_MAX_NAME &&
    draft.dog.trim().length > 0 &&
    draft.dog.trim().length <= SHOP_CART_MAX_NAME
  );
}
export function cartVariantsForProduct(product: ShopPreviewProduct): ShopCartVariant[] {
  const seen = new Set<string>();
  const result: ShopCartVariant[] = [];
  for (const variant of product.variants) {
    if (variant.available === false || !variant.label.trim()) continue;
    const key = variant.id !== undefined ? "id:" + variant.id : "label:" + variant.label;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ key, label: variant.label });
  }
  return result;
}
function resolveVariant(variants: ShopCartVariant[], value: string) {
  if (typeof value !== "string" || !value) return null;
  const exact = variants.find((v) => v.key === value);
  if (exact) return exact;
  const rawId = variants.find((v) => v.key === "id:" + value);
  if (rawId) return rawId;
  const byLabel = variants.filter((v) => v.label === value);
  return byLabel.length === 1 ? byLabel[0] : null;
}
export function cartVariantPrice(product: ShopPreviewProduct, key: string) {
  const v = product.variants.find(
    (v) => (v.id !== undefined ? "id:" + v.id : "label:" + v.label) === key,
  );
  return v && v.available !== false ? variantEuro(product, v) : null;
}
export function createCartLine(
  product: ShopPreviewProduct,
  draft: ShopCartDraft,
  id: string,
  photo?: string,
): ShopCartLine | null {
  if (
    !!product.photoPersonalization !== !!photo ||
    !id ||
    !validCartQuantity(draft.quantity) ||
    !validNames(draft)
  )
    return null;
  const variants = cartVariantsForProduct(product);
  const selected = resolveVariant(variants, draft.variant);
  if (!selected) return null;
  const cents = cartVariantPrice(product, selected.key);
  if (!validPrice(cents)) return null;
  return {
    id,
    ...(photo ? { photo } : {}),
    productId: product.id,
    supplier: product.supplier,
    title: product.title,
    variant: selected.label,
    variantKey: selected.key,
    variants,
    owner: draft.owner.trim(),
    dog: draft.dog.trim(),
    cents,
    quantity: draft.quantity,
  };
}
/** Replace an item's personalisation and selected available supplier variant without touching its price. */
export function editCartLine(line: ShopCartLine, draft: ShopCartDraft): ShopCartLine | null {
  const variant = resolveVariant(line.variants, draft.variant);
  if (!variant || !validCartQuantity(draft.quantity) || !validNames(draft)) return null;
  return {
    ...line,
    variant: variant.label,
    variantKey: variant.key,
    quantity: draft.quantity,
    owner: draft.owner.trim(),
    dog: draft.dog.trim(),
  };
}
export function cartDraft(line: ShopCartLine): ShopCartDraft {
  return { variant: line.variantKey, owner: line.owner, dog: line.dog, quantity: line.quantity };
}
export function cartLineSubtotal(line: Pick<ShopCartLine, "cents" | "quantity">) {
  if (!validPrice(line.cents) || !validCartQuantity(line.quantity)) return 0;
  return line.cents * line.quantity;
}
export function cartSubtotal(lines: readonly ShopCartLine[]) {
  return lines.reduce((n, line) => n + cartLineSubtotal(line), 0);
}
export function cartCount(lines: readonly ShopCartLine[]) {
  return lines.reduce((n, line) => n + (validCartQuantity(line.quantity) ? line.quantity : 0), 0);
}
export function canReviewCart(lines: readonly ShopCartLine[]) {
  return (
    lines.length > 0 &&
    lines.length <= SHOP_CART_MAX_LINES &&
    new Set(lines.map((line) => line.id)).size === lines.length &&
    lines.every(
      (line) =>
        validPrice(line.cents) &&
        validCartQuantity(line.quantity) &&
        validNames(cartDraft(line)) &&
        (!line.photoDraft || photoDraftMatchesLine(line.photoDraft,line)) &&
        Boolean(line.id) &&
        resolveVariant(line.variants, line.variantKey)?.label === line.variant,
    )
  );
}

/** A live Admin catalogue may be edited while a test cart is open. Require explicit review of price changes. */
export function cartCurrentProduct(line: ShopCartLine, products: readonly ShopPreviewProduct[]) {
  return products.find((p) => p.id === line.productId && p.supplier === line.supplier);
}
export function cartLineIsCurrent(line: ShopCartLine, products: readonly ShopPreviewProduct[]) {
  const product = cartCurrentProduct(line, products);
  if (
    !product ||
    !!product.photoPersonalization !== !!line.photo ||
    (line.photoDraft && !photoDraftMatchesLine(line.photoDraft,line)) ||
    cartVariantPrice(product, line.variantKey) !== line.cents
  )
    return false;
  const variant = resolveVariant(cartVariantsForProduct(product), line.variantKey);
  return Boolean(variant && variant.label === line.variant);
}
