import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  applyShopTestMutation,
  emptyShopTestRecords,
  parseShopTestRecords,
} from "../lib/shop-private-test-records.ts";
import {
  readShopTestRecords,
  saveShopTestRecords,
  testRecordsOwnerKey,
  TestRecordsConflict,
} from "../lib/shop-private-test-store.ts";
const customer = {
  id: "48c50fc7-a296-404c-894c-955b6d523a89",
  name: "Testovací zákazník",
  email: "test@example.invalid",
  addressCountry: null,
};
const order = {
  id: "DEMO-09c5fd21-cade-4561-a415-23b2dd6afbaf",
  createdAt: "2026-12-23T12:00:00.000Z",
  state: "new",
  customerId: customer.id,
  country: "SK",
  shippingName: "Test",
  shippingCents: 490,
  subtotalCents: 2490,
  totalCents: 2980,
  lines: [
    {
      id: "bff3a22c-2a4d-40c8-8350-25e590324aa8",
      productId: "shirt",
      supplier: "Printify",
      title: "Tričko",
      variant: "M",
      variantKey: "id:1",
      owner: "Test",
      dog: "Testovací pes",
      cents: 2490,
      quantity: 1,
    },
  ],
};
function sqliteD1(sqlite) {
  return {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      function bind(...args) {
        return {
          async first() {
            return stmt.get(...args) ?? null;
          },
          async run() {
            return { meta: { changes: Number(stmt.run(...args).changes) } };
          },
          bind,
        };
      }
      return bind();
    },
  };
}
test("private test workspace persists synthetic history, isolates admins, detects conflicts, clears", async () => {
  const sqlite = new DatabaseSync(":memory:");
  const db = sqliteD1(sqlite);
  try {
    const a = await testRecordsOwnerKey("Admin@Example.invalid"),
      b = await testRecordsOwnerKey("other@example.invalid");
    assert.equal(a, await testRecordsOwnerKey("admin@example.invalid"));
    assert.notEqual(a, b);
    await assert.rejects(readShopTestRecords(db, a)); // no lazy production DDL
    sqlite.exec(
      readFileSync(
        new URL("../drizzle/0195_private_shop_test_records.sql", import.meta.url),
        "utf8",
      ),
    );
    assert.deepEqual(await readShopTestRecords(db, a), emptyShopTestRecords());
    const first = applyShopTestMutation(emptyShopTestRecords(), { type: "customer", customer });
    await saveShopTestRecords(db, a, 0, first);
    const second = applyShopTestMutation(await readShopTestRecords(db, a), {
      type: "order",
      order,
    });
    await saveShopTestRecords(db, a, 1, second);
    assert.deepEqual(await readShopTestRecords(db, a), second);
    assert.deepEqual(await readShopTestRecords(db, b), emptyShopTestRecords());
    await assert.rejects(saveShopTestRecords(db, a, 1, second), TestRecordsConflict);
    const third = applyShopTestMutation(second, { type: "status", id: order.id, state: "ready" });
    await saveShopTestRecords(db, a, 2, third);
    assert.equal((await readShopTestRecords(db, a)).orders[0].state, "ready");
    assert.deepEqual(third.orders[0].lines, order.lines);
    const clear = applyShopTestMutation(third, { type: "clear" });
    await saveShopTestRecords(db, a, 3, clear);
    assert.deepEqual(await readShopTestRecords(db, a), { revision: 4, orders: [], customers: [] });
    assert.doesNotMatch(
      sqlite.prepare("SELECT payload_json FROM admin_shop_test_records").get().payload_json,
      /example.invalid/,
    );
  } finally {
    sqlite.close();
  }
});
test("reject personal checkout fields, non-synthetic accounts, wrong totals, dangling or duplicate IDs", () => {
  const initial = emptyShopTestRecords();
  assert.throws(() =>
    applyShopTestMutation(initial, {
      type: "customer",
      customer: { ...customer, email: "real@example.com" },
    }),
  );
  const first = applyShopTestMutation(initial, { type: "customer", customer });
  assert.throws(() => applyShopTestMutation(first, { type: "customer", customer }));
  assert.throws(() =>
    applyShopTestMutation(first, {
      type: "order",
      order: { ...order, contact: { email: "real@example.com" } },
    }),
  );
  assert.throws(() =>
    applyShopTestMutation(first, { type: "order", order: { ...order, totalCents: 1 } }),
  );
  assert.throws(() => applyShopTestMutation(initial, { type: "order", order }));
  assert.throws(() =>
    applyShopTestMutation(first, { type: "order", order: { ...order, state: "ready" } }),
  );
  const second = applyShopTestMutation(first, { type: "order", order });
  assert.throws(() => applyShopTestMutation(second, { type: "order", order }));
  assert.throws(() => parseShopTestRecords({ ...second, customers: [] }));
  assert.throws(() =>
    applyShopTestMutation(second, { type: "status", id: order.id, state: "paid" }),
  );
});

test("0195 has a pinned isolated owner-dispatched rollout, not generic backlog", async () => {
  const { createHash } = await import("node:crypto");
  const sql = readFileSync(
    new URL("../drizzle/0195_private_shop_test_records.sql", import.meta.url),
  );
  const script = readFileSync(
    new URL("../scripts/production-d1-shop-test-0195.mjs", import.meta.url),
    "utf8",
  );
  const workflow = readFileSync(
    new URL("../.github/workflows/production-d1-shop-test-0195.yml", import.meta.url),
    "utf8",
  );
  assert.ok(script.includes(createHash("sha256").update(sql).digest("hex")));
  assert.match(script, /GITHUB_EVENT_NAME\s*===\s*"workflow_dispatch"/);
  assert.match(script, /GITHUB_REF\s*===\s*"refs\/heads\/main"/);
  assert.match(script, /RECOVERY_BOOKMARK/);
  assert.match(script, /SCHEMA_MISMATCH/);
  assert.match(script, /POSTFLIGHT_SCHEMA_OR_LEDGER/);
  assert.match(script, /POSTFLIGHT_COUNTS/);
  assert.match(workflow, /concurrency:\s+group: production-d1-migration/);
  assert.match(workflow, /environment: production/);
  assert.doesNotMatch(script, /d1"\s*,\s*"migrations"\s*,\s*"apply/);
});

test("supplier parcels persist separately, enforce progression and prevent post-dispatch cancellation", async () => {
  const { demoOrderSummary } = await import("../lib/shop-private-orders.ts");
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(
      readFileSync(
        new URL("../drizzle/0195_private_shop_test_records.sql", import.meta.url),
        "utf8",
      ),
    );
    const db = sqliteD1(sqlite);
    const key = await testRecordsOwnerKey("test@example.invalid");
    let records = emptyShopTestRecords();
    const save = async (change) => {
      const next = applyShopTestMutation(records, change);
      await saveShopTestRecords(db, key, records.revision, next);
      records = await readShopTestRecords(db, key);
    };
    const mixed = {
      ...order,
      customerId: null,
      lines: [...order.lines, { ...order.lines[0], id: crypto.randomUUID(), supplier: "Printful" }],
      subtotalCents: 4980,
      totalCents: 5470,
    };
    const status = (state) => ({ type: "status", id: order.id, state });
    const shipment = (status, supplier = "Printify") => ({
      type: "shipment",
      id: order.id,
      supplier,
      status,
    });
    const reject = (change) => assert.throws(() => applyShopTestMutation(records, change));
    reject({
      type: "order",
      order: {
        ...mixed,
        dispatches: [{ supplier: "Printify", status: "delivered", at: order.createdAt }],
      },
    });
    await save({ type: "order", order: mixed });
    reject(shipment("sent_to_provider"));
    await save(status("artwork"));
    reject(status("new"));
    await save(status("ready"));
    reject(shipment("shipped"));
    await save(shipment("sent_to_provider"));
    reject(status("cancelled"));
    reject(shipment("sent_to_provider"));
    await save(shipment("in_production"));
    await save(shipment("problem"));
    reject(shipment("shipped"));
    await save(shipment("in_production"));
    await save(shipment("shipped"));
    await save(shipment("problem"));
    reject(shipment("in_production"));
    await save(shipment("shipped"));
    await save(shipment("delivered"));
    reject(shipment("problem"));
    assert.equal(demoOrderSummary(records.orders[0]), "Čiastočne doručená");
    for (const step of ["sent_to_provider", "in_production", "shipped", "delivered"])
      await save(shipment(step, "Printful"));
    assert.equal(demoOrderSummary(records.orders[0]), "Doručená (test)");
    assert.equal(records.orders[0].dispatches.length, 12);
    assert.equal(records.orders[0].totalCents, 5470);
  } finally {
    sqlite.close();
  }
});

test("cancelled tests cannot be reopened and absent suppliers cannot receive shipments", () => {
  const created = applyShopTestMutation(emptyShopTestRecords(), {
    type: "order",
    order: { ...order, customerId: null },
  });
  const status = (state) => ({ type: "status", id: order.id, state });
  const cancelled = applyShopTestMutation(created, status("cancelled"));
  for (const state of ["new", "artwork", "ready", "cancelled"])
    assert.throws(() => applyShopTestMutation(cancelled, status(state)));
  const ready = applyShopTestMutation(created, status("ready"));
  assert.throws(() =>
    applyShopTestMutation(ready, {
      type: "shipment",
      supplier: "Printful",
      id: order.id,
      status: "sent_to_provider",
    }),
  );
});
