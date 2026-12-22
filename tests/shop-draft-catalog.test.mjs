import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INITIAL_SHOP_DRAFTS,
  SHOP_DRAFT_KEY,
  validateShopDrafts,
} from "../lib/shop-draft-catalog.ts";
import { findActiveAdminNavigationItem } from "../lib/admin-navigation.ts";
test("drafts cannot carry publish, payment or order flags", () => {
  const [draft] = validateShopDrafts([
    { ...INITIAL_SHOP_DRAFTS[0], published: true, order: "live", checkout: true },
  ]);
  assert.equal(Object.keys(draft).length, 9);
  assert.equal(draft.published, undefined);
  assert.equal(draft.checkout, undefined);
});
test("rejects duplicated ids, unsupported suppliers, invalid prices", () => {
  const d = INITIAL_SHOP_DRAFTS[0];
  assert.throws(() => validateShopDrafts([d, d]));
  assert.throws(() => validateShopDrafts([{ ...d, supplier: "<script>" }]));
  assert.throws(() => validateShopDrafts([{ ...d, priceCents: -1 }]));
  assert.throws(() => validateShopDrafts([{ ...d, priceCents: 1.55 }]));
  assert.throws(() => validateShopDrafts([{ ...d, title: "  " }]));
  assert.deepEqual(validateShopDrafts(INITIAL_SHOP_DRAFTS), INITIAL_SHOP_DRAFTS);
});
test("private page and admin API share canonical authentication, R2 denies its prefix", () => {
  assert.match(
    readFileSync("app/admin/eshop/page.tsx", "utf8"),
    /requireAdminPageUser\("\/admin\/eshop"\)/,
  );
  assert.match(readFileSync("app/api/admin/eshop/route.ts", "utf8"), /strictProvenance: true/);
  assert.ok(SHOP_DRAFT_KEY.startsWith("safe/"));
  assert.match(readFileSync("app/media/[...key]/route.ts", "utf8"), /segments\[0\] === "safe"/);
  assert.equal(findActiveAdminNavigationItem("/admin/eshop").href, "/admin/eshop");
});
