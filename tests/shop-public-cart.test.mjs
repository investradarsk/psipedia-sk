import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addPublicCartItem,
  changePublicCartVariant,
  movePublicCartItemToSaved,
  parseStoredPublicCart,
  publicCartItemKey,
  publicCartTotals,
  reconcilePublicCart,
  removePublicCartItem,
  restoreRemovedPublicCartItem,
  restoreSavedPublicCartItem,
  setPublicCartQuantity,
} from "../lib/shop-public-cart.ts";

const product = {
  slug: `printify-${"a".repeat(24)}`,
  title: "Tričko",
  category: "Oblečenie",
  description: "Popis",
  priceCents: 2490,
  image: "https://images.printify.com/mockup/x/1.jpg",
  gallery: ["https://images.printify.com/mockup/x/1.jpg"],
  variants: ["M", "L"],
};

test("adding merges same variant and personalization, caps quantity", () => {
  let items = addPublicCartItem([], product, { variant: "M", quantity: 2 });
  items = addPublicCartItem(items, product, { variant: "M", quantity: 200 });
  items = addPublicCartItem(items, product, { variant: "M", personalization: " Rex " });
  items = addPublicCartItem(items, product, { variant: "XL" });
  assert.equal(items.length, 2);
  assert.equal(items[0].quantity, 99);
  assert.equal(items[1].personalization, "Rex");
  assert.deepEqual(publicCartTotals(items), {
    count: 100,
    subtotalCents: 2490 * 100,
  });
});

test("quantity zero removes, variant change merges collisions", () => {
  let items = addPublicCartItem([], product, { variant: "M" });
  items = addPublicCartItem(items, product, { variant: "L", quantity: 3 });
  const keyM = publicCartItemKey(items[0]);
  items = changePublicCartVariant(items, keyM, "L", product);
  assert.equal(items.length, 1);
  assert.equal(items[0].quantity, 4);
  items = setPublicCartQuantity(items, publicCartItemKey(items[0]), 0);
  assert.equal(items.length, 0);
  items = addPublicCartItem([], product, { variant: "M" });
  assert.equal(removePublicCartItem(items, publicCartItemKey(items[0])).length, 0);
});

test("stored cart parsing drops malformed entries", () => {
  assert.deepEqual(parseStoredPublicCart(null), []);
  assert.deepEqual(parseStoredPublicCart("not json"), []);
  const items = parseStoredPublicCart(
    JSON.stringify([
      {
        slug: product.slug,
        title: "Tričko",
        image: product.image,
        priceCents: 2490,
        variant: "M",
        quantity: 2,
        personalization: "",
      },
      { slug: "evil-1", title: "X", priceCents: -5, variant: "M", quantity: 1 },
      "junk",
    ]),
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].quantity, 2);
});

test("reconcile drops unavailable items and refreshes price", () => {
  const items = addPublicCartItem([], product, { variant: "M" });
  const repriced = { ...product, priceCents: 1990, title: "Tričko nové" };
  const next = reconcilePublicCart(items, [repriced]);
  assert.equal(next[0].priceCents, 1990);
  assert.equal(next[0].title, "Tričko nové");
  assert.equal(reconcilePublicCart(items, [{ ...product, variants: ["L"] }]).length, 0);
  assert.equal(reconcilePublicCart(items, []).length, 0);
});

test("cart route stays behind the public shop gate without checkout", () => {
  const page = readFileSync(new URL("../app/obchod/kosik/page.tsx", import.meta.url), "utf8");
  assert.match(page, /readPublicShopCatalog/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /index: false/);
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(component, /fetch\(|stripe/i);
});

test("save for later keeps variant, personalization and quantity out of totals", () => {
  let items = addPublicCartItem([], product, { variant: "L", quantity: 2, personalization: "Rex" });
  items = addPublicCartItem(items, product, { variant: "M" });
  const key = publicCartItemKey(items[0]);
  const moved = movePublicCartItemToSaved(items, [], key);
  assert.equal(moved.moved, true);
  assert.equal(moved.items.length, 1);
  assert.deepEqual(publicCartTotals(moved.items), { count: 1, subtotalCents: 2490 });
  assert.equal(moved.saved[0].variant, "L");
  assert.equal(moved.saved[0].personalization, "Rex");
  assert.equal(moved.saved[0].quantity, 2);
  const back = restoreSavedPublicCartItem(moved.items, moved.saved, key);
  assert.equal(back.moved, true);
  assert.equal(back.saved.length, 0);
  assert.equal(back.items.length, 2);
});

test("save for later merges duplicates and caps quantity at 99", () => {
  const items = addPublicCartItem([], product, { variant: "M", quantity: 60 });
  const saved = addPublicCartItem([], product, { variant: "M", quantity: 60 });
  const result = movePublicCartItemToSaved(items, saved, publicCartItemKey(items[0]));
  assert.equal(result.moved, true);
  assert.equal(result.saved.length, 1);
  assert.equal(result.saved[0].quantity, 99);
  assert.equal(result.items.length, 0);
});

test("save for later never loses an item when the destination is full", () => {
  const full = Array.from({ length: 50 }, (_, index) => ({
    slug: product.slug,
    title: "Tričko",
    image: product.image,
    priceCents: 2490,
    variant: `V${index}`,
    quantity: 1,
    personalization: "",
  }));
  const items = addPublicCartItem([], product, { variant: "M" });
  const blocked = movePublicCartItemToSaved(items, full, publicCartItemKey(items[0]));
  assert.equal(blocked.moved, false);
  assert.equal(blocked.items.length, 1);
  assert.equal(blocked.saved.length, 50);
  const blockedBack = restoreSavedPublicCartItem(full, items, publicCartItemKey(items[0]));
  assert.equal(blockedBack.moved, false);
  assert.equal(blockedBack.saved.length, 1);
  assert.equal(movePublicCartItemToSaved(items, [], "missing").moved, false);
});

test("saved list parses and reconciles like the cart, UI stays browser-only", () => {
  const saved = parseStoredPublicCart(
    JSON.stringify([
      {
        slug: product.slug,
        title: "Tričko",
        image: product.image,
        priceCents: 2490,
        variant: "L",
        quantity: 3,
        personalization: "Rex",
      },
      { slug: "evil-1", title: "X", priceCents: -5, variant: "M", quantity: 1 },
    ]),
  );
  assert.equal(saved.length, 1);
  assert.equal(reconcilePublicCart(saved, [{ ...product, priceCents: 1990 }])[0].priceCents, 1990);
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /psipedia-public-cart-saved-v1/);
  assert.match(component, /Uložiť na neskôr/);
  assert.match(component, /Vrátiť do košíka/);
  assert.doesNotMatch(component, /fetch\(|stripe/i);
});

test("stored cart drops non-web image URLs and bidi controls", () => {
  const base = {
    slug: product.slug,
    title: "Tričko",
    variant: "M",
    quantity: 1,
    priceCents: 2490,
    personalization: "Re\u202ex",
  };
  for (const image of ["javascript:alert(1)", "data:image/svg+xml,x", "//evil.example/x.jpg"]) {
    const [item] = parseStoredPublicCart(JSON.stringify([{ ...base, image }]));
    assert.equal(item.image, "");
    assert.equal(item.personalization, "Rex");
  }
  const [ok] = parseStoredPublicCart(JSON.stringify([{ ...base, image: product.image }]));
  assert.equal(ok.image, product.image);
  const [relative] = parseStoredPublicCart(JSON.stringify([{ ...base, image: "/x.jpg" }]));
  assert.equal(relative.image, "/x.jpg");
});

test("add-to-cart notice clears when the selection changes", () => {
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  // Each selection change must drop a stale "Pridané" status so it never
  // claims a not-yet-added variant/quantity/name is already in the cart.
  assert.match(component, /const clearAdded = \(\) => setAdded\(""\)/);
  assert.match(component, /setVariant\(event\.target\.value\); clearAdded\(\)/);
  assert.match(component, /setQuantity\(next\); clearAdded\(\)/);
  assert.match(component, /setPersonalization\(event\.target\.value\); clearAdded\(\)/);
});

test("undoing a removal restores position, merges re-added items, refuses a full list", () => {
  const a = {
    slug: product.slug,
    title: "A",
    image: product.image,
    priceCents: 100,
    variant: "M",
    quantity: 1,
    personalization: "Rex",
  };
  const b = { ...a, title: "B", variant: "L", personalization: "" };
  const removed = removePublicCartItem([a, b], publicCartItemKey(a));
  const back = restoreRemovedPublicCartItem(removed, a, 0);
  assert.equal(back.restored, true);
  assert.deepEqual(back.items.map((item) => item.title), ["A", "B"]);
  assert.equal(back.items[0].personalization, "Rex");
  // Re-added meanwhile: quantity merges (capped), no duplicate row.
  const merged = restoreRemovedPublicCartItem([{ ...a, quantity: 98 }], { ...a, quantity: 5 }, 0);
  assert.equal(merged.items.length, 1);
  assert.equal(merged.items[0].quantity, 99);
  // Out-of-range index clamps to the end.
  assert.equal(restoreRemovedPublicCartItem([b], a, 99).items[1].title, "A");
  // A full list without the item refuses instead of dropping another item.
  const full = Array.from({ length: 50 }, (_, i) => ({ ...b, personalization: `p${i}` }));
  const refused = restoreRemovedPublicCartItem(full, a, 0);
  assert.equal(refused.restored, false);
  assert.equal(refused.items.length, 50);
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /Vrátiť späť/);
  assert.match(component, /restoreRemovedPublicCartItem/);
});

test("Enter in the add-to-cart fields submits the same add as the button", () => {
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  // The purchase box is a real form (no action, submit prevented) so Enter
  // in quantity/personalization adds to the browser-only cart instead of
  // doing nothing; the button is its submit button.
  assert.match(component, /<form\s+className=\{styles\.addBox\}/);
  assert.match(component, /event\.preventDefault\(\);\s+if \(variant\) add\(\);/);
  assert.match(component, /<button type="submit" disabled=\{!variant\}>/);
  assert.doesNotMatch(component, /<form[^>]*\saction=/);
});

test("Enter in the cart quantity field finishes editing instead of doing nothing", () => {
  const component = readFileSync(
    new URL("../components/public-shop-cart.tsx", import.meta.url),
    "utf8",
  );
  // Cart quantity commits while typing; Enter (the mobile "done" key) blurs
  // the field, which reverts an empty/invalid draft and closes the keyboard.
  assert.match(component, /confirmOnEnter = false/);
  assert.match(component, /if \(confirmOnEnter && event\.key === "Enter"\)/);
  assert.match(component, /event\.currentTarget\.blur\(\)/);
  // Only the cart view opts in; the add-to-cart form keeps Enter = add.
  assert.equal(component.match(/confirmOnEnter\n/g)?.length, 1);
});
