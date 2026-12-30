import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PUBLIC_RECENTLY_VIEWED_LIMIT,
  parseStoredPublicRecentlyViewed,
  recentlyViewedPublicProducts,
  recordPublicRecentlyViewed,
  restoreClearedPublicRecentlyViewed,
} from "../lib/shop-public-recently-viewed.ts";

const product = (slug, title) => ({
  slug,
  title,
  category: "Oblečenie",
  description: "",
  priceCents: 2490,
  image: "",
  gallery: [],
  variants: ["M"],
});

test("recently viewed keeps newest first, deduplicates and caps", () => {
  let viewed = recordPublicRecentlyViewed([], "a");
  viewed = recordPublicRecentlyViewed(viewed, "b");
  viewed = recordPublicRecentlyViewed(viewed, "a");
  assert.deepEqual(viewed, ["a", "b"]);
  assert.deepEqual(recordPublicRecentlyViewed(viewed, "  "), ["a", "b"]);
  const many = Array.from({ length: 20 }, (_, i) => `p${i}`).reduce(
    (acc, slug) => recordPublicRecentlyViewed(acc, slug),
    [],
  );
  assert.equal(many.length, PUBLIC_RECENTLY_VIEWED_LIMIT);
  assert.equal(many[0], "p19");
});

test("stored recently viewed parses defensively", () => {
  assert.deepEqual(parseStoredPublicRecentlyViewed(null), []);
  assert.deepEqual(parseStoredPublicRecentlyViewed("nope"), []);
  assert.deepEqual(parseStoredPublicRecentlyViewed('["a","a",3,"","b"]'), ["a", "b"]);
});

test("strip renders from current catalogue, stale and current drop out", () => {
  const products = [product("a", "Tričko"), product("b", "Hrnček")];
  assert.deepEqual(
    recentlyViewedPublicProducts(["b", "gone", "a"], products).map((item) => item.title),
    ["Hrnček", "Tričko"],
  );
  assert.deepEqual(
    recentlyViewedPublicProducts(["b", "a"], products, "b").map((item) => item.title),
    ["Tričko"],
  );
});

test("recently viewed stays in the browser behind the gate", () => {
  const component = readFileSync("components/public-shop-recently-viewed.tsx", "utf8");
  assert.match(component, /localStorage/);
  assert.match(component, /Nedávno ste si pozreli/);
  assert.match(component, /Vymazať históriu/);
  assert.doesNotMatch(component, /fetch\(|sendBeacon|XMLHttpRequest/);
  const catalog = readFileSync("app/obchod/page.tsx", "utf8");
  const detail = readFileSync("app/obchod/[slug]/page.tsx", "utf8");
  assert.match(catalog, /readPublicShopCatalog/);
  assert.match(detail, /PublicShopViewTracker/);
});

test("undo restores cleared history behind anything viewed since", () => {
  assert.deepEqual(restoreClearedPublicRecentlyViewed([], ["b", "a"]), ["b", "a"]);
  assert.deepEqual(restoreClearedPublicRecentlyViewed(["c", "a"], ["b", "a"]), ["c", "a", "b"]);
  const many = Array.from({ length: 20 }, (_, i) => `p${i}`);
  assert.equal(restoreClearedPublicRecentlyViewed([], many).length, PUBLIC_RECENTLY_VIEWED_LIMIT);
  const component = readFileSync("components/public-shop-recently-viewed.tsx", "utf8");
  assert.match(component, /Vrátiť históriu späť/);
  assert.match(component, /restoreClearedPublicRecentlyViewed\(readViewed\(\), cleared\)/);
});
