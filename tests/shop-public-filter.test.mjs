import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  filterPublicShopProducts,
  readCatalogView,
  writeCatalogView,
  defaultCatalogView,
  highlightShopSearchText,
  isPublicShopPriceRange,
  isPublicShopSearchShortcut,
  isPublicShopSort,
  normalizeShopSearchText,
  pagePublicShopProducts,
  PUBLIC_SHOP_PAGE_SIZE,
  publicShopCategories,
  publicShopPriceRanges,
  publicShopResultLabel,
  publicShopProductPrice,
  publicShopProductSizes,
  publicShopSizeCounts,
  publicShopSearchSuggestions,
  publicShopSizes,
} from "../lib/shop-public-filter.ts";

const product = (overrides = {}) => ({
  slug: "printify-abc",
  title: "Tričko Ja, pes a pivo",
  category: "Oblečenie",
  description: "Bavlnené tričko pre psíčkarov",
  priceCents: 2490,
  image: "https://images.printify.com/mockup/x/1.jpg",
  gallery: ["https://images.printify.com/mockup/x/1.jpg"],
  variants: ["S", "M", "L"],
  ...overrides,
});

const products = [
  product(),
  product({
    slug: "printful-1",
    title: "Hrnček Môj parťák",
    category: "Domov",
    description: "Keramický hrnček",
    priceCents: 1490,
    variants: ["330 ml"],
  }),
  product({
    slug: "printful-2",
    title: "Taška Všetko pre psa",
    category: "Doplnky",
    description: "Plátená taška",
    priceCents: 1690,
    variants: ["Jedna veľkosť"],
  }),
];

test("search ignores Slovak diacritics and case, all terms must match", () => {
  assert.equal(normalizeShopSearchText("  Tričko   ŽĹŤ "), "tricko zlt");
  assert.deepEqual(
    filterPublicShopProducts(products, { query: "TRICKO pivo" }).map((item) => item.slug),
    ["printify-abc"],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, { query: "hrncek" }).map((item) => item.slug),
    ["printful-1"],
  );
  assert.equal(filterPublicShopProducts(products, { query: "tričko hrnček" }).length, 0);
  assert.equal(filterPublicShopProducts(products, { query: "  " }).length, 3);
});

test("category filter and category list are exact and Slovak-sorted", () => {
  assert.deepEqual(publicShopCategories(products), ["Domov", "Doplnky", "Oblečenie"]);
  assert.deepEqual(
    filterPublicShopProducts(products, { category: "Domov" }).map((item) => item.slug),
    ["printful-1"],
  );
  assert.equal(filterPublicShopProducts(products, { category: "domov" }).length, 0);
  assert.equal(filterPublicShopProducts(products, { category: "" }).length, 3);
});

test("sorting by price and title, recommended keeps catalogue order", () => {
  assert.deepEqual(
    filterPublicShopProducts(products, { sort: "cena-vzostupne" }).map((item) => item.priceCents),
    [1490, 1690, 2490],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, { sort: "cena-zostupne" }).map((item) => item.priceCents),
    [2490, 1690, 1490],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, { sort: "nazov" }).map((item) => item.title),
    ["Hrnček Môj parťák", "Taška Všetko pre psa", "Tričko Ja, pes a pivo"],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, {}).map((item) => item.slug),
    products.map((item) => item.slug),
  );
  // Filtering never mutates the caller's array order.
  assert.deepEqual(
    products.map((item) => item.slug),
    ["printify-abc", "printful-1", "printful-2"],
  );
  assert.equal(isPublicShopSort("cena-vzostupne"), true);
  assert.equal(isPublicShopSort("najnovsie"), false);
});

test("result label uses Slovak plural forms", () => {
  assert.equal(publicShopResultLabel(0), "0 produktov");
  assert.equal(publicShopResultLabel(1), "1 produkt");
  assert.equal(publicShopResultLabel(3), "3 produkty");
  assert.equal(publicShopResultLabel(5), "5 produktov");
});

test("highlighting marks matched words without diacritics and reassembles the text", () => {
  const segments = highlightShopSearchText("Tričko Ja, pes a pivo", "tricko pivo");
  assert.equal(segments.map((segment) => segment.text).join(""), "Tričko Ja, pes a pivo");
  assert.deepEqual(
    segments.filter((segment) => segment.matched).map((segment) => segment.text),
    ["Tričko", "pivo"],
  );
  assert.deepEqual(highlightShopSearchText("Hrnček", ""), [{ text: "Hrnček", matched: false }]);
  assert.deepEqual(highlightShopSearchText("Hrnček", "taska"), [
    { text: "Hrnček", matched: false },
  ]);
});

test("empty-search suggestions come only from the real catalogue", () => {
  const suggestions = publicShopSearchSuggestions(products, "tričká");
  assert.ok(suggestions.some((item) => item.label === "Tričko Ja, pes a pivo"));
  for (const item of suggestions) {
    assert.ok(
      products.some((entry) => entry.title === item.label || entry.category === item.label),
    );
  }
  assert.deepEqual(publicShopSearchSuggestions(products, "xyz"), []);
  assert.deepEqual(publicShopSearchSuggestions(products, "ab"), []);
  assert.deepEqual(publicShopSearchSuggestions([], "tričko"), []);
});

test("catalogue page wires the filter behind the existing gate", () => {
  const page = readFileSync(new URL("../app/obchod/page.tsx", import.meta.url), "utf8");
  assert.match(page, /PublicShopCatalog/);
  assert.match(page, /readPublicShopCatalog/);
  assert.match(page, /notFound\(\)/);
  const component = readFileSync(
    new URL("../components/public-shop-catalog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /Zrušiť filter/);
  assert.match(component, /<mark/);
  assert.match(component, /Možno hľadáte/);
  assert.match(component, /href="\/clanky"/);
  assert.doesNotMatch(component, /costCents|marginCents|productionCost/i);
});

test("price filter uses real catalogue bands and combines with search", () => {
  assert.deepEqual(
    publicShopPriceRanges(products).map((range) => [range.value, range.count]),
    [
      ["do-20", 2],
      ["20-az-30", 1],
    ],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, { priceRange: "do-20" }).map((item) => item.slug),
    ["printful-1", "printful-2"],
  );
  assert.deepEqual(
    filterPublicShopProducts(products, { priceRange: "20-az-30", query: "tricko" }).map(
      (item) => item.slug,
    ),
    ["printify-abc"],
  );
  assert.equal(filterPublicShopProducts(products, { priceRange: "nad-30" }).length, 0);
  assert.equal(filterPublicShopProducts(products, { priceRange: "" }).length, 3);
  assert.equal(isPublicShopPriceRange("do-20"), true);
  assert.equal(isPublicShopPriceRange("zadarmo"), false);
  const component = readFileSync(
    new URL("../components/public-shop-catalog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /Všetky ceny/);
  assert.match(component, /publicShopPriceRanges/);
});

test("catalogue paging shows one page at a time and clamps counts", () => {
  const many = Array.from({ length: 122 }, (_, index) =>
    product({ slug: `p-${index}`, title: `Produkt ${index}` }),
  );
  const first = pagePublicShopProducts(many, PUBLIC_SHOP_PAGE_SIZE);
  assert.equal(first.items.length, 24);
  assert.equal(first.shown, 24);
  assert.equal(first.total, 122);
  assert.equal(first.remaining, 98);
  assert.equal(first.hasMore, true);
  const last = pagePublicShopProducts(many, PUBLIC_SHOP_PAGE_SIZE * 6);
  assert.equal(last.items.length, 122);
  assert.equal(last.hasMore, false);
  assert.equal(pagePublicShopProducts(many, -5).shown, 0);
  assert.equal(pagePublicShopProducts([], 24).total, 0);
});

test("catalogue renders a load-more button instead of every product", () => {
  const component = readFileSync("components/public-shop-catalog.tsx", "utf8");
  assert.match(component, /page\.items\.map/);
  assert.match(component, /Zobraziť ďalšie produkty/);
  assert.match(component, /Zobrazených/);
});

test("size filter reads real sizes from variant labels only", () => {
  const catalogue = [
    product({ variants: ["White / S", "White / M", "White / 5XL"] }),
    product({ slug: "printify-def", variants: ["Biela – XL", "Biela – 2XL"] }),
    product({ slug: "printful-1", variants: ["330 ml"] }),
    product({ slug: "printful-2", variants: ["Jedna veľkosť"] }),
  ];
  assert.deepEqual(publicShopProductSizes(catalogue[0]), ["S", "M", "5XL"]);
  assert.deepEqual(publicShopProductSizes(catalogue[2]), []);
  assert.deepEqual(publicShopSizes(catalogue), [
    { size: "S", count: 1 },
    { size: "M", count: 1 },
    { size: "XL", count: 1 },
    { size: "2XL", count: 1 },
    { size: "5XL", count: 1 },
  ]);
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "XL" }).map((item) => item.slug),
    ["printify-def"],
  );
  assert.equal(filterPublicShopProducts(catalogue, { size: "3XL" }).length, 0);
  assert.equal(filterPublicShopProducts(catalogue, { size: "" }).length, 4);
  const component = readFileSync("components/public-shop-catalog.tsx", "utf8");
  assert.match(component, /Všetky veľkosti/);
  assert.match(component, /publicShopSizes/);
});

test("Atlas synonyms, exact breed and combined product filters", () => {
  const shirt = product({
    breedNames: ["Nemecký ovčiak", "Labradorský retriever"],
    variants: ["White / M"],
  });
  const mug = product({
    breedNames: ["Labradorský retriever"],
    category: "Hrnčeky",
    variants: ["330 ml"],
    priceCents: 1490,
  });
  const all = [shirt, mug, product({ title: "Labrador" })];
  assert.deepEqual(filterPublicShopProducts(all, { query: "vlciak tricko" }), [shirt]);
  assert.deepEqual(filterPublicShopProducts(all, { query: "german shepherd" }), [shirt]);
  assert.deepEqual(
    filterPublicShopProducts(all, {
      breed: "Labradorský retriever",
      query: "labrador",
      size: "M",
      priceRange: "20-az-30",
      category: "Oblečenie",
    }),
    [shirt],
  );
  assert.deepEqual(
    filterPublicShopProducts(all, { breed: "Nemecký ovčiak", category: "Hrnčeky" }),
    [],
  );
});
test("URL restores all choices and loading depth while rejecting unsupported values", () => {
  const all = Array.from({ length: 501 }, (_, i) =>
    product({
      slug: String(i),
      breedNames: ["Jazvečík"],
      variants: ["S", "M"],
      priceCents: i ? 2490 : 1490,
    }),
  );
  const view = {
    query: "psík & ja",
    category: "Oblečenie",
    breed: "Jazvečík",
    priceRange: "20-az-30",
    size: "S",
    sort: "nazov",
    shownCount: 48,
  };
  const next = writeCatalogView("?utm_source=test", view);
  assert.deepEqual(readCatalogView(next, all), view);
  assert.equal(writeCatalogView(next, defaultCatalogView), "utm_source=test");
  assert.deepEqual(
    readCatalogView("?strany=9999&plemeno=foo&cena=nad-30&velkost=L&kategoria=abc&zoradit=x", all),
    defaultCatalogView,
  );
  assert.equal(pagePublicShopProducts(all, readCatalogView(next, all).shownCount).shown, 48);
});

test("price filter, sorting and counts use the chosen size's variant price", () => {
  // Cheapest variant is S at 24,90 €, but 5XL costs 34,90/36,90 € by colour.
  const shirt = product({
    variants: ["White / S", "White / 5XL", "Black / 5XL"],
    variantPrices: [
      { label: "White / S", priceCents: 2490 },
      { label: "White / 5XL", priceCents: 3490 },
      { label: "Black / 5XL", priceCents: 3690 },
    ],
  });
  const hoodie = product({
    slug: "printify-hoodie",
    title: "Mikina",
    priceCents: 3190,
    variants: ["S", "5XL"],
  });
  const catalogue = [shirt, hoodie];

  assert.deepEqual(publicShopProductPrice(shirt), { priceCents: 2490, isFrom: true });
  assert.deepEqual(publicShopProductPrice(shirt, "S"), { priceCents: 2490, isFrom: false });
  assert.deepEqual(publicShopProductPrice(shirt, "5XL"), { priceCents: 3490, isFrom: true });
  assert.deepEqual(publicShopProductPrice(hoodie, "5XL"), { priceCents: 3190, isFrom: false });

  // 5XL is not in the 20–30 € band even though the S variant is.
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "5XL", priceRange: "20-az-30" }),
    [],
  );
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "5XL", priceRange: "nad-30" }).map(
      (item) => item.slug,
    ),
    ["printify-abc", "printify-hoodie"],
  );
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "S", priceRange: "20-az-30" }).map(
      (item) => item.slug,
    ),
    ["printify-abc"],
  );
  // Without a size the cheapest variant still decides, as before.
  assert.equal(filterPublicShopProducts(catalogue, { priceRange: "20-az-30" }).length, 1);

  // Sorting by price compares the chosen size, so the hoodie (31,90 € in
  // every size) beats the shirt's 34,90 € 5XL despite its cheaper S.
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "5XL", sort: "cena-vzostupne" }).map(
      (item) => item.slug,
    ),
    ["printify-hoodie", "printify-abc"],
  );
  assert.deepEqual(
    filterPublicShopProducts(catalogue, { size: "5XL", sort: "cena-zostupne" }).map(
      (item) => item.slug,
    ),
    ["printify-abc", "printify-hoodie"],
  );

  assert.deepEqual(
    publicShopPriceRanges(catalogue, "5XL").map((range) => [range.value, range.count]),
    [["nad-30", 2]],
  );
  assert.deepEqual(publicShopSizeCounts(catalogue, { priceRange: "nad-30" }), [
    { size: "S", count: 1 },
    { size: "5XL", count: 2 },
  ]);
  assert.deepEqual(publicShopSizeCounts(catalogue, { priceRange: "20-az-30" }), [
    { size: "S", count: 1 },
    { size: "5XL", count: 0 },
  ]);

  const component = readFileSync("components/public-shop-catalog.tsx", "utf8");
  assert.match(component, /publicShopProductPrice\(product, size\)/);
  assert.match(component, /publicShopSizeCounts/);
});

test("bare slash jumps to catalogue search only outside editable fields", () => {
  assert.equal(isPublicShopSearchShortcut({ key: "/" }, false), true);
  // Typing a slash into a field must stay typing, not steal focus.
  assert.equal(isPublicShopSearchShortcut({ key: "/" }, true), false);
  for (const event of [
    { key: "/", ctrlKey: true },
    { key: "/", metaKey: true },
    { key: "/", altKey: true },
    { key: "/", defaultPrevented: true },
    { key: "/", isComposing: true },
    { key: "?" },
  ]) {
    assert.equal(isPublicShopSearchShortcut(event, false), false);
  }
  const component = readFileSync("components/public-shop-catalog.tsx", "utf8");
  assert.match(component, /aria-keyshortcuts="\/ Escape"/);
  assert.match(component, /addEventListener\("keydown", onKeyDown\)/);
  assert.match(component, /removeEventListener\("keydown", onKeyDown\)/);
});
