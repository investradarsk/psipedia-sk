import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  shopCatalogStructuredData,
  shopCategoryStructuredData,
  shopProductStructuredData,
} from "../lib/shop-structured-data.ts";

const base = {
  slug: "printify-abc",
  title: "Tričko <script>",
  category: "Tričká",
  description: "Popis",
  priceCents: 2490,
  image: "https://example.com/a.jpg",
  gallery: ["https://example.com/a.jpg"],
  variants: ["M", "L"],
};

test("structured data stays null while the gate is closed", () => {
  assert.equal(shopProductStructuredData(base, false), null);
});

test("single price renders a plain Offer with sku and brand", () => {
  const [product] = shopProductStructuredData(base, true);
  assert.equal(product.offers["@type"], "Offer");
  assert.equal(product.offers.price, "24.90");
  assert.equal(product.sku, "printify-abc");
  assert.equal(product.brand.name, "Psipedia.sk");
});

test("variant prices render an AggregateOffer with low/high", () => {
  const [product] = shopProductStructuredData(
    {
      ...base,
      variantPrices: [
        { label: "M", priceCents: 2490 },
        { label: "XXL", priceCents: 2890 },
      ],
    },
    true,
  );
  assert.equal(product.offers["@type"], "AggregateOffer");
  assert.equal(product.offers.lowPrice, "24.90");
  assert.equal(product.offers.highPrice, "28.90");
  assert.equal(product.offers.offerCount, 2);
});

test("product detail page renders the JSON-LD with escaped <", () => {
  const page = readFileSync(new URL("../app/obchod/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /shopProductStructuredData\(\s*product,\s*true,/);
  assert.match(page, /application\/ld\+json/);
  assert.match(page, /replace\(\/<\/g, "\\\\u003c"\)/);
});

test("catalog ItemList is null when closed/empty and caps at 50", () => {
  assert.equal(shopCatalogStructuredData([base], false), null);
  assert.equal(shopCatalogStructuredData([], true), null);
  const many = Array.from({ length: 60 }, (_, i) => ({ ...base, slug: `printify-${i}` }));
  const list = shopCatalogStructuredData(many, true);
  assert.equal(list.numberOfItems, 60);
  assert.equal(list.itemListElement.length, 50);
  assert.equal(list.itemListElement[0].url, "https://psipedia.sk/obchod/printify-0");
});

test("product breadcrumb links the category when its id is known", () => {
  const [, crumbs] = shopProductStructuredData(base, true, "https://psipedia.sk", "tricka");
  assert.deepEqual(crumbs.itemListElement[1], {
    "@type": "ListItem",
    position: 2,
    name: "Tričká",
    item: "https://psipedia.sk/obchod/kategoria/tricka",
  });
  const [, noCategory] = shopProductStructuredData({ ...base, category: "  " }, true);
  assert.equal(noCategory.itemListElement.length, 2);
  assert.equal(noCategory.itemListElement[1].position, 2);
});

test("category structured data is null closed, ItemList+Breadcrumb when open", () => {
  const category = { id: "tricka", name: "Tričká" };
  assert.equal(shopCategoryStructuredData(category, [base], false), null);
  const [list, crumbs] = shopCategoryStructuredData(category, [base], true);
  assert.equal(list["@type"], "ItemList");
  assert.equal(list.url, "https://psipedia.sk/obchod/kategoria/tricka");
  assert.equal(list.numberOfItems, 1);
  assert.equal(list.itemListElement[0].url, "https://psipedia.sk/obchod/printify-abc");
  assert.deepEqual(crumbs.itemListElement[1], {
    "@type": "ListItem",
    position: 2,
    name: "Tričká",
    item: "https://psipedia.sk/obchod/kategoria/tricka",
  });
  const [empty] = shopCategoryStructuredData(category, [], true);
  assert.equal(empty.numberOfItems, 0);
  const page = readFileSync(
    new URL("../app/obchod/kategoria/[id]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /shopCategoryStructuredData\(category, products, true\)/);
  assert.match(page, /application\/ld\+json/);
});

test("catalogue, info and category metadata carry canonical URLs", () => {
  const catalog = readFileSync(new URL("../app/obchod/page.tsx", import.meta.url), "utf8");
  assert.match(catalog, /alternates: \{ canonical: "\/obchod" \}/);
  const info = readFileSync(
    new URL("../components/public-shop-info-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(info, /alternates: \{ canonical \}/);
  assert.match(info, /robots: \{ index: false, follow: false \}/);
});
