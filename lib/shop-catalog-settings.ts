import { euroPrice } from "./shop-customer-offer.ts";
import { seriesName } from "./shop-motif-series.ts";
import { checkedBreedIds, resolveShopBreeds, shopBreedTitleMatcher, shopProductBreedSuggestion } from "./shop-breeds.ts";
import type { CanonicalBreedOption } from "./breed-options.ts";
import type { ShopPreviewProduct } from "./shop-supplier-preview.ts";

export type ShopCategory = { id: string; name: string; description: string; position: number };
export type ShopProductEdit = {
  motifSeries?: string;
  breedIds?: number[];
  key: string;
  title: string;
  description: string;
  categoryId: string | null;
  priceCents: number | null;
  variantIds: string[] | null;
  sizeGuide: string;
  hidden: boolean;
  photoPersonalization?: boolean;
};
// Printify reads up to 1,500 products and Printful up to 250; every one of
// them may carry an admin edit, so the edit cap must cover both.
export const SHOP_CATALOG_MAX_EDITS = 1_750;
export type ShopCatalogSettings = {
  revision: number;
  categories: ShopCategory[];
  edits: ShopProductEdit[];
};

export function initialShopCatalog(): ShopCatalogSettings {
  return {
    revision: 0,
    categories: [
      {
        id: "tricka",
        name: "Tričká",
        description: "Personalizované tričká pre psíčkarov.",
        position: 10,
      },
      {
        id: "hrnceky",
        name: "Hrnčeky",
        description: "Darčeky na rannú kávu či čaj.",
        position: 20,
      },
      {
        id: "mikiny",
        name: "Mikiny",
        description: "Pohodlné oblečenie s vlastným motívom.",
        position: 30,
      },
      {
        id: "tasky",
        name: "Tašky",
        description: "Praktické osobné tašky a darčeky.",
        position: 40,
      },
    ],
    edits: [],
  };
}

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const clean = (v: unknown, limit: number, mandatory = false): string => {
  if (typeof v !== "string" || v.length > limit || (mandatory && !v.trim()))
    throw Error("Skontroluj dĺžku a povinné polia.");
  return v.trim();
};
export function productKey(product: Pick<ShopPreviewProduct, "supplier" | "id">) {
  return product.supplier + ":" + product.id;
}
type Variant = ShopPreviewProduct["variants"][number] & { id?: string };
export function editableVariants(product: ShopPreviewProduct): (Variant & { id: string })[] {
  return product.variants.filter(
    (v): v is Variant & { id: string } =>
      typeof (v as Variant).id === "string" && !!(v as Variant).id && v.available !== false,
  );
}
export function sortedShopCategories(settings: ShopCatalogSettings) {
  return [...settings.categories].sort(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name, "sk"),
  );
}
// Printify blueprint 6 is the unisex heavy cotton tee used for new designs;
// their titles carry the artwork name, not the garment type.
const BLUEPRINT_CATEGORIES: Record<number, string> = { 6: "tricka" };
function defaultCategory(product: ShopPreviewProduct, categories: ShopCategory[]): string | null {
  const title = product.title.toLowerCase();
  const candidate =
    (product.blueprintId ? BLUEPRINT_CATEGORIES[product.blueprintId] : undefined) ??
    (/mikin|hoodie|sweatshirt/.test(title)
      ? "mikiny"
      : /trič|t-shirt|tee|shirt/.test(title)
        ? "tricka"
        : /hrnček|mug|cup/.test(title)
          ? "hrnceky"
          : /tašk|tote|bag/.test(title)
            ? "tasky"
            : product.category === "Oblečenie"
              ? "tricka"
              : product.category === "Domov"
                ? "hrnceky"
                : product.category === "Doplnky"
                  ? "tasky"
                  : null);
  return categories.some((x) => x.id === candidate) ? candidate : null;
}
/** A product explicitly promising the customer's photo must expose the demo uploader.
 * Generic breed portraits, illustrations and “fotogram” are not photo templates. */
export function promisesCustomerPhoto(title: unknown): boolean {
  if (typeof title !== "string") return false;
  const normalized = title.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /\bvlastn(?:ou|a|u)\s+(?:fotk(?:ou|a|u)|fotografi(?:ou|a|u))\b|\bs\s+(?:fotkou|fotografiou)\s+a\s+menom\b/.test(normalized);
}
export function shopProductEdit(
  settings: ShopCatalogSettings,
  product: ShopPreviewProduct,
  suggestBreedIds?: (title: string) => number[],
): ShopProductEdit {
  const saved = settings.edits.find((x) => x.key === productKey(product));
  const title = saved?.title ?? product.title;
  const photoPersonalization = saved?.photoPersonalization === true || promisesCustomerPhoto(title);
  const suggested = suggestBreedIds ? shopProductBreedSuggestion(suggestBreedIds, title, saved?.description ?? product.description, photoPersonalization) : [];
  const breedIds = saved?.breedIds ?? (suggested.length ? suggested : undefined);
  if (saved) return { ...saved, breedIds, photoPersonalization };
  return {
      key: productKey(product),
      breedIds,
      title: product.title,
      description: product.description,
      categoryId: defaultCategory(product, settings.categories),
      priceCents: euroPrice(product),
      variantIds: null,
      sizeGuide: "",
      hidden: false,
      photoPersonalization,
    };
}
export function applyShopCatalog(
  settings: ShopCatalogSettings,
  products: ShopPreviewProduct[],
  atlas: readonly CanonicalBreedOption[] = [],
) {
  const names = new Map(atlas.map((b) => [b.id, b.name]));
  const suggestBreedIds = shopBreedTitleMatcher(atlas);
  return products.flatMap((product) => {
    const edit = shopProductEdit(settings, product, suggestBreedIds);
    if (edit.hidden) return [];
    const category =
      settings.categories.find((x) => x.id === edit.categoryId)?.name ?? "Nezaradené";
    const ids = edit.variantIds;
    const variants =
      ids === null
        ? product.variants
        : product.variants.filter((v) => {
            const id = (v as Variant).id;
            return id !== undefined && ids.includes(id) && v.available !== false;
          });
    const keptIds = new Set(variants.flatMap((v) => (v.id ? [v.id] : [])));
    const gallery =
      ids === null || !product.gallery
        ? product.gallery
        : product.gallery.flatMap((image) => {
            if (!image.variantIds.length) return [image]; // unassociated product photo
            const variantIds = image.variantIds.filter((id) => keptIds.has(id));
            return variantIds.length ? [{ ...image, variantIds }] : [];
          });
    const image = gallery === undefined ? product.image : (gallery[0]?.url ?? null);
    const savedEdit = settings.edits.some((x) => x.key === productKey(product));
    const fromSupplier =
      product.priceCurrency === "EUR" && product.variants.some((v) => !!v.retailCents);
    const prices = variants.flatMap((v) =>
      v.available !== false && v.retailCents ? [v.retailCents] : [],
    );
    return [
      {
        ...product,
        motifSeries:
          !edit.photoPersonalization && edit.breedIds?.length === 1 &&
          edit.categoryId &&
          settings.categories.some((c) => c.id === edit.categoryId)
            ? edit.motifSeries
            : undefined,
        breedNames: resolveShopBreeds(edit.breedIds, names),
        title: edit.title,
        description: edit.description,
        category,
        priceCents: fromSupplier
          ? prices.length
            ? Math.min(...prices)
            : null
          : savedEdit
            ? edit.priceCents
            : product.priceCents,
        priceCurrency: savedEdit && edit.priceCents !== null ? "EUR" : product.priceCurrency,
        variants:
          !fromSupplier && savedEdit && edit.priceCents !== null
            ? variants.map((v) => ({ ...v, retailCents: undefined }))
            : variants,
        image,
        gallery,
        sizeGuide: edit.sizeGuide,
        photoPersonalization: edit.photoPersonalization === true,
      },
    ];
  });
}
export function applyShopCatalogMutation(
  settings: ShopCatalogSettings,
  payload: unknown,
  products: ShopPreviewProduct[],
  newId: () => string = () => crypto.randomUUID(),
  atlas: readonly CanonicalBreedOption[] | null = null,
): ShopCatalogSettings {
  if (!object(payload) || payload.revision !== settings.revision || !object(payload.value))
    throw Error("Katalóg sa medzičasom zmenil. Obnov stránku a skús znova.");
  const x = payload.value;
  if (payload.kind === "category") {
    const id = x.id === null ? newId() : clean(x.id, 64, true);
    if (x.id !== null && !settings.categories.some((c) => c.id === id))
      throw Error("Kategória neexistuje.");
    if (x.id === null && settings.categories.length >= 100) throw Error("Najviac 100 kategórií.");
    const name = clean(x.name, 100, true),
      description = clean(x.description, 1000);
    if (name.toLocaleLowerCase("sk") === "nezaradené" || name.toLocaleLowerCase("sk") === "všetky")
      throw Error("Tento názov je vyhradený.");
    if (
      settings.categories.some(
        (c) => c.id !== id && c.name.toLocaleLowerCase("sk") === name.toLocaleLowerCase("sk"),
      )
    )
      throw Error("Kategória s týmto názvom už existuje.");
    if (
      typeof x.position !== "number" ||
      !Number.isInteger(x.position) ||
      x.position < 0 ||
      x.position > 99999
    )
      throw Error("Neplatné poradie.");
    return {
      ...settings,
      revision: settings.revision + 1,
      categories: [
        ...settings.categories.filter((c) => c.id !== id),
        { id, name, description, position: x.position },
      ],
    };
  }
  if (payload.kind === "product") {
    const key = clean(x.key, 100, true),
      product = products.find((p) => productKey(p) === key);
    if (!product) throw Error("Produkt sa nepodarilo overiť u dodávateľa. Obnov katalóg.");
    if (settings.edits.length >= SHOP_CATALOG_MAX_EDITS && !settings.edits.some((e) => e.key === key))
      throw Error("Najviac 1 750 upravených produktov.");
    const categoryId = x.categoryId === null ? null : clean(x.categoryId, 64, true);
    if (categoryId !== null && !settings.categories.some((c) => c.id === categoryId))
      throw Error("Kategória neexistuje.");
    const priceCents = x.priceCents === null ? null : x.priceCents;
    if (
      priceCents !== null &&
      (typeof priceCents !== "number" ||
        !Number.isSafeInteger(priceCents) ||
        priceCents < 1 ||
        priceCents > 1000000)
    )
      throw Error("Zadaj predajnú cenu v EUR od 0,01 do 10 000.");
    let variantIds: string[] | null = null;
    if (x.variantIds !== null) {
      if (
        !Array.isArray(x.variantIds) ||
        x.variantIds.length > 500 ||
        !x.variantIds.every((v) => typeof v === "string")
      )
        throw Error("Neplatné varianty.");
      const allowed = new Set(editableVariants(product).map((v) => v.id));
      if (x.variantIds.some((v) => !allowed.has(v)))
        throw Error("Vybraný variant nie je dostupný v aktuálnom katalógu dodávateľa.");
      variantIds = [...new Set(x.variantIds as string[])];
    }
    if (typeof x.hidden !== "boolean") throw Error("Neplatná viditeľnosť.");
    if (x.photoPersonalization !== undefined && typeof x.photoPersonalization !== "boolean")
      throw Error("Neplatné nastavenie personalizácie fotografie.");
    const breedIds = checkedBreedIds(
      x.breedIds,
      settings.edits.find((e) => e.key === key)?.breedIds,
      atlas,
    );
    const previous = settings.edits.find((e) => e.key === key);
    const motifSeries =
      x.motifSeries === undefined ? previous?.motifSeries : seriesName(x.motifSeries);
    const photoPersonalization = x.photoPersonalization === true || promisesCustomerPhoto(x.title);
    if (motifSeries && (breedIds?.length !== 1 || !categoryId || photoPersonalization))
      throw Error(
        "Pre sériu vyberte kategóriu a jedno plemeno bez vlastnej fotografie, alebo vymažte názov série.",
      );
    const edit: ShopProductEdit = {
      ...(motifSeries ? { motifSeries } : {}),
      key,
      ...(breedIds ? { breedIds } : {}),
      title: clean(x.title, 200, true),
      description: clean(x.description, 5000),
      categoryId,
      priceCents,
      variantIds,
      sizeGuide: clean(x.sizeGuide, 2000),
      hidden: x.hidden,
      photoPersonalization,
    };
    return {
      ...settings,
      revision: settings.revision + 1,
      edits: [...settings.edits.filter((e) => e.key !== key), edit],
    };
  }
  throw Error("Neznáma úprava katalógu.");
}
