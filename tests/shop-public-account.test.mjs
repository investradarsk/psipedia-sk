import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  emptyPublicAddressDraft,
  favoritePublicProducts,
  parseStoredPublicAddressDraft,
  parseStoredPublicFavorites,
  prunePublicFavorites,
  publicAccountNotice,
  publicAccountSections,
  restoreRemovedPublicFavorite,
  togglePublicFavorite,
  validatePublicAddressDraft,
} from "../lib/shop-public-account.ts";

const product = (slug, title) => ({
  slug,
  title,
  category: "Oblečenie",
  description: "",
  priceCents: 2490,
  image: "https://images.printify.com/mockup/x/1.jpg",
  gallery: ["https://images.printify.com/mockup/x/1.jpg"],
  variants: ["M"],
});

test("favorites toggle on and off, ignore blank slugs", () => {
  let favorites = togglePublicFavorite([], "printify-a");
  favorites = togglePublicFavorite(favorites, "printful-1");
  assert.deepEqual(favorites, ["printify-a", "printful-1"]);
  favorites = togglePublicFavorite(favorites, "printify-a");
  assert.deepEqual(favorites, ["printful-1"]);
  assert.deepEqual(togglePublicFavorite(favorites, "  "), ["printful-1"]);
});

test("a removed favorite can be restored at its original position", () => {
  assert.deepEqual(restoreRemovedPublicFavorite(["a", "c"], "b", 1), ["a", "b", "c"]);
  assert.deepEqual(restoreRemovedPublicFavorite(["b", "c"], "a", 0), ["a", "b", "c"]);
  // Index clamps to the list bounds; a non-finite index appends.
  assert.deepEqual(restoreRemovedPublicFavorite(["a"], "b", 99), ["a", "b"]);
  assert.deepEqual(restoreRemovedPublicFavorite(["a"], "b", -3), ["b", "a"]);
  assert.deepEqual(restoreRemovedPublicFavorite(["a"], "b", Number.NaN), ["a", "b"]);
  // Already back (e.g. re-added by the catalogue heart) or blank: no duplicate.
  assert.deepEqual(restoreRemovedPublicFavorite(["a", "b"], "b", 0), ["a", "b"]);
  assert.deepEqual(restoreRemovedPublicFavorite(["a"], "  ", 0), ["a"]);
  const account = readFileSync(
    new URL("../components/public-shop-account.tsx", import.meta.url),
    "utf8",
  );
  assert.match(account, /restoreRemovedPublicFavorite/);
  assert.match(account, /Vrátiť späť/);
  assert.match(account, /je späť v obľúbených/);
});

test("stored favorites parse defensively and deduplicate", () => {
  assert.deepEqual(parseStoredPublicFavorites(null), []);
  assert.deepEqual(parseStoredPublicFavorites("not json"), []);
  assert.deepEqual(parseStoredPublicFavorites('{"a":1}'), []);
  assert.deepEqual(parseStoredPublicFavorites('["a", "a", 3, "", "b"]'), ["a", "b"]);
});

test("favorite products render from current catalogue, stale slugs drop", () => {
  const products = [product("printify-a", "Tričko"), product("printful-1", "Hrnček")];
  assert.deepEqual(
    favoritePublicProducts(["printful-1", "gone", "printify-a"], products).map(
      (item) => item.title,
    ),
    ["Hrnček", "Tričko"],
  );
});

test("pruning favorites drops stale slugs and keeps order", () => {
  const products = [product("printify-a", "Tričko"), product("printful-1", "Hrnček")];
  assert.deepEqual(prunePublicFavorites(["printful-1", "gone", "printify-a"], products), [
    "printful-1",
    "printify-a",
  ]);
  assert.deepEqual(prunePublicFavorites([], products), []);
  assert.deepEqual(prunePublicFavorites(["printify-a", "printify-a"], products), ["printify-a"]);
});

test("favorites link points at the account favorites section with a count", () => {
  const component = readFileSync(
    new URL("../components/public-shop-favorites.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /PublicFavoritesLink/);
  assert.match(component, /\/obchod\/konto#konto-oblubene/);
  const account = readFileSync(
    new URL("../components/public-shop-account.tsx", import.meta.url),
    "utf8",
  );
  assert.match(account, /prunePublicFavorites/);
});

test("address draft validation accepts SK/CZ and flags bad fields", () => {
  assert.deepEqual(
    validatePublicAddressDraft({
      name: "Ján Novák",
      street: "Hlavná 1",
      city: "Nitra",
      postalCode: "949 01",
      country: "SK",
    }),
    {},
  );
  const errors = validatePublicAddressDraft({ ...emptyPublicAddressDraft });
  assert.deepEqual(Object.keys(errors).sort(), ["city", "name", "postalCode", "street"]);
  assert.equal(
    validatePublicAddressDraft({
      name: "Ján Novák",
      street: "Hlavná 1",
      city: "Praha",
      postalCode: "11000",
      country: "CZ",
    }).postalCode,
    undefined,
  );
});

test("stored address draft parses defensively", () => {
  assert.deepEqual(parseStoredPublicAddressDraft(null), emptyPublicAddressDraft);
  assert.deepEqual(parseStoredPublicAddressDraft("[]"), emptyPublicAddressDraft);
  assert.deepEqual(parseStoredPublicAddressDraft('{"name":"Ján","country":"DE","city":3}'), {
    ...emptyPublicAddressDraft,
    name: "Ján",
  });
});

test("account page is gated, noindex and clearly not active", () => {
  const page = readFileSync(new URL("../app/obchod/konto/page.tsx", import.meta.url), "utf8");
  assert.match(page, /readPublicShopCatalog/);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /index: false/);
  assert.match(publicAccountNotice, /nie je aktívne/);
  assert.match(publicAccountNotice, /neodosiela/);
  assert.deepEqual(
    publicAccountSections.map((section) => section.id),
    ["prihlasenie", "objednavky", "oblubene", "adresy"],
  );
  const component = readFileSync(
    new URL("../components/public-shop-account.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(component, /fetch\(/);
  assert.match(component, /Zatiaľ tu nie sú žiadne objednávky/);
});

test("a deleted address draft can be restored, typing supersedes the undo", () => {
  const component = readFileSync(
    new URL("../components/public-shop-account.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /deletedAddress/);
  assert.match(component, /Vrátiť návrh späť/);
  assert.match(component, /restoreDeletedAddress/);
  // The deleted draft is kept only in memory; storage is written again
  // solely by the explicit restore (or a fresh save), and editing a
  // field drops the undo offer.
  assert.match(component, /setDeletedAddress\(hadContent \? \{ \.\.\.address \} : null\)/);
  assert.match(component, /setDeletedAddress\(null\)/);
});

test("editing login or registration clears the stale not-active notice", () => {
  const component = readFileSync(
    new URL("../components/public-shop-account.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /clearStaleAccountNotice = \(\) => setNotice\(null\)/);
  const forms = component.match(/onSubmit=\{showNotActive\} onChange=\{clearStaleAccountNotice\}/g);
  assert.equal(forms?.length, 2);
});
