import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";

// Old, explicitly priced shop fixtures predate the optional currency field.
// Suppliers use null for unknown currency. Never treat it as a euro quote.
export function euroPrice(p: Pick<ShopPreviewProduct, "priceCurrency" | "priceCents">) {
  return p.priceCurrency === undefined || p.priceCurrency === "EUR" ? p.priceCents : null;
}

export function customerDescription(description: string) {
  const copy = description
    .replace(/<[^>]*>/g, " ")
    .split(/\bKľúčové slová\s*:/i, 1)[0]
    .trim();
  if (/^The Gildan 5000 heavy cotton tee\b/i.test(copy)) {
    return "Unisex tričko Gildan 5000 má klasický strih, okrúhly výstrih a spevnené ramená. Bavlnený úplet má gramáž 180 g/m². Biely variant môže mať jemne krémový odtieň.";
  }
  return copy;
}

export function customerOffer(product: ShopPreviewProduct): ShopPreviewProduct {
  return {
    ...product,
    priceCents: euroPrice(product),
    description: customerDescription(product.description),
  };
}

export function photoLabel(count: number) {
  return count + " " + (count === 1 ? "fotka" : count >= 2 && count <= 4 ? "fotky" : "fotiek");
}
