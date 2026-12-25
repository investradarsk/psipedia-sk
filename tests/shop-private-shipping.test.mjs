import test from "node:test";
import assert from "node:assert/strict";
import {
  initialShopShippingSettings,
  parseShopShippingSettings,
  applyShopShippingMutation,
  getShippingMethods,
  quoteShipping,
  parseShopShippingEuro,
} from "../lib/private-shop-shipping.ts";
import { readFileSync } from "node:fs";
const method = (id = null, overrides = {}) => ({
  id,
  country: "SK",
  title: "Doručenie",
  enabled: true,
  priceCents: 499,
  freeFromCents: 5000,
  position: 10,
  ...overrides,
});
const apply = (
  revision,
  methods,
  initial = initialShopShippingSettings(),
  generator = () => "method-1",
) => applyShopShippingMutation(initial, { revision, methods }, generator);
test("default has no enabled shipping, no free or invented rate", () => {
  const initial = initialShopShippingSettings();
  assert.deepEqual(initial, { revision: 0, methods: [] });
  assert.deepEqual(getShippingMethods(initial, "SK"), []);
  assert.equal(quoteShipping(initial, "SK", "missing", 1000), null);
});
test("admin creation assigns a stable server ID; price and threshold are exact EUR cents", () => {
  const updated = apply(0, [method()]);
  assert.equal(updated.revision, 1);
  assert.equal(updated.methods[0].id, "method-1");
  assert.deepEqual(quoteShipping(updated, "SK", "method-1", 4999), {
    methodId: "method-1",
    country: "SK",
    priceCents: 499,
    totalCents: 5498,
    freeShipping: false,
  });
  assert.deepEqual(quoteShipping(updated, "SK", "method-1", 5000), {
    methodId: "method-1",
    country: "SK",
    priceCents: 0,
    totalCents: 5000,
    freeShipping: true,
  });
  assert.equal(quoteShipping(updated, "CZ", "method-1", 5000), null);
  assert.equal(quoteShipping(updated, "sk", "method-1", 5000), null);
});
test("country-specific enabled methods sorted by position with exact selection", () => {
  let index = 0;
  const settings = apply(
    0,
    [
      method(null, { title: "A", position: 5 }),
      method(null, { title: "B", position: 2 }),
      method(null, { title: "C", enabled: false }),
      method(null, { title: "A", country: "CZ" }),
    ],
    initialShopShippingSettings(),
    () => String(++index),
  );
  assert.deepEqual(
    getShippingMethods(settings, "SK").map((m) => m.title),
    ["B", "A"],
  );
  assert.deepEqual(
    getShippingMethods(settings, "CZ").map((m) => m.id),
    ["4"],
  );
  assert.equal(quoteShipping(settings, "SK", "3", 1000), null);
  assert.equal(quoteShipping(settings, "SK", "4", 1000), null);
});
test("zero shipping requires explicit zero or reached free threshold; null threshold stays payable", () => {
  const zero = apply(0, [method(null, { priceCents: 0, freeFromCents: null })]);
  assert.equal(quoteShipping(zero, "SK", "method-1", 0).freeShipping, true);
  const never = apply(0, [method(null, { freeFromCents: null })]);
  assert.equal(quoteShipping(never, "SK", "method-1", 1000000).priceCents, 499);
});
test("quote rejects fractional, negative, unsafe and overflowing integer totals", () => {
  const settings = apply(0, [method(null, { freeFromCents: null })]);
  for (const x of [
    -1,
    0.2,
    NaN,
    Infinity,
    "100",
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    assert.equal(quoteShipping(settings, "SK", "method-1", x), null);
});
test("mutation rejects stale revision, arbitrary IDs, duplicate country names and disabling by deletion", () => {
  const existing = apply(0, [method()]);
  assert.throws(() => apply(0, [method("method-1")], existing), /zmenili/);
  assert.throws(() => apply(1, [method("untrusted")], existing), /identifikátor|spôsob/);
  assert.throws(() => apply(1, [], existing), /vypni/);
  assert.throws(
    () =>
      apply(1, [method("method-1"), method(null, { title: "DORUČENIE" })], existing, () => "other"),
    /nesmú/,
  );
  assert.throws(() => apply(1, [method("method-1"), method("method-1")], existing), /duplicitný/);
  const disabled = apply(1, [method("method-1", { enabled: false })], existing);
  assert.equal(disabled.methods[0].id, "method-1");
  assert.equal(quoteShipping(disabled, "SK", "method-1", 1000), null);
});
test("strict payload rejects unknown fields, wrong country, invalid cents and empty names", () => {
  for (const bad of [
    { country: "AT" },
    { title: " " },
    { priceCents: -1 },
    { priceCents: 0.1 },
    { priceCents: "499" },
    { priceCents: 1000001 },
    { freeFromCents: -1 },
    { freeFromCents: "0" },
    { position: -1 },
    { enabled: "true" },
    { extra: "untrusted" },
  ])
    assert.throws(() => apply(0, [method(null, bad)]));
  assert.throws(() =>
    applyShopShippingMutation(initialShopShippingSettings(), {
      revision: 0,
      methods: [],
      supplierCost: 99,
    }),
  );
});
test("stored corrupted payloads and duplicate IDs fail closed", () => {
  assert.throws(() => parseShopShippingSettings({ revision: 1, methods: [method(null)] }));
  assert.throws(() =>
    parseShopShippingSettings({ revision: 1, methods: [method("1"), method("1", { title: "B" })] }),
  );
  assert.throws(() => parseShopShippingSettings({ revision: 0, methods: [method("1")] }));
  assert.throws(() =>
    parseShopShippingSettings({ revision: 1, methods: [method("1", { priceCents: null })] }),
  );
  assert.deepEqual(parseShopShippingSettings(apply(0, [method()])), apply(0, [method()]));
});
test("integer decimal parsing accepts Slovak comma and normal decimals, not blank/NaN/scientific notation", () => {
  assert.equal(parseShopShippingEuro("4,99"), 499);
  assert.equal(parseShopShippingEuro("4.9"), 490);
  assert.equal(parseShopShippingEuro("0"), 0);
  assert.equal(parseShopShippingEuro(" 10000,00 "), 1000000);
  for (const x of ["", "-2", "1.999", "1e2", "5.", "5,", "10000,01", "NaN", "0,001"])
    assert.equal(parseShopShippingEuro(x), null);
});
test("private GET/PUT guard and optimistic D1 revision are applied at the entry point", () => {
  const route = readFileSync(
    new URL("../app/api/admin/eshop/shipping-settings/route.ts", import.meta.url),
    "utf8",
  );
  const store = readFileSync(
    new URL("../lib/shop-shipping-settings-store.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /GET\(\)[\s\S]*?getAdminApiUser\(\)[\s\S]*?readShopShippingSettings\(\)/);
  assert.match(
    route,
    /PUT\(request:Request\)[\s\S]*?requireAdminMutation\(request,\{strictProvenance:true\}\)[\s\S]*?readBounded\(request\)/,
  );
  assert.match(route, /body\?\.revision!==current.revision/);
  assert.match(route, /ShopShippingConflict\)return json\(\{error:e.message\},409\)/);
  assert.match(store, /INSERT OR IGNORE INTO admin_shop_shipping_settings/);
  assert.match(store, /WHERE id=1 AND revision=\?/);
  assert.match(store, /result\.meta\?\.changes/);
  assert.match(store, /parseShopShippingSettings\(JSON.parse\(row.payload_json\)\)/);
});

test("Admin editor and private storefront use one verified settings state; failed read never quotes stale fees", () => {
  const workspace = readFileSync(
    new URL("../components/admin-shop-catalog-workspace.tsx", import.meta.url),
    "utf8",
  );
  assert.match(workspace, /fetch\("\/api\/admin\/eshop\/shipping-settings"/);
  assert.match(workspace, /parseShopShippingSettings\(await response.json\(\)\)/);
  assert.match(
    workspace.replace(/\s/g, ""),
    /constusableShipping=shippingQuery.isError\|\|shippingQuery.isFetching\?undefined:shippingQuery.data/,
  );
  assert.match(
    workspace.replace(/\s/g, ""),
    /<AdminShopShippingSettingssettings=\{usableShipping\}onChange=\{\(updated\)=>queryClient.setQueryData\(shippingKey,updated\)\}/,
  );
  assert.match(workspace, /<AdminRealShopPreview[^>]*shippingSettings=\{usableShipping\}/);
});
