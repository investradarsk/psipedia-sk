import test from "node:test";
import assert from "node:assert/strict";
import {
  initialShopCatalog,
  shopProductEdit,
  applyShopCatalogMutation,
  applyShopCatalog,
} from "../lib/shop-catalog-settings.ts";
import { sharedShopProducts } from "../lib/shop-share-preview.ts";
const atlas = [
  { id: 37, name: "Labradorský retriever" },
  { id: 41, name: "Zlatý retriever" },
];
import { motifGroups, seriesCards, motifTitle } from "../lib/shop-motif-series.ts";
const products = ["a", "b"].map((letter, i) => {
  const id = letter.repeat(24);
  return {
    id,
    supplier: "Printify",
    title: "Ranná káva",
    description: "Potlač",
    category: "Tričká",
    priceCents: 1900,
    image: "https://images.printify.com/mockup/" + id + "/1.jpg",
    live: false,
    variants: [{ id: String(i), label: "Black / M", available: true }],
  };
});
function save(settings, index, fields) {
  return applyShopCatalogMutation(
    settings,
    {
      kind: "product",
      revision: settings.revision,
      value: {
        ...shopProductEdit(settings, products[index]),
        categoryId: "tricka",
        breedIds: [atlas[index].id],
        motifSeries: " Ranná  Káva ",
        ...fields,
      },
    },
    products,
    undefined,
    atlas,
  );
}
const settings = save(save(initialShopCatalog(), 0), 1);
const [a, b] = applyShopCatalog(settings, products, atlas);
test("a series uses actual products and preserves the filtered representative", () => {
  const groups = motifGroups([a, b]);
  assert.deepEqual(seriesCards([a, b], groups), [a]);
  assert.deepEqual(seriesCards([b], groups), [b]);
  assert.equal(motifTitle(b), "Ranná káva · Zlatý retriever");
  const guests = sharedShopProducts([a, b]);
  assert.equal(motifGroups(guests).size, 2);
  assert.equal(guests[0].motifSeries, "1");
  assert.notEqual(guests[1].motifSeries, b.motifSeries);
  assert.equal(
    motifGroups(applyShopCatalog(save(settings, 0, { hidden: true }), products, atlas)).size,
    0,
  );
});
test("unsupported, mismatched and ambiguous prints remain separate", () => {
  for (const patch of [
    { motifSeries: undefined },
    { image: null },
    { breedNames: a.breedNames },
    { breedNames: [] },
    { photoPersonalization: true },
    { priceCents: 1800 },
    { priceCurrency: "USD" },
    { supplier: "Printful" },
    { blueprintId: 22 },
    { category: "Iné" },
    { sizeGuide: "L" },
    { variants: [] },
    ...[null, false].map((available) => ({ variants: [{ ...b.variants[0], available }] })),
    { variants: [{ ...b.variants[0], label: "Black / L" }] },
  ]) {
    assert.equal(motifGroups([a, { ...b, ...patch }]).size, 0, JSON.stringify(patch));
  }
});
test("series can be cleared, omitted on older clients and cannot use ambiguous tags", () => {
  assert.equal(
    save(settings, 1, { motifSeries: undefined }).edits.at(-1).motifSeries,
    b.motifSeries,
  );
  assert.equal(save(settings, 1, { motifSeries: "" }).edits.at(-1).motifSeries, undefined);
  for (const fields of [
    { breedIds: [] },
    { breedIds: [37, 41] },
    { categoryId: null },
    { photoPersonalization: true },
    { motifSeries: "a".repeat(65) },
  ])
    assert.throws(() => save(settings, 1, fields));
});
