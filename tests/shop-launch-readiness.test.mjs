import test from "node:test";
import assert from "node:assert/strict";
import { assessLaunchReadiness } from "../lib/shop-launch-readiness.ts";

const readyInput = {
  printify: { status: "connected", products: 3, enabledVariants: 12 },
  printful: { templatesStatus: "connected", storeStatus: "connected", products: 2 },
  margins: { total: 12, negative: 0, low: 0, unknown: 0 },
  print: { total: 14, ready: 14, readyPercent: 100 },
  shipping: { enabledSk: 1, enabledCz: 1 },
  coupons: { demoCount: 2 },
  legal: { drafts: 5, fieldsTotal: 15, fieldsMissing: 0 },
  publicGateOpen: true,
};

test("fully prepared shop reports high readiness with only owner decisions left", () => {
  const summary = assessLaunchReadiness(readyInput);
  assert.equal(summary.items.length, 10);
  assert.equal(summary.readyCount, 7);
  assert.equal(summary.readyPercent, 70);
  assert.deepEqual(summary.blockers, ["Predajca a živnosť", "Platby (Stripe)"]);
  const coupons = summary.items.find((item) => item.id === "coupons");
  assert.equal(coupons.status, "attention");
});

test("disconnected suppliers and empty data are blockers, not ready", () => {
  const summary = assessLaunchReadiness({
    printify: { status: "unconfigured", products: 0, enabledVariants: 0 },
    printful: { templatesStatus: "unconfigured", storeStatus: "unconfigured", products: 0 },
    margins: { total: 0, negative: 0, low: 0, unknown: 0 },
    print: { total: 0, ready: 0, readyPercent: null },
    shipping: { enabledSk: 0, enabledCz: 0 },
    coupons: { demoCount: 0 },
    legal: { drafts: 5, fieldsTotal: 15, fieldsMissing: 15 },
    publicGateOpen: false,
  });
  assert.equal(summary.readyCount, 0);
  assert.equal(summary.readyPercent, 0);
  assert.ok(summary.blockers.includes("Katalóg Printify"));
  assert.ok(summary.blockers.includes("Katalóg Printful"));
  assert.ok(summary.blockers.includes("Doprava SK/CZ"));
  const gate = summary.items.find((item) => item.id === "public-gate");
  assert.equal(gate.status, "attention");
});

test("negative margins block, low or unknown margins only warn", () => {
  const blocked = assessLaunchReadiness({
    ...readyInput,
    margins: { total: 12, negative: 1, low: 0, unknown: 0 },
  });
  assert.equal(blocked.items.find((item) => item.id === "margins").status, "blocked");
  const warned = assessLaunchReadiness({
    ...readyInput,
    margins: { total: 12, negative: 0, low: 2, unknown: 1 },
  });
  assert.equal(warned.items.find((item) => item.id === "margins").status, "attention");
});

test("partial print readiness and one-country shipping warn", () => {
  const summary = assessLaunchReadiness({
    ...readyInput,
    print: { total: 14, ready: 7, readyPercent: 50 },
    shipping: { enabledSk: 1, enabledCz: 0 },
    legal: { drafts: 5, fieldsTotal: 15, fieldsMissing: 3 },
    publicGateOpen: false,
  });
  assert.equal(summary.items.find((item) => item.id === "print-sku").status, "attention");
  assert.equal(summary.items.find((item) => item.id === "shipping").status, "attention");
  assert.equal(summary.items.find((item) => item.id === "legal").status, "attention");
  assert.ok(!summary.blockers.includes("Tlačové podklady a SKU"));
});

test("seller and Stripe stay owner decisions even when everything else is ready", () => {
  const summary = assessLaunchReadiness(readyInput);
  for (const id of ["seller", "stripe"]) {
    assert.equal(summary.items.find((item) => item.id === id).status, "decision");
  }
});

test("Printful blocker detail shows HTTP statuses when known", () => {
  const summary = assessLaunchReadiness({
    ...readyInput,
    printful: {
      templatesStatus: "unavailable",
      storeStatus: "unavailable",
      products: 0,
      templatesHttpStatus: 400,
      storeHttpStatus: 404,
    },
  });
  const item = summary.items.find((entry) => entry.id === "catalog-printful");
  assert.equal(item.status, "blocked");
  assert.match(item.detail, /šablóny: unavailable HTTP 400/);
  assert.match(item.detail, /kanál: unavailable HTTP 404/);
});
