import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  findPublicShopProduct,
  isPublicShopEnabled,
  parsePublicShopSlug,
  toPublicShopProducts,
} from "../lib/shop-public-catalog.ts";

const product = (overrides = {}) => ({
  id: "a".repeat(24),
  supplier: "Printify",
  title: "Tričko",
  category: "Oblečenie",
  description: "Popis",
  priceCents: 2490,
  image: "https://images.printify.com/mockup/x/1.jpg",
  gallery: [{ url: "https://images.printify.com/mockup/x/1.jpg", variantIds: [] }],
  variants: [{ id: "1", label: "M", available: true }],
  live: true,
  ...overrides,
});

test("public shop stays closed unless the owner explicitly enables it", () => {
  assert.equal(isPublicShopEnabled("1"), true);
  for (const value of [undefined, null, "", "0", "true", "yes", 1, true])
    assert.equal(isPublicShopEnabled(value), false);
});

test("only sellable Printify/Printful products reach the public catalogue", () => {
  const products = toPublicShopProducts([
    product(),
    product({ id: "b".repeat(24), priceCents: null }),
    product({ id: "c".repeat(24), image: null, gallery: [] }),
    product({ id: "d".repeat(24), live: false }),
    product({ id: "e".repeat(24), variants: [{ id: "1", label: "M", available: null }] }),
    product({ id: "f".repeat(24), variants: [{ id: "1", label: "M", available: false }] }),
    product({ id: "1".repeat(24), photoPersonalization: true }),
    product({
      id: "12345",
      supplier: "Printful",
      title: "Hrnček",
      category: "Domov",
      image: "https://files.cdn.printful.com/upload/product-templates/ab/x_t",
      gallery: [],
    }),
  ]);
  assert.deepEqual(
    products.map((item) => item.slug),
    ["printful-12345", `printify-${"a".repeat(24)}`],
  );
  assert.equal(products[1].priceCents, 2490);
  assert.deepEqual(products[1].variants, ["M"]);
  assert.doesNotMatch(JSON.stringify(products), /supplier|cost|Printify|Printful/);
});

test("public slugs are supplier-scoped and validated", () => {
  assert.deepEqual(parsePublicShopSlug(`printify-${"a".repeat(24)}`), {
    supplier: "Printify",
    id: "a".repeat(24),
  });
  assert.deepEqual(parsePublicShopSlug("printful-12345"), { supplier: "Printful", id: "12345" });
  assert.equal(parsePublicShopSlug("printify-123"), null);
  assert.equal(parsePublicShopSlug("printful-abc"), null);
  assert.equal(parsePublicShopSlug("../../etc"), null);
  assert.equal(findPublicShopProduct([product()], "printful-999"), null);
  assert.equal(findPublicShopProduct([product()], `printify-${"a".repeat(24)}`).title, "Tričko");
});

test("public routes 404 while gated and contain no checkout or payment", () => {
  for (const path of ["../app/obchod/page.tsx", "../app/obchod/[slug]/page.tsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /notFound\(\)/);
    assert.match(source, /index: false|publicShopProductMetadata/);
    assert.doesNotMatch(source, /stripe|checkout|objednať a zaplatiť/i);
  }
  const server = readFileSync(new URL("../lib/shop-public-server.ts", import.meta.url), "utf8");
  assert.match(server, /isPublicShopEnabled\(bindings\.PSIPEDIA_PUBLIC_SHOP\)/);
});

test("public catalogue and detail respect admin settings and fail closed without writes", () => {
  const server = readFileSync(new URL("../lib/shop-public-server.ts", import.meta.url), "utf8");
  assert.match(server, /applyShopCatalog\(settings, products, atlas\?\.options\)/);
  assert.match(server, /readCanonicalBreedOptions\(shopCatalogDatabase\(\)\)/);
  assert.match(server, /findPublicShopProduct\(applyShopCatalog\(settings, products, atlas\.options\), slug\)/);
  assert.equal((server.match(/readShopCatalogSettingsReadOnly\(\)/g) || []).length, 2);
  const store = readFileSync(new URL("../lib/shop-catalog-store.ts", import.meta.url), "utf8");
  const publicRead = store
    .split("export async function readShopCatalogSettingsReadOnly")[1]
    .split("export async function saveShopCatalogSettings")[0];
  assert.doesNotMatch(publicRead, /ensureSchema|CREATE TABLE|INSERT|UPDATE/);
});

test("public categories have a direct URL and use the same gated catalogue", () => {
  const main = readFileSync(new URL("../app/obchod/page.tsx", import.meta.url), "utf8");
  const page = readFileSync(
    new URL("../app/obchod/kategoria/[id]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(main, /\/obchod\/kategoria\/\$\{category.id\}/);
  assert.match(page, /readPublicShopCatalog\(\)/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /publicShopCategoryMetadata/);
});

test("Only assigned breed names reach the catalogue, never internal atlas IDs", () => {
  const [p] = toPublicShopProducts([
    product({ breedIds: [7, 9], breedNames: ["Jazvečík", "Labradorský retriever", "Jazvečík"] }),
  ]);
  assert.deepEqual(p.breedNames, ["Jazvečík", "Labradorský retriever"]);
  assert.ok(!("breedIds" in p));
});
