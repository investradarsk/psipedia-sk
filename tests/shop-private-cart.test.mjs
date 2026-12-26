import assert from "node:assert/strict";
import test from "node:test";
import "./shop-demo-options.test.mjs";
import { readFileSync } from "node:fs";
import {
  createCartLine,
  editCartLine,
  cartDraft,
  cartCount,
  cartSubtotal,
  cartLineSubtotal,
  canReviewCart,
  cartCurrentProduct,
  cartLineIsCurrent,
  cartVariantsForProduct,
  SHOP_CART_MAX_QUANTITY,
  SHOP_CART_MAX_LINES,
} from "../lib/shop-private-cart.ts";

const p = {
  id: "p1",
  supplier: "Printify",
  title: "Test tričko",
  description: "",
  category: "Tričká",
  priceCents: 2490,
  image: null,
  live: true,
  variants: [
    { id: "1", label: "Čierna / M", available: true },
    { id: "2", label: "Biela / M", available: true },
    { id: "3", label: "Čierna / L", available: false },
    { label: "Piesková / S", available: null },
  ],
};
const d = { variant: "1", owner: " Martin ", dog: " Neo ", quantity: 2 };
const create = (draft = {}, product = p, id = "a") =>
  createCartLine(product, { ...d, ...draft }, id);

test("cart line respects exact supplier IDs and trims individual personalisation", () => {
  const line = create();
  assert.equal(line.productId, "p1");
  assert.equal(line.variantKey, "id:1");
  assert.equal(line.variant, "Čierna / M");
  assert.equal(line.owner, "Martin");
  assert.equal(line.dog, "Neo");
  assert.equal(line.quantity, 2);
  assert.equal(line.cents, 2490);
  assert.deepEqual(cartDraft(line), { variant: "id:1", owner: "Martin", dog: "Neo", quantity: 2 });
  assert.equal(create({ variant: "Čierna / M" }).variantKey, "id:1");
  assert.equal(create({ variant: "Piesková / S" }).variantKey, "label:Piesková / S");
});

test("rejects price-less or invalid quantities and unavailable/unrecognised variants", () => {
  for (const quantity of [0, -1, 1.5, NaN, Infinity, SHOP_CART_MAX_QUANTITY + 1, "2"])
    assert.equal(create({ quantity }), null);
  for (const variant of ["", "3", "id:3", "Čierna / L", "invalid"])
    assert.equal(create({ variant }), null);
  assert.equal(create({ dog: "     " }), null);
  assert.equal(create({ dog: "X".repeat(26) }), null);
  assert.equal(create({ owner: "X".repeat(26) }), null);
  assert.equal(create({}, { ...p, priceCents: null }), null);
  assert.equal(create({}, { ...p, priceCents: -1 }), null);
  assert.equal(create({}, { ...p, priceCents: 2490.01 }), null);
});

test("duplicate labels are not treated as an unambiguous supplier identity", () => {
  const ambiguous = {
    ...p,
    variants: [
      { id: "1", label: "M", available: true },
      { id: "2", label: "M", available: true },
    ],
  };
  assert.equal(create({ variant: "M" }, ambiguous), null);
  assert.equal(create({ variant: "2" }, ambiguous).variantKey, "id:2");
  assert.equal(cartVariantsForProduct(ambiguous).length, 2);
});

test("personalisation and quantity can be independently edited per line without changing the product price", () => {
  const first = create({}, p, "a");
  const second = create({ dog: "Darcy" }, p, "b");
  const updated = editCartLine(first, {
    variant: "id:2",
    owner: " Jana ",
    dog: " Nela ",
    quantity: 3,
  });
  assert.equal(updated.variant, "Biela / M");
  assert.equal(updated.dog, "Nela");
  assert.equal(updated.owner, "Jana");
  assert.equal(updated.cents, 2490);
  assert.equal(updated.quantity, 3);
  assert.equal(first.dog, "Neo");
  assert.equal(second.dog, "Darcy");
  assert.equal(editCartLine(first, { ...cartDraft(first), variant: "id:3" }), null);
});

test("three units have exact cents arithmetic, and removal leaves independent line intact", () => {
  const first = create({}, p, "a");
  const second = create({ dog: "Darcy", quantity: 1 }, p, "b");
  const lines = [first, second];
  assert.equal(cartCount(lines), 3);
  assert.equal(cartSubtotal(lines), 7470);
  assert.equal(cartLineSubtotal(second), 2490);
  const remaining = lines.filter((line) => line.id !== "a");
  assert.equal(cartSubtotal(remaining), 2490);
  assert.equal(cartCount(remaining), 1);
  assert.equal(canReviewCart([]), false);
  assert.equal(canReviewCart(lines), true);
  assert.equal(canReviewCart([{ ...second, quantity: 0 }]), false);
  assert.equal(canReviewCart([{ ...second, variantKey: "missing" }]), false);
  assert.equal(canReviewCart(Array(SHOP_CART_MAX_LINES + 1).fill(first)), false);
});

test("an Admin price or eligibility change cannot silently confirm a stale cart line", () => {
  const line = create();
  assert.equal(cartLineIsCurrent(line, [p]), true);
  assert.equal(cartLineIsCurrent(line, []), false);
  assert.equal(cartLineIsCurrent(line, [{ ...p, priceCents: 2590 }]), false);
  assert.equal(
    cartLineIsCurrent(line, [
      { ...p, variants: p.variants.map((v) => (v.id === "1" ? { ...v, available: false } : v)) },
    ]),
    false,
  );
  assert.equal(cartCurrentProduct(line, [{ ...p, supplier: "Printful" }]), undefined);
  const refreshed = createCartLine({ ...p, priceCents: 2590 }, cartDraft(line), line.id);
  assert.equal(refreshed.cents, 2590);
  assert.equal(cartLineIsCurrent(refreshed, [{ ...p, priceCents: 2590 }]), true);
});

test("the cart and checkout simulation have no navigation, supplier calls, orders or payment API", () => {
  const source = readFileSync("components/admin-shop-cart.tsx", "utf8");
  assert.ok(source.includes("DEMO · Neverejný obchod"));
  assert.ok(source.includes("Objednať · bez platby"));
  assert.ok(source.includes("Dopravu vypočítame podľa krajiny"));
  assert.ok(source.includes("cartLineIsCurrent"));
  assert.doesNotMatch(
    source,
    /\b(fetch|localStorage|sessionStorage|XMLHttpRequest)\b|stripe\.com|api\.printi(?:fy|ful)/i,
  );
});

test("photo-enabled products without a proof cannot enter checkout or retain stale eligibility", () => {
  const photoProduct = { ...p, photoPersonalization: true };
  assert.equal(create({}, photoProduct), null);
  assert.equal(cartLineIsCurrent(create(), [photoProduct]), false);
});
