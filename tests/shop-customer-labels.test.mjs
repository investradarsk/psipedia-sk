import test from "node:test";
import assert from "node:assert/strict";
import { catalogMatcher, customerVariant } from "../lib/shop-customer-labels.ts";

test("search combines breed, title and category in either order without diacritics", () => {
  const product = {
    title: "Na prechádzke",
    category: "Tričká",
    description: "Motív – čierny labrador",
  };
  assert.ok(catalogMatcher("  LABRADOR   tricka ")(product));
  assert.ok(catalogMatcher("prechadzke cierny")(product));
  assert.ok(!catalogMatcher("hrncek labrador")(product));
  assert.ok(catalogMatcher(" ")({ ...product, description: null }));
});
test("supplier labels retain size codes and unknown names", () => {
  assert.equal(customerVariant("Forest Green / L"), "Lesná zelená / L");
  assert.equal(customerVariant("BLACK / One Size"), "Čierna / Univerzálna veľkosť");
  assert.equal(customerVariant("Neo 42 / XXL"), "Neo 42 / XXL");
});
