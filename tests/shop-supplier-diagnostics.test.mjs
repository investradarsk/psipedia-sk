import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSupplierDiagnostics } from "../lib/shop-supplier-diagnostics.ts";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const checkedAt = new Date("2026-12-29T00:04:00Z");

const printifyProduct = (overrides = {}) => ({
  id: "5d39b159e7c48c000728c89f",
  title: "Hrnček",
  visible: true,
  locked: false,
  variants: [
    {
      id: 1,
      title: "M",
      priceCents: 2490,
      costCents: 900,
      enabled: true,
      available: true,
      isDefault: true,
    },
    {
      id: 2,
      title: "L",
      priceCents: 2690,
      costCents: 1000,
      enabled: false,
      available: null,
      isDefault: false,
    },
  ],
  images: [],
  ...overrides,
});
const printifyConnected = (products) => ({
  status: "connected",
  shop: { id: 8, title: "Psipedia", channel: "custom_integration" },
  products,
  currency: "EUR",
});
const printfulProduct = (overrides = {}) => ({
  id: "1",
  title: "Tričko",
  image: null,
  variants: [{ id: "11", label: "M", available: true }],
  kind: "template",
  externalId: null,
  ...overrides,
});
const printfulConnected = (templates, store) => ({
  templates: { status: "connected", products: templates },
  store: { status: "connected", products: store },
});
const feed = (diagnostics, id) => diagnostics.feeds.find((row) => row.id === id);

test("all three feeds connected and complete report ok with counts", () => {
  const out = buildSupplierDiagnostics(
    printifyConnected([printifyProduct()]),
    printfulConnected([printfulProduct()], [printfulProduct({ kind: "store" })]),
    checkedAt,
  );
  assert.equal(out.overall, "ok");
  assert.match(out.summary, /Všetky tri/);
  assert.match(feed(out, "printify").detail, /1 produkt, 1 variant povolených/);
  assert.match(feed(out, "printful-templates").detail, /1 produkt, 1 variant/);
  assert.equal(feed(out, "printify").nextStep, null);
  // 00:04 UTC is 01:04 in Europe/Bratislava in winter.
  assert.match(out.checkedAtLabel, /29\. 12\. 2026.*01:04:00/);
});

test("connected but incomplete feeds need attention, with the affected counts", () => {
  const out = buildSupplierDiagnostics(
    printifyConnected([
      printifyProduct(),
      printifyProduct({
        id: "5d39b159e7c48c000728c890",
        locked: true,
        variants: [
          {
            id: 3,
            title: "S",
            priceCents: null,
            costCents: null,
            enabled: false,
            available: null,
            isDefault: false,
          },
        ],
      }),
    ]),
    {
      templates: { status: "connected", products: [printfulProduct()], variantsIncomplete: true },
      store: { status: "connected", products: [printfulProduct({ kind: "store", variants: [] })] },
    },
    checkedAt,
  );
  assert.equal(out.overall, "attention");
  assert.match(feed(out, "printify").detail, /1 produkt bez povoleného variantu/);
  assert.match(feed(out, "printify").detail, /1 produkt dočasne uzamknutých/);
  assert.match(feed(out, "printful-templates").detail, /niektoré varianty nemajú overený popis/);
  assert.match(feed(out, "printful-store").detail, /1 produkt bez načítaných variantov/);
});

test("unconfigured Printify and Printful name the secret to set, never a value", () => {
  const out = buildSupplierDiagnostics(
    { status: "unconfigured" },
    { templates: { status: "unconfigured" }, store: { status: "unconfigured" } },
    checkedAt,
  );
  assert.equal(out.overall, "blocked");
  assert.match(feed(out, "printify").nextStep, /PRINTIFY_API_TOKEN/);
  assert.match(feed(out, "printful-templates").nextStep, /PRINTFUL_API_TOKEN/);
  assert.match(feed(out, "printful-store").nextStep, /PRINTFUL_API_TOKEN/);
});

test("store feed unconfigured with a working token points at the missing store ID", () => {
  // Previously this feed was hidden entirely, so the missing ID was invisible.
  const out = buildSupplierDiagnostics(
    printifyConnected([printifyProduct()]),
    {
      templates: { status: "connected", products: [printfulProduct()] },
      store: { status: "unconfigured" },
    },
    checkedAt,
  );
  const store = feed(out, "printful-store");
  assert.equal(store.state, "blocked");
  assert.equal(store.statusLabel, "Chýba ID kanála");
  assert.match(store.nextStep, /PRINTFUL_STORE_ID/);
});

test("HTTP 429 is a rate limit with a wait step, not a generic outage", () => {
  const out = buildSupplierDiagnostics(
    { status: "unavailable", diagnostic: "products: HTTP 429" },
    {
      templates: { status: "unavailable", httpStatus: 429 },
      store: { status: "unavailable", httpStatus: 503 },
    },
    checkedAt,
  );
  assert.equal(feed(out, "printify").statusLabel, "Dočasne obmedzené");
  assert.equal(feed(out, "printify").httpStatus, 429);
  assert.match(feed(out, "printify").nextStep, /Počkaj pár minút/);
  assert.equal(feed(out, "printful-templates").statusLabel, "Dočasne obmedzené");
  assert.equal(feed(out, "printful-store").statusLabel, "Nedostupné");
  assert.equal(feed(out, "printful-store").httpStatus, 503);
});

test("unauthorized and choose-shop feeds give the concrete fix", () => {
  const out = buildSupplierDiagnostics(
    {
      status: "choose_shop",
      shops: [
        { id: 1, title: "A", channel: "" },
        { id: 2, title: "B", channel: "" },
      ],
    },
    {
      templates: { status: "unauthorized", httpStatus: 401 },
      store: { status: "unauthorized", httpStatus: 403 },
    },
    checkedAt,
  );
  assert.equal(out.overall, "blocked");
  assert.match(feed(out, "printify").detail, /vidí 2 obchodov/);
  assert.match(feed(out, "printify").nextStep, /PRINTIFY_SHOP_ID/);
  assert.match(feed(out, "printful-store").nextStep, /PRINTFUL_STORE_ID/);
  assert.equal(feed(out, "printful-templates").httpStatus, 401);
});

test("incomplete Printify diagnostics are translated, including the reading safety limit", () => {
  const out = buildSupplierDiagnostics(
    { status: "incomplete", diagnostic: "products: pagination safety limit" },
    printfulConnected([printfulProduct()], []),
    checkedAt,
  );
  assert.equal(feed(out, "printify").state, "attention");
  assert.match(feed(out, "printify").detail, /bezpečný limit čítania \(1 500 produktov\)/);
  assert.doesNotMatch(JSON.stringify(out), /pagination safety limit/);
});

test("an unexpected diagnostic string is never echoed into the admin", () => {
  const out = buildSupplierDiagnostics(
    { status: "unavailable", diagnostic: "products: Bearer fake-secret-value" },
    { templates: { status: "incomplete" }, store: { status: "incomplete" } },
    checkedAt,
  );
  assert.doesNotMatch(JSON.stringify(out), /fake-secret-value|Bearer/);
  assert.equal(feed(out, "printify").httpStatus, null);
  assert.match(feed(out, "printful-store").detail, /neplatné PRINTFUL_STORE_ID/);
});

test("admin page renders the diagnostics for both suppliers and navigation points at it", () => {
  const page = read("app/admin/eshop/eshop-client.tsx");
  assert.match(page, /id="eshop-dodavatelia"/);
  assert.match(page, /<AdminShopSupplierDiagnostics/);
  assert.doesNotMatch(page, /eshop-printful/);
  const navigation = read("lib/shop-admin-navigation.ts");
  assert.match(navigation, /id: "eshop-dodavatelia"/);
  assert.doesNotMatch(navigation, /eshop-printful/);
  const component = read("components/admin-shop-supplier-diagnostics.tsx");
  assert.doesNotMatch(component, /fetch\(|Authorization:|cloudflare:workers|"use client"/);
  const lib = read("lib/shop-supplier-diagnostics.ts");
  assert.doesNotMatch(lib, /fetch\(|Authorization:/);
});

test("Printful missing scope names the exact scope and the new-token fix", () => {
  const out = buildSupplierDiagnostics(
    { status: "unconfigured" },
    {
      templates: { status: "unauthorized", httpStatus: 403, reason: "missing_scope" },
      store: { status: "unauthorized", httpStatus: 403, reason: "missing_scope" },
    },
    checkedAt,
  );
  assert.match(feed(out, "printful-templates").detail, /product_templates\/read/);
  assert.match(feed(out, "printful-store").detail, /sync_products\/read/);
  assert.match(feed(out, "printful-store").nextStep, /nový account-level token/);
  assert.match(feed(out, "printful-store").nextStep, /PRINTFUL_API_TOKEN/);
});

test("Printful store-context rejection points at the store ID, not the token", () => {
  const out = buildSupplierDiagnostics(
    { status: "unconfigured" },
    {
      templates: { status: "connected", products: [printfulProduct()] },
      store: { status: "unauthorized", httpStatus: 403, reason: "store_context" },
    },
    checkedAt,
  );
  assert.match(feed(out, "printful-store").detail, /PRINTFUL_STORE_ID/);
  assert.match(feed(out, "printful-store").nextStep, /existujúceho predajného kanála/);
});
