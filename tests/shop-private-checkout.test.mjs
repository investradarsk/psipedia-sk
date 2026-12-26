import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  checkoutSchema,
  checkoutFormValues,
  exampleCheckoutValues,
  checkoutCountryLabel,
} from "../lib/shop-private-checkout.ts";

const valid = (extra = {}) => ({ ...exampleCheckoutValues(), demoAcknowledged: true, ...extra });
const parse = (extra = {}) => checkoutSchema.safeParse(valid(extra));

test("blank data fail with field-specific notices; demo acknowledgement is mandatory", () => {
  const result = checkoutSchema.safeParse(checkoutFormValues());
  assert.equal(result.success, false);
  const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
  for (const field of [
    "contactName",
    "email",
    "phone",
    "street",
    "city",
    "postalCode",
    "demoAcknowledged",
  ])
    assert.ok(fields.has(field), field);
  assert.equal(checkoutSchema.safeParse(exampleCheckoutValues()).success, false);
});

test("valid guest checkout trims input, formats postcodes and copies default billing address", () => {
  const result = parse({
    contactName: "  Testovací Zákazník  ",
    street: "  Ukážková ulica 1 ",
    postalCode: "12345",
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.data.contact, {
    name: "Testovací Zákazník",
    email: "objednavka@example.invalid",
    phone: "+421 000 000 000",
  });
  assert.equal(result.data.delivery.street, "Ukážková ulica 1");
  assert.equal(result.data.delivery.postalCode, "123 45");
  assert.deepEqual(result.data.billing, result.data.delivery);
  assert.equal(result.data.separateBilling, false);
  assert.equal(Object.hasOwn(result.data, "demoAcknowledged"), false);
});

test("separate billing requires a complete address and preserves a distinct country", () => {
  const invalid = parse({ separateBilling: true });
  assert.equal(invalid.success, false);
  const fields = new Set(invalid.error.issues.map((issue) => issue.path[0]));
  for (const field of ["billingName", "billingStreet", "billingCity", "billingPostalCode"])
    assert.ok(fields.has(field), field);
  const result = parse({
    separateBilling: true,
    billingName: "Fakturačná Ukážka",
    billingStreet: "Testovacia 2",
    billingCity: "Ukážka",
    billingPostalCode: "54321",
    billingCountry: "CZ",
  });
  assert.equal(result.success, true);
  assert.equal(result.data.billing.name, "Fakturačná Ukážka");
  assert.equal(result.data.billing.country, "CZ");
  assert.equal(result.data.billing.postalCode, "543 21");
  assert.equal(result.data.delivery.country, "SK");
  assert.equal(checkoutCountryLabel(result.data.billing.country), "Česko");
});

test("bad formats, out of scope country, oversized fields and unknown fields cannot proceed", () => {
  for (const invalid of [
    { email: "not-an-email" },
    { phone: "abc123456789" },
    { phone: "1" },
    { phone: "+1234567890123456" },
    { postalCode: "12 345 6" },
    { country: "US" },
    { street: "x".repeat(121) },
    { city: "x".repeat(81) },
    { separateBilling: true, billingCountry: "US" },
    { cardNumber: "4111111111111111" },
  ])
    assert.equal(parse(invalid).success, false, JSON.stringify(invalid));
});

test("returning to edit repopulates validated data but resets demo acknowledgement; hidden billing is discarded", () => {
  const result = parse({
    billingName: "Should not appear",
    billingStreet: "Discard this",
    billingPostalCode: "not a postcode",
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.data.billing, result.data.delivery);
  const restored = checkoutFormValues(result.data);
  assert.equal(restored.contactName, result.data.contact.name);
  assert.equal(restored.billingName, "");
  assert.equal(restored.billingStreet, "");
  assert.equal(restored.demoAcknowledged, false);
});

test("private guest checkout uses RHF and Zod without network, browser storage, or a native form submission", () => {
  const form = readFileSync("components/admin-shop-checkout-form.tsx", "utf8");
  const cart = readFileSync("components/admin-shop-cart.tsx", "utf8");
  assert.match(form, /from "react-hook-form"/);
  assert.match(form, /checkoutSchema\.safeParse/);
  assert.match(form, /Použite iba fiktívne údaje/);
  assert.match(cart, /setCheckoutDetails\(null\)/);
  assert.doesNotMatch(
    form,
    /<form\b|\b(fetch|localStorage|sessionStorage|XMLHttpRequest)\b|stripe\.com|api\.printi(?:fy|ful)/i,
  );
});
