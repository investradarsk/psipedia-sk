import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createDemoOrder,
  appendDemoOrder,
  updateDemoOrder,
  demoOrderGroups,
  MAX_DEMO_ORDERS,
} from "../lib/shop-private-orders.ts";
const line = {
  id: "a",
  productId: "shirt",
  title: "Tričko",
  supplier: "Printify",
  variantKey: "id:1",
  variant: "M",
  variants: [{ key: "id:1", label: "M" }],
  owner: "Test",
  dog: "Pes",
  cents: 2490,
  quantity: 2,
};
const mug = {
  ...line,
  id: "b",
  productId: "mug",
  supplier: "Printful",
  title: "Hrnček",
  cents: 1490,
  quantity: 1,
};
const input = {
  id: "DEMO-001",
  createdAt: "2026-12-23T12:00:00Z",
  lines: [line, mug],
  country: "SK",
  shippingName: "Kuriér",
  quote: {
    country: "SK",
    methodId: "courier",
    priceCents: 490,
    totalCents: 6960,
    freeShipping: false,
  },
};

test("snapshots exact prices, supplier IDs and personalization without contact or mutable cart references", () => {
  const order = createDemoOrder({
    ...input,
    email: "private@example.invalid",
    address: "private street",
  });
  assert.equal(order.subtotalCents, 6470);
  assert.equal(order.shippingCents, 490);
  assert.equal(order.totalCents, 6960);
  assert.equal(order.lines[0].variantKey, "id:1");
  assert.doesNotMatch(JSON.stringify(order), /private@example|private street|"variants"/);
  assert.notEqual(order.lines[0], line);
  assert.deepEqual(
    demoOrderGroups(order).map((group) => [group.supplier, group.quantity]),
    [
      ["Printify", 2],
      ["Printful", 1],
    ],
  );
});

test("unknown shipping is not zero; malformed totals or lines are rejected", () => {
  const order = createDemoOrder({ ...input, quote: null });
  assert.equal(order.shippingName, null);
  assert.equal(order.shippingCents, null);
  assert.equal(order.totalCents, null);
  assert.equal(createDemoOrder({ ...input, quote: { ...input.quote, totalCents: 123 } }), null);
  assert.equal(createDemoOrder({ ...input, quote: { ...input.quote, country: "CZ" } }), null);
  assert.equal(createDemoOrder({ ...input, lines: [line, line] }), null);
  assert.equal(createDemoOrder({ ...input, lines: [{ ...line, quantity: 0 }] }), null);
});

test("orders are limited and deduplicated; changes only modify the selected demo order", () => {
  const order = createDemoOrder(input);
  const added = appendDemoOrder([], order);
  assert.deepEqual(appendDemoOrder(added, order), added);
  const filled = Array.from({ length: MAX_DEMO_ORDERS }, (_, i) => ({ ...order, id: String(i) }));
  assert.equal(appendDemoOrder(filled, order).length, MAX_DEMO_ORDERS);
  const updated = updateDemoOrder(added, order.id, "artwork");
  assert.equal(updated[0].state, "artwork");
  assert.equal(added[0].state, "new");
  assert.deepEqual(updateDemoOrder(added, order.id, "paid"), added);
});

test("demo order board contains no persistence or supplier/payment calls", () => {
  const source = readFileSync("components/admin-shop-demo-orders.tsx", "utf8");
  assert.doesNotMatch(
    source,
    /\b(fetch|localStorage|sessionStorage|XMLHttpRequest)\b|stripe\.com|api\.printi(?:fy|ful)/i,
  );
  assert.match(source, /Obnovením zmiznú/);
  assert.match(source, /Dodávateľ: neodoslané/);
});
