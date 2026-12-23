import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDemoCustomer,
  demoCustomerOrders,
  demoCustomerCheckout,
  MAX_DEMO_CUSTOMERS,
} from "../lib/shop-private-customers.ts";
const input = { name: "Testovací zákazník", email: "TEST@example.invalid" };
test("only fictitious, unique demo identities can be registered", () => {
  const customer = createDemoCustomer([], input, "a");
  assert.equal(customer.email, "test@example.invalid");
  assert.equal(customer.addressCountry, null);
  assert.equal(createDemoCustomer([customer], input, "b"), null);
  assert.equal(createDemoCustomer([], { ...input, email: "someone@gmail.com" }, "b"), null);
  assert.equal(createDemoCustomer([], { ...input, password: "secret" }, "b"), null);
  assert.equal(createDemoCustomer([], input, ""), null);
  assert.equal(
    createDemoCustomer(
      Array.from({ length: MAX_DEMO_CUSTOMERS }, (_, i) => ({
        ...customer,
        id: String(i),
        email: i + "@example.invalid",
      })),
      input,
      "b",
    ),
    null,
  );
});
test("private preview order history uses exact synthetic identity, never guest or email matching", () => {
  const customer = createDemoCustomer([], input, "a");
  const orders = [
    { id: "one", customerId: "a" },
    { id: "two", customerId: "b" },
    { id: "guest", customerId: null },
  ];
  assert.deepEqual(
    demoCustomerOrders(orders, customer).map((o) => o.id),
    ["one"],
  );
  assert.deepEqual(demoCustomerOrders(orders, null), []);
  assert.deepEqual(demoCustomerOrders(orders, { ...customer, id: "c" }), []);
});
test("saved delivery is a synthetic preset, only when selected", () => {
  const customer = createDemoCustomer([], input, "a");
  assert.equal(demoCustomerCheckout(customer), null);
  const preset = demoCustomerCheckout({ ...customer, addressCountry: "CZ" });
  assert.equal(preset.contact.email, "test@example.invalid");
  assert.equal(preset.delivery.country, "CZ");
  assert.equal(preset.delivery.postalCode, "123 45");
  assert.deepEqual(preset.billing, preset.delivery);
  assert.notEqual(preset.billing, preset.delivery);
});
