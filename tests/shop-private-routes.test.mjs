import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePrivateShopPath,
  privateShopHref,
  parsePrivateShopSegments,
} from "../lib/shop-private-routes.ts";
const base = "/admin/eshop";
test("separate pages round trip, use stable product and category IDs", () => {
  for (const route of [
    { kind: "home" },
    { kind: "catalog" },
    { kind: "cart" },
    { kind: "checkout" },
    { kind: "account" },
    { kind: "management" },
    { kind: "favorites" },
    { kind: "help" },
    { kind: "category", id: "tricka" },
    { kind: "product", supplier: "Printify", id: "abc" },
    { kind: "product", supplier: "Printful", id: "123" },
  ])
    assert.deepEqual(parsePrivateShopPath(privateShopHref(base, route), base), route);
  for (const pathname of [
    "/eshop",
    "/admin/eshop2",
    "/admin/eshop/produkt/evil/id",
    "/admin/eshop/produkt/printify/%2F",
    "/admin/eshop/kategoria/..",
    "/admin/eshop/ucet/extra",
  ])
    assert.equal(parsePrivateShopPath(pathname, base).kind, "missing");
  assert.equal(parsePrivateShopSegments(["constructor"]).kind, "missing");
});

test("deep links stay in the authenticated admin route", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  assert.match(
    readFileSync("app/admin/eshop/[...shopPath]/page.tsx", "utf8"),
    /await requireAdminPageUser\("\/admin\/eshop"\)/,
  );
  assert.equal(existsSync("app/eshop"), false);
});
