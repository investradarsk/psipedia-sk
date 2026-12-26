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

import {
  customerOffer,
  customerDescription,
  photoLabel,
  euroPrice,
} from "../lib/shop-customer-offer.ts";
import { createCartLine, cartLineIsCurrent } from "../lib/shop-private-cart.ts";
import { sharedShopProducts } from "../lib/shop-share-preview.ts";
import {
  applyShopCatalog,
  initialShopCatalog,
  shopProductEdit,
} from "../lib/shop-catalog-settings.ts";
test("foreign and unknown amounts cannot enter the EUR editor, demo or cart", () => {
  const product = {
    id: "test",
    title: "Labrador",
    category: "Tričká",
    supplier: "Printify",
    description: "Potlač",
    priceCents: 2490,
    priceCurrency: "EUR",
    variants: [{ id: "1", label: "Black / M", available: true }],
  };
  const draft = { owner: "", dog: "Neo", quantity: 1, variant: "1" };
  const line = createCartLine(product, draft, "line");
  assert.equal(line.cents, 2490);
  for (const priceCurrency of ["USD", "CZK", null, ""]) {
    const foreign = { ...product, priceCurrency };
    const [source] = applyShopCatalog(initialShopCatalog(), [foreign]);
    assert.equal(source.priceCents, 2490);
    assert.equal(source.priceCurrency, priceCurrency);
    assert.equal(customerOffer(source).priceCents, null);
    assert.equal(euroPrice(foreign), null);
    assert.equal(shopProductEdit(initialShopCatalog(), foreign).priceCents, null);
    assert.equal(sharedShopProducts([foreign])[0].priceCents, null);
    assert.equal(createCartLine(foreign, draft, "line"), null);
    assert.equal(cartLineIsCurrent(line, [foreign]), false);
  }
});
test("customer copy omits supplier search metadata and localizes the observed shirt text", () => {
  assert.equal(customerDescription("Motív psa. Kľúčové slová: labrador"), "Motív psa.");
  assert.match(
    customerDescription("The Gildan 5000 heavy cotton tee is a dependable classic"),
    /Unisex tričko/,
  );
  assert.equal(photoLabel(4), "4 fotky");
  assert.equal(photoLabel(5), "5 fotiek");
});
