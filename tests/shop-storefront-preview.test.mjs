import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { PRODUCTS, VARIANTS, sumPreviewCart } from "../lib/shop-preview-catalog.ts";
import { findActiveAdminNavigationItem } from "../lib/admin-navigation.ts";
test("preview catalogue has eight distinct samples, positive EUR cents and variants", () => {
  assert.equal(PRODUCTS.length, 8);
  assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, 8);
  for (const p of PRODUCTS) {
    assert.ok(Number.isInteger(p.cents) && p.cents > 0);
    assert.ok(VARIANTS[p.kind].length > 0);
  }
});
test("cart totals use integer cents", () =>
  assert.equal(
    sumPreviewCart([
      { cents: 2490, qty: 2 },
      { cents: 1490, qty: 1 },
    ]),
    6470,
  ));
test("only authenticated preview, no duplicated editor API or live checkout", () => {
  assert.match(
    readFileSync("app/admin/eshop/page.tsx", "utf8"),
    /requireAdminPageUser\("\/admin\/eshop"\)/,
  );
  assert.ok(!existsSync("app/eshop/page.tsx"));
  assert.ok(!existsSync("app/api/admin/eshop/route.ts"));
  const source = readFileSync("components/admin-shop-storefront-preview.tsx", "utf8");
  assert.doesNotMatch(source, /fetch\(|https?:\/\/.*api/);
  assert.equal(findActiveAdminNavigationItem("/admin/eshop").href, "/admin/eshop");
});
