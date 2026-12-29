import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SAMPLE_DUPLICATE_EVENT,
  SAMPLE_ORDER_LIFECYCLE,
  applyOrderTransition,
  applyPaymentTransition,
  applyProviderEvent,
  canTransitionFulfillment,
  canTransitionOrder,
  canTransitionPayment,
} from "../lib/shop-order-lifecycle.ts";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

function lifecycle(overrides = {}) {
  return {
    orderId: "UKAZKA-1",
    payment: "paid",
    order: "placed",
    shipments: [
      { id: "Z-PRINTIFY", provider: "printify", status: "not_sent" },
      { id: "Z-PRINTFUL", provider: "printful", status: "not_sent" },
    ],
    processedEventKeys: [],
    ...overrides,
  };
}

function event(overrides = {}) {
  return {
    provider: "printify",
    providerEventId: "EV-1",
    orderId: "UKAZKA-1",
    shipmentId: "Z-PRINTIFY",
    type: "sent_to_provider",
    ...overrides,
  };
}

test("payment, order and fulfillment transitions cannot skip or go backwards", () => {
  assert.equal(canTransitionPayment("unpaid", "paid"), true);
  assert.equal(canTransitionPayment("unpaid", "refunded"), false);
  assert.equal(canTransitionPayment("paid", "unpaid"), false);
  assert.equal(canTransitionOrder("draft", "placed"), true);
  assert.equal(canTransitionOrder("draft", "completed"), false);
  assert.equal(canTransitionOrder("completed", "cancelled"), false);
  assert.equal(canTransitionFulfillment("not_sent", "shipped"), false);
  assert.equal(canTransitionFulfillment("sent_to_provider", "shipped"), false);
  assert.equal(canTransitionFulfillment("in_production", "delivered"), false);
  assert.equal(canTransitionFulfillment("shipped", "in_production"), false);
  assert.equal(canTransitionFulfillment("in_production", "shipped"), true);
  assert.equal(canTransitionFulfillment("shipped", "delivered"), true);
  assert.equal(canTransitionFulfillment("delivered", "problem"), false);
});

test("refund is only possible after payment and placing needs payment", () => {
  const unpaid = lifecycle({ payment: "unpaid", order: "draft" });
  assert.equal(applyPaymentTransition(unpaid, "refunded").result, "rejected");
  assert.equal(applyOrderTransition(unpaid, "placed").result, "rejected");
  const paid = applyPaymentTransition(unpaid, "paid");
  assert.equal(paid.result, "applied");
  assert.equal(applyOrderTransition(paid.lifecycle, "placed").result, "applied");
  assert.equal(applyPaymentTransition(paid.lifecycle, "refunded").result, "applied");
  const failed = applyPaymentTransition(unpaid, "failed");
  assert.equal(failed.result, "applied");
  assert.equal(applyPaymentTransition(failed.lifecycle, "unpaid").result, "applied");
});

test("cancellation is only possible before production starts", () => {
  assert.equal(applyOrderTransition(lifecycle(), "cancelled").result, "applied");
  const sent = lifecycle({
    shipments: [{ id: "Z-PRINTIFY", provider: "printify", status: "sent_to_provider" }],
  });
  assert.equal(applyOrderTransition(sent, "cancelled").result, "applied");
  for (const status of ["in_production", "shipped", "delivered", "problem"]) {
    const started = lifecycle({
      shipments: [{ id: "Z-PRINTIFY", provider: "printify", status }],
    });
    const result = applyOrderTransition(started, "cancelled");
    assert.equal(result.result, "rejected", status);
    assert.equal(result.lifecycle.order, "placed");
  }
});

test("completion needs every shipment delivered", () => {
  const partial = lifecycle({
    shipments: [
      { id: "Z-PRINTIFY", provider: "printify", status: "delivered" },
      { id: "Z-PRINTFUL", provider: "printful", status: "shipped" },
    ],
  });
  assert.equal(applyOrderTransition(partial, "completed").result, "rejected");
  const done = lifecycle({
    shipments: [
      { id: "Z-PRINTIFY", provider: "printify", status: "delivered" },
      { id: "Z-PRINTFUL", provider: "printful", status: "delivered" },
    ],
  });
  assert.equal(applyOrderTransition(done, "completed").result, "applied");
});

test("provider events advance only their own shipment", () => {
  const sent = applyProviderEvent(lifecycle(), event());
  assert.equal(sent.result, "applied");
  assert.equal(sent.lifecycle.shipments[0].status, "sent_to_provider");
  assert.equal(sent.lifecycle.shipments[1].status, "not_sent");
  assert.deepEqual(sent.lifecycle.processedEventKeys, ["printify:EV-1"]);
});

test("processing the same provider event twice is a no-op duplicate", () => {
  const first = applyProviderEvent(lifecycle(), event());
  assert.equal(first.result, "applied");
  const second = applyProviderEvent(first.lifecycle, event());
  assert.equal(second.result, "duplicate");
  assert.equal(second.lifecycle, first.lifecycle);
  assert.equal(second.lifecycle.shipments[0].status, "sent_to_provider");
});

test("events for another order, shipment or provider are rejected", () => {
  const base = lifecycle();
  for (const foreign of [
    event({ orderId: "INA-OBJEDNAVKA" }),
    event({ shipmentId: "NEZNAME" }),
    event({ provider: "printful" }),
  ]) {
    const result = applyProviderEvent(base, foreign);
    assert.equal(result.result, "rejected");
    assert.equal(result.lifecycle, base);
  }
});

test("out-of-order events are rejected, not marked processed, and can retry", () => {
  const base = lifecycle();
  const shippedEarly = applyProviderEvent(
    base,
    event({ providerEventId: "EV-ODOSLANE", type: "shipped" }),
  );
  assert.equal(shippedEarly.result, "rejected");
  assert.deepEqual(shippedEarly.lifecycle.processedEventKeys, []);
  let current = applyProviderEvent(base, event()).lifecycle;
  current = applyProviderEvent(
    current,
    event({ providerEventId: "EV-2", type: "in_production" }),
  ).lifecycle;
  const backwards = applyProviderEvent(
    current,
    event({ providerEventId: "EV-3", type: "sent_to_provider" }),
  );
  assert.equal(backwards.result, "rejected");
  assert.equal(backwards.lifecycle.shipments[0].status, "in_production");
  const retried = applyProviderEvent(
    current,
    event({ providerEventId: "EV-ODOSLANE", type: "shipped" }),
  );
  assert.equal(retried.result, "applied");
  assert.equal(retried.lifecycle.shipments[0].status, "shipped");
});

test("provider events are rejected for draft and cancelled orders", () => {
  for (const order of ["draft", "cancelled", "completed"]) {
    assert.equal(applyProviderEvent(lifecycle({ order }), event()).result, "rejected", order);
  }
});

test("sample order shows two providers and its duplicate event changes nothing", () => {
  assert.match(SAMPLE_ORDER_LIFECYCLE.orderId, /^UKAZKA/);
  assert.deepEqual(
    SAMPLE_ORDER_LIFECYCLE.shipments.map((shipment) => shipment.provider),
    ["printify", "printful"],
  );
  const duplicate = applyProviderEvent(SAMPLE_ORDER_LIFECYCLE, SAMPLE_DUPLICATE_EVENT);
  assert.equal(duplicate.result, "duplicate");
  assert.equal(duplicate.lifecycle, SAMPLE_ORDER_LIFECYCLE);
});

test("admin panel is a labelled draft with no sending or storage", () => {
  const panel = read("components/admin-shop-order-lifecycle.tsx");
  assert.match(panel, /Životný cyklus objednávky \(návrh\)/);
  assert.match(panel, /nič sa neodosiela/);
  assert.match(panel, /duplicitná udalosť/);
  assert.match(panel, /oddelené stavy/);
  assert.doesNotMatch(panel, /fetch\(|method:\s*"POST"|localStorage/);
  const navigation = read("lib/shop-admin-navigation.ts");
  assert.match(navigation, /id: "eshop-zivotny-cyklus"/);
  const page = read("app/admin/eshop/eshop-client.tsx");
  assert.match(page, /id="eshop-zivotny-cyklus"/);
  assert.match(page, /<AdminShopOrderLifecycle \/>/);
  const css = read("components/admin-shop-order-lifecycle.module.css");
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /Psipedia Newsreader/);
});
