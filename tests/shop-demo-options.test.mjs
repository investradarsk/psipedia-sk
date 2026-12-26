import { sharedShopProducts } from "../lib/shop-share-preview.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readPrintfulCatalogue } from "../lib/printful-catalog.ts";
import { buildSupplierShopPreview } from "../lib/shop-supplier-preview.ts";
import { customerOffer } from "../lib/shop-customer-offer.ts";
import { createCartLine, cartLineIsCurrent } from "../lib/shop-private-cart.ts";
import { createDemoOrder } from "../lib/shop-private-orders.ts";
import { applyShopTestMutation, emptyShopTestRecords } from "../lib/shop-private-test-records.ts";
import { sampleDelivery } from "../lib/shop-demo-options.ts";
import { quoteShipping } from "../lib/private-shop-shipping.ts";
function product(currency = "EUR") {
  return buildSupplierShopPreview({
    status: "connected",
    currency,
    products: [
      {
        id: "a".repeat(24),
        title: "Test",
        visible: false,
        blueprintId: 6,
        images: [],
        description: "Tričko",
        variants: [1900, 2400, 500, null].map((priceCents, i) => ({
          id: i + 1,
          title: "White / " + i,
          priceCents,
          costCents: 300,
          enabled: true,
          available: i !== 2,
        })),
      },
    ],
  })[0];
}
const draft = { variant: "2", dog: "Neo", owner: "", quantity: 2 };
test("Printify selects available EUR retail prices and blocks stale, unpriced or foreign lines", () => {
  const p = product();
  assert.equal(customerOffer(p).priceCents, 1900);
  const line = createCartLine(p, draft, randomUUID());
  assert.equal(line.cents, 2400);
  assert.ok(cartLineIsCurrent(line, [p]));
  p.variants[1].retailCents++;
  assert.ok(!cartLineIsCurrent(line, [p]));
  for (const variant of ["3", "4"])
    assert.equal(createCartLine(p, { ...draft, variant }, randomUUID()), null);
  assert.equal(createCartLine(product("USD"), draft, randomUUID()), null);
});
test("Printful sync variants retain active EUR retail price", async () => {
  const store = {
    id: 101,
    name: "Tričko",
    thumbnail_url:
      "https://files.cdn.printful.com/upload/product-templates/ab/abcdefabcdefabcdefabcdefabcdefab_t",
  };
  const pf = await readPrintfulCatalogue(
    { PRINTFUL_API_TOKEN: "test", PRINTFUL_STORE_ID: "42" },
    async (url) =>
      Response.json({
        code: 200,
        result: url.includes("product-templates")
          ? []
          : url.includes("products?")
            ? [store]
            : {
                sync_product: store,
                sync_variants: [
                  {
                    id: 21,
                    sync_product_id: 101,
                    synced: true,
                    name: "Shirt L",
                    size: "L",
                    currency: "EUR",
                    retail_price: "29.99",
                    availability_status: "active",
                  },
                ],
              },
        paging: { total: url.includes("product-templates") ? 0 : 1, offset: 0, limit: 50 },
      }),
  );
  const [p] = buildSupplierShopPreview({ status: "unconfigured" }, undefined, pf);
  assert.equal(p.priceCents, 2999);
  assert.equal(p.variants[0].available, true);
  assert.equal(p.variants[0].retailCents, 2999);
});
test("Demo delivery, payment, cancellation and photo privacy", () => {
  const line = createCartLine(
    { ...product(), photoPersonalization: true },
    draft,
    randomUUID(),
    "data:image/png;base64,private",
  );
  const quote = quoteShipping(sampleDelivery, "SK", "demo-courier-SK", 4800);
  assert.equal(quote.totalCents, 5190);
  assert.equal(quoteShipping(sampleDelivery, "CZ", "demo-courier-CZ", 7000).priceCents, 0);
  assert.equal(quoteShipping(sampleDelivery, "SK", "demo-courier-CZ", 4800), null);
  const order = createDemoOrder({
    id: "DEMO-" + randomUUID(),
    createdAt: new Date().toISOString(),
    lines: [line],
    country: "SK",
    shippingName: "Kuriér",
    quote,
  });
  assert.equal(order.totalCents, 5190);
  assert.doesNotMatch(JSON.stringify(order), /data:image/);
  const save = (payment) =>
    applyShopTestMutation(emptyShopTestRecords(), { type: "order", order: { ...order, payment } });
  assert.throws(() => save("invalid"));
  const saved = save("Karta");
  const [cancelled] = applyShopTestMutation(saved, {
    type: "status",
    state: "cancelled",
    id: order.id,
  }).orders;
  assert.equal(cancelled.payment, "Karta");
  assert.equal(cancelled.state, "cancelled");
});
test("Printful template keeps its identity and accepts only matched store catalog variants", () => {
  const template = {
    id: "42",
    externalId: "abc",
    title: "Hrnček",
    image: null,
    variants: [
      { id: "5", label: "M", available: null },
      { id: "6", label: "L", available: null },
    ],
  };
  const store = {
    ...template,
    id: "store:9:4",
    variants: [{ id: "6", catalogVariantId: "5", label: "M", available: true, retailCents: 1450 }],
  };
  const result = buildSupplierShopPreview({ status: "unconfigured" }, undefined, {
    templates: { status: "connected", products: [template] },
    store: { status: "connected", products: [store] },
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "42");
  assert.equal(result[0].priceCents, 1450);
  assert.equal(result[0].variants[0].retailCents, 1450);
  assert.equal(result[0].variants[1].retailCents, null);
});
test("Shared starting price only includes uniquely priced selectable options", () => {
  const p = product();
  p.variants[0].available = null;
  const [guest] = sharedShopProducts([p]);
  assert.equal(guest.priceCents, 2400);
  assert.deepEqual(guest.variantPrices, [2400, null]);
  p.variants.push({ ...p.variants[1], id: "77" });
  assert.equal(sharedShopProducts([p])[0].priceCents, null);
});

test("Psipedia EUR demo takes numeric Printify retail prices, never USD costs, without a rate", () => {
  const feed = {
    status: "connected",
    currency: "USD",
    products: [
      {
        id: "b".repeat(24),
        title: "Leonberger",
        images: [],
        variants: [2490, 2590, null].map((priceCents, i) => ({
          id: i + 1,
          title: "White / " + i,
          priceCents,
          costCents: 897,
          enabled: true,
          available: true,
        })),
      },
    ],
  };
  const before = structuredClone(feed);
  const [p] = buildSupplierShopPreview(feed, undefined, undefined, { euroDemo: true });
  assert.deepEqual(feed, before);
  assert.equal(p.priceCurrency, "EUR");
  assert.equal(customerOffer(p).priceCents, 2490);
  const [guest] = sharedShopProducts([p]);
  assert.deepEqual(guest.variantPrices, [2490, 2590, null]);
  assert.doesNotMatch(JSON.stringify(guest), /897|USD|costCents/);
  const line = createCartLine(p, draft, randomUUID());
  assert.equal(line.cents, 2590);
  assert.equal(createCartLine(p, { ...draft, variant: "3" }, randomUUID()), null);
  assert.equal(customerOffer(buildSupplierShopPreview(feed)[0]).priceCents, null);
  for (const currency of [null, "GBP", "CZK"])
    assert.equal(
      customerOffer(
        buildSupplierShopPreview({ ...feed, currency }, undefined, undefined, {
          euroDemo: true,
        })[0],
      ).priceCents,
      null,
    );
});
