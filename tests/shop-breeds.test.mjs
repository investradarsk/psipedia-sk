import test from "node:test";
import assert from "node:assert/strict";
import {
  initialShopCatalog,
  shopProductEdit,
  applyShopCatalogMutation,
  applyShopCatalog,
} from "../lib/shop-catalog-settings.ts";
import { sharedShopProducts } from "../lib/shop-share-preview.ts";
import { catalogMatcher } from "../lib/shop-customer-labels.ts";
import { catalogBreeds } from "../lib/shop-breeds.ts";
const atlas = [
  { id: 37, name: "Labradorský retriever" },
  { id: 41, name: "Zlatý retriever" },
];
const p = {
  id: "secret-id",
  supplier: "Printify",
  title: "Ranná káva",
  description: "Hrnček",
  category: "Domov",
  priceCents: 1900,
  image: null,
  live: false,
  variants: [{ id: "internal", label: "White", available: true }],
};
function save(settings, fields, options = atlas) {
  const previous = { ...shopProductEdit(settings, p) };
  delete previous.breedIds;
  return applyShopCatalogMutation(
    settings,
    { kind: "product", revision: settings.revision, value: { ...previous, ...fields } },
    [p],
    undefined,
    options,
  );
}
test("a single product can carry multiple canonical breed IDs, public labels follow renames", () => {
  const settings = save(initialShopCatalog(), { breedIds: [41, 37, 41] });
  assert.deepEqual(settings.edits[0].breedIds, [41, 37]);
  const products = applyShopCatalog(settings, [p], atlas);
  assert.equal(products.length, 1);
  assert.deepEqual(
    catalogBreeds(products),
    atlas.map((b) => b.name),
  );
  const [guest] = sharedShopProducts(products);
  assert.deepEqual(guest.breedNames, ["Zlatý retriever", "Labradorský retriever"]);
  assert.doesNotMatch(JSON.stringify(guest), /breedIds|secret-id|internal/);
  assert.ok(catalogMatcher("golden retriever hrncek")(guest));
  assert.ok(catalogMatcher("labrador ranna")(guest));
  assert.ok(catalogMatcher("", atlas[0].name)(guest));
  assert.ok(!catalogMatcher("", "Jazvečík")(guest));
  assert.deepEqual(
    applyShopCatalog(settings, [p], [{ id: 37, name: "Labrador retriever" }])[0].breedNames,
    ["Labrador retriever"],
  );
  assert.deepEqual(applyShopCatalog(save(settings, { hidden: true }), [p], atlas), []);
});
test("reject forged IDs, preserve links on old clients and during atlas outages, allow intentional reset", () => {
  const settings = save(initialShopCatalog(), { breedIds: [37] });
  for (const breedIds of [[0], [1.5], ["37"], [999], null, "37"])
    assert.throws(() => save(settings, { breedIds }));
  assert.throws(() => save(settings, { breedIds: [] }, null));
  assert.deepEqual(save(settings, { title: "Nový názov" }, null).edits[0].breedIds, [37]);
  assert.deepEqual(save(settings, { breedIds: [37] }, null).edits[0].breedIds, [37]);
  assert.equal(save(settings, { breedIds: [] }).edits[0].breedIds, undefined);
  assert.deepEqual(applyShopCatalog(settings, [p], [])[0].breedNames, []);
});
test("text matches never assign breed tags or expose a stale supplier field", () => {
  const [item] = applyShopCatalog(
    initialShopCatalog(),
    [{ ...p, title: "Labrador", breedNames: ["Labradorský retriever"] }],
    atlas,
  );
  assert.deepEqual(catalogBreeds([item]), []);
  assert.ok(!catalogMatcher("", atlas[0].name)(item));
  assert.ok(catalogMatcher("labrador")(item));
});
