import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPLAINT_RULES,
  SAMPLE_COMPLAINTS,
  SHOP_ORDER_STATUSES,
  canAdvanceOrderStatus,
  lookupOrderTracking,
  normalizeOrderNumber,
  summarizeComplaints,
  validateOrderNumber,
} from "../lib/shop-order-tracking.ts";

test("order number validation accepts the planned format only", () => {
  assert.deepEqual(validateOrderNumber("PSI-2027-000123"), []);
  assert.deepEqual(validateOrderNumber(" psi-2027-000123 "), []);
  assert.equal(normalizeOrderNumber(" psi-2027-000123 "), "PSI-2027-000123");
  assert.equal(validateOrderNumber("").length, 1);
  assert.equal(validateOrderNumber("12345").length, 1);
  assert.equal(validateOrderNumber("PSI-27-1").length, 1);
});

test("draft lookup never returns real tracking data", () => {
  const result = lookupOrderTracking("PSI-2027-000123");
  assert.equal(result.ok, false);
  assert.match(result.message, /nie je aktívne/);
  assert.match(result.message, /Nič sa neodoslalo/);
  assert.equal(lookupOrderTracking("neplatne").ok, false);
});

test("statuses explain Printify/Printful production without promised dates", () => {
  const labels = SHOP_ORDER_STATUSES.map((item) => item.label).join(" ");
  assert.match(labels, /Printify \/ Printful/);
  for (const item of SHOP_ORDER_STATUSES) {
    assert.ok(item.explanation.length > 40);
    assert.doesNotMatch(item.explanation, /\d+\s*(dní|pracovných dní|hodín)/);
  }
});

test("status progress is forward-only with a delivery problem branch", () => {
  assert.equal(canAdvanceOrderStatus("prijatá", "vo výrobe"), true);
  assert.equal(canAdvanceOrderStatus("vo výrobe", "prijatá"), false);
  assert.equal(canAdvanceOrderStatus("na ceste", "problém s doručením"), true);
  assert.equal(canAdvanceOrderStatus("vo výrobe", "problém s doručením"), false);
  assert.equal(canAdvanceOrderStatus("problém s doručením", "doručená"), true);
  assert.equal(canAdvanceOrderStatus("doručená", "na ceste"), false);
});

test("sample complaints are marked and rules protect defect rights", () => {
  assert.ok(SAMPLE_COMPLAINTS.every((item) => item.id.startsWith("UKAZKA-")));
  assert.deepEqual(summarizeComplaints(SAMPLE_COMPLAINTS), { total: 2, open: 2 });
  assert.ok(COMPLAINT_RULES.some((rule) => /personalizácia tieto práva nevylučuje/.test(rule)));
});
