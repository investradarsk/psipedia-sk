import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  publicShopBreedCatalogHref,
  publicShopCategoryBreadcrumbs,
  publicShopCategoryMetadata,
  publicShopProductBreadcrumbs,
  publicShopProductMetadata,
  relatedPublicShopProducts,
} from "../lib/shop-public-product-detail.ts";

const product = (overrides = {}) => ({
  slug: "printify-aaa",
  title: "Tričko Jazvečík",
  category: "Oblečenie",
  description: "Tričko s motívom jazvečíka pre psíčkarov.",
  priceCents: 2490,
  image: "https://images.example.test/tricko.jpg",
  gallery: ["https://images.example.test/tricko.jpg"],
  variants: ["M", "L"],
  ...overrides,
});

test("related products prefer the same category and exclude the product itself", () => {
  const current = product();
  const related = relatedPublicShopProducts(
    [
      current,
      product({ slug: "printful-1", title: "Hrnček", category: "Domov" }),
      product({ slug: "printify-bbb", title: "Tričko tréner" }),
      product({ slug: "printify-bbb", title: "Duplicita" }),
      product({ slug: "printify-ccc", title: "Mikina" }),
    ],
    current,
    3,
  );
  assert.deepEqual(
    related.map((item) => item.slug),
    ["printify-ccc", "printify-bbb", "printful-1"],
  );
  assert.deepEqual(relatedPublicShopProducts([current], current), []);
  assert.deepEqual(relatedPublicShopProducts([current], current, 0), []);
});

test("related products prefer the same breed over the same category", () => {
  const current = product({ breedNames: ["Jazvečík"] });
  const related = relatedPublicShopProducts(
    [
      current,
      // Same category, alphabetically first, but a different breed.
      product({ slug: "printify-bbb", title: "Aaa tričko", breedNames: ["Pudel"] }),
      // Same breed on another product type beats the same-category item.
      product({
        slug: "printful-1",
        title: "Hrnček Jazvečík",
        category: "Domov",
        breedNames: ["Jazvečík"],
      }),
      // Same breed and same category wins over same breed only.
      product({ slug: "printify-ccc", title: "Mikina Jazvečík", breedNames: ["Jazvečík"] }),
      product({ slug: "printful-2", title: "Taška", category: "Domov" }),
    ],
    current,
    4,
  );
  assert.deepEqual(
    related.map((item) => item.slug),
    ["printify-ccc", "printful-1", "printify-bbb", "printful-2"],
  );
});

test("breed catalogue link uses the plemeno filter parameter", () => {
  assert.equal(
    publicShopBreedCatalogHref("Nemecký ovčiak"),
    "/obchod?plemeno=Nemeck%C3%BD%20ov%C4%8Diak",
  );
  assert.equal(publicShopBreedCatalogHref("  Jazvečík "), "/obchod?plemeno=Jazve%C4%8D%C3%ADk");
});

test("detail page links breeds to the filtered catalogue and shows favorites", () => {
  const page = readFileSync(new URL("../app/obchod/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /publicShopBreedCatalogHref/);
  assert.match(page, /PublicFavoritesLink/);
  assert.match(page, /breedNames/);
});

test("breadcrumbs lead from the shop through the category to the product", () => {
  assert.deepEqual(publicShopProductBreadcrumbs(product()), [
    { label: "Obchod", href: "/obchod" },
    { label: "Oblečenie" },
    { label: "Tričko Jazvečík", current: true },
  ]);
  assert.deepEqual(publicShopProductBreadcrumbs(product({ category: "  " })), [
    { label: "Obchod", href: "/obchod" },
    { label: "Tričko Jazvečík", current: true },
  ]);
});

test("product metadata is per-product, noindex and makes no offer claims", () => {
  const metadata = publicShopProductMetadata(product());
  assert.equal(metadata.title, "Tričko Jazvečík | Obchod Psipedia.sk");
  assert.equal(metadata.description, "Tričko s motívom jazvečíka pre psíčkarov.");
  assert.deepEqual(metadata.robots, { index: false, follow: false });
  assert.deepEqual(metadata.openGraph.images, ["https://images.example.test/tricko.jpg"]);
  assert.equal(metadata.alternates.canonical, "/obchod/printify-aaa");
  assert.equal(metadata.openGraph.url, "/obchod/printify-aaa");
  assert.doesNotMatch(JSON.stringify(metadata), /price|offers|availability|InStock|cost/i);
});

test("metadata falls back without a description and truncates long text", () => {
  const fallback = publicShopProductMetadata(product({ description: "  " }));
  assert.match(fallback.description, /Tričko Jazvečík/);
  assert.match(fallback.description, /Predaj zatiaľ nie je spustený/);

  const long = publicShopProductMetadata(product({ description: `Slovo ${"ďalšie ".repeat(60)}` }));
  assert.ok(long.description.length <= 160);
  assert.ok(long.description.endsWith("…"));

  const missing = publicShopProductMetadata(null);
  assert.equal(missing.title, "Produkt | Obchod Psipedia.sk");
  assert.deepEqual(missing.openGraph.images, []);
});

test("detail page stays behind the gate and renders related products", () => {
  const page = readFileSync(new URL("../app/obchod/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /readPublicShopCatalog/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /relatedPublicShopProducts/);
  assert.match(page, /publicShopProductMetadata/);
  assert.match(page, /aria-label="Navigačná cesta"/);
  assert.doesNotMatch(page, /costCents|margin|supplierCost/);
});

test("category breadcrumb links back to the shop and marks the category current", () => {
  assert.deepEqual(publicShopCategoryBreadcrumbs({ name: "Oblečenie" }), [
    { label: "Obchod", href: "/obchod" },
    { label: "Oblečenie", current: true },
  ]);
  const crumbs = publicShopProductBreadcrumbs(product(), "oblecenie");
  assert.deepEqual(crumbs[1], { label: "Oblečenie", href: "/obchod/kategoria/oblecenie" });
});

test("category metadata is per-category, noindex and without sale claims", () => {
  const meta = publicShopCategoryMetadata({
    id: "oblecenie",
    name: "Oblečenie",
    description: "Tričká a mikiny pre psíčkarov.",
  });
  assert.equal(meta.title, "Oblečenie | Obchod Psipedia.sk");
  assert.equal(meta.description, "Tričká a mikiny pre psíčkarov.");
  assert.deepEqual(meta.robots, { index: false, follow: false });
  assert.equal(meta.alternates.canonical, "/obchod/kategoria/oblecenie");
  assert.equal(meta.openGraph.url, "/obchod/kategoria/oblecenie");
  assert.deepEqual(meta.openGraph.images, []);
  const withImage = publicShopCategoryMetadata(
    { id: "oblecenie", name: "Oblečenie", description: "" },
    "https://images.example.test/kategoria.jpg",
  );
  assert.deepEqual(withImage.openGraph.images, ["https://images.example.test/kategoria.jpg"]);
  const fallback = publicShopCategoryMetadata({ id: "domov", name: "Domov", description: "" });
  assert.match(fallback.description, /Predaj zatiaľ nie je spustený/);
  assert.equal(publicShopCategoryMetadata(null).title, "Kategória | Obchod Psipedia.sk");
});

test("category page stays behind the gate with breadcrumbs and a friendly outage state", () => {
  const page = readFileSync(
    new URL("../app/obchod/kategoria/[id]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /readPublicShopCatalog/);
  assert.match(page, /catalogue\.state === "closed"\) notFound\(\)/);
  assert.match(page, /catalog-unavailable/);
  assert.match(page, /publicShopCategoryMetadata/);
  assert.match(page, /aria-label="Navigačná cesta"/);
  assert.doesNotMatch(page, /costCents|margin|supplierCost/);
});
