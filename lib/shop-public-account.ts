import type { PublicShopProduct } from "./shop-public-catalog";

/**
 * Preparation for the public shop customer account. Registration and login
 * are not active yet: nothing here creates an account, sends data anywhere
 * or stores credentials. Favorites and the address draft live only in the
 * visitor's browser until the owner launches the sale and real accounts
 * are designed separately.
 */

export const publicAccountNotice =
  "Zákaznícke konto zatiaľ nie je aktívne. Prihlásenie ani registrácia sa ešte nedajú použiť a nič, čo tu vyplníte, sa nikam neodosiela.";

export type PublicAccountSection = {
  id: "prihlasenie" | "objednavky" | "oblubene" | "adresy";
  label: string;
};

export const publicAccountSections: PublicAccountSection[] = [
  { id: "prihlasenie", label: "Prihlásenie a registrácia" },
  { id: "objednavky", label: "Moje objednávky" },
  { id: "oblubene", label: "Obľúbené produkty" },
  { id: "adresy", label: "Uložené adresy" },
];

/** Favorite product slugs, toggled by the heart on catalogue and detail. */
export function togglePublicFavorite(favorites: readonly string[], slug: string): string[] {
  const clean = slug.trim();
  if (!clean) return [...favorites];
  return favorites.includes(clean)
    ? favorites.filter((item) => item !== clean)
    : [...favorites, clean];
}

/**
 * Undo for an accidental favorite removal in the account list: the slug
 * goes back to its original position. A slug that is already back (for
 * example re-added by the catalogue heart meanwhile) is never duplicated.
 */
export function restoreRemovedPublicFavorite(
  favorites: readonly string[],
  slug: string,
  index: number,
): string[] {
  const clean = slug.trim();
  if (!clean || favorites.includes(clean)) return [...favorites];
  const at = Number.isFinite(index)
    ? Math.min(Math.max(Math.trunc(index), 0), favorites.length)
    : favorites.length;
  return [...favorites.slice(0, at), clean, ...favorites.slice(at)];
}

export function parseStoredPublicFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0),
      ),
    ];
  } catch {
    return [];
  }
}

/**
 * Favorite slugs that still exist in the catalogue, order preserved.
 * Stored favorites outlive catalogue changes, so the account page prunes
 * stale slugs from storage; otherwise the favorites count would promise
 * products that no longer render anywhere.
 */
export function prunePublicFavorites(
  favorites: readonly string[],
  products: readonly PublicShopProduct[],
): string[] {
  const known = new Set(products.map((product) => product.slug));
  return [...new Set(favorites)].filter((slug) => known.has(slug));
}

/** Favorites always render from the current catalogue; stale slugs drop out. */
export function favoritePublicProducts(
  favorites: readonly string[],
  products: readonly PublicShopProduct[],
): PublicShopProduct[] {
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  return favorites.flatMap((slug) => {
    const product = bySlug.get(slug);
    return product ? [product] : [];
  });
}

export type PublicAddressDraft = {
  name: string;
  street: string;
  city: string;
  postalCode: string;
  country: "SK" | "CZ";
};

export const emptyPublicAddressDraft: PublicAddressDraft = {
  name: "",
  street: "",
  city: "",
  postalCode: "",
  country: "SK",
};

/** Local validation for the address draft proposal; nothing is submitted. */
export function validatePublicAddressDraft(
  draft: PublicAddressDraft,
): Partial<Record<keyof PublicAddressDraft, string>> {
  const errors: Partial<Record<keyof PublicAddressDraft, string>> = {};
  if (draft.name.trim().length < 3) errors.name = "Zadajte meno a priezvisko.";
  if (draft.street.trim().length < 3) errors.street = "Zadajte ulicu a číslo domu.";
  if (draft.city.trim().length < 2) errors.city = "Zadajte mesto.";
  if (!/^\d{3}\s?\d{2}$/.test(draft.postalCode.trim()))
    errors.postalCode = "PSČ zadajte v tvare 123 45.";
  if (draft.country !== "SK" && draft.country !== "CZ") errors.country = "Vyberte krajinu.";
  return errors;
}

export function parseStoredPublicAddressDraft(raw: string | null): PublicAddressDraft {
  if (!raw) return { ...emptyPublicAddressDraft };
  try {
    const parsed = JSON.parse(raw) as Partial<PublicAddressDraft>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      street: typeof parsed.street === "string" ? parsed.street : "",
      city: typeof parsed.city === "string" ? parsed.city : "",
      postalCode: typeof parsed.postalCode === "string" ? parsed.postalCode : "",
      country: parsed.country === "CZ" ? "CZ" : "SK",
    };
  } catch {
    return { ...emptyPublicAddressDraft };
  }
}
