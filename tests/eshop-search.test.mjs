import assert from "node:assert/strict";
import test from "node:test";
import { filterPublishedEshops } from "../lib/eshop-search.ts";
test("searches the whole published shop list by name, slug or tags without changing ranking", () => {
  const shops = Array.from({length: 120}, (_, i) => ({name: "Shop " + i, slug: "shop-" + i, focusTags: []}));
  shops.push({name:"SpokojnýPes",slug:"spokojny-pes",focusTags:["Výcvik"]}, {name:"Panakei",slug:"panakei",focusTags:["Výživa"]});
  assert.deepEqual(filterPublishedEshops(shops, "PANÁKEI"), [shops[121]]);
  assert.deepEqual(filterPublishedEshops(shops, "spokojny pes"), [shops[120]]);
  assert.deepEqual(filterPublishedEshops(shops, "vycvik"), [shops[120]]);
  assert.equal(filterPublishedEshops(shops, "shop").length, 120);
  assert.deepEqual(filterPublishedEshops(shops, "nonexistent"), []);
  assert.equal(filterPublishedEshops(shops, ""), shops);
});
