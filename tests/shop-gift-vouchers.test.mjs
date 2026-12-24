import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMOTION_RULES,
  SAMPLE_VOUCHERS,
  VOUCHER_RULES,
  evaluateVoucherUse,
  formatVoucherEur,
  isValidVoucherDraft,
  summarizeVouchers,
  voucherStateAt,
} from "../lib/shop-gift-vouchers.ts";

const voucher = (overrides = {}) => ({
  id: "UKAZKA-1",
  valueCents: 2000,
  remainingCents: 2000,
  validFrom: "2027-01-01",
  validUntil: "2027-12-31",
  status: "aktívny",
  ...overrides,
});

test("sample vouchers are clearly marked and drafts cannot be used", () => {
  assert.ok(SAMPLE_VOUCHERS.every((item) => item.id.startsWith("UKAZKA-")));
  assert.equal(voucherStateAt(SAMPLE_VOUCHERS[0], "2027-06-01"), "návrh");
  assert.equal(evaluateVoucherUse(SAMPLE_VOUCHERS[0], 1000, "2027-06-01").ok, false);
});

test("voucher state follows validity window, balance and cancellation", () => {
  assert.equal(voucherStateAt(voucher(), "2026-12-31"), "ešte neplatí");
  assert.equal(voucherStateAt(voucher(), "2027-06-01"), "platný");
  assert.equal(voucherStateAt(voucher(), "2028-01-01"), "expirovaný");
  assert.equal(voucherStateAt(voucher({ remainingCents: 0 }), "2027-06-01"), "vyčerpaný");
  assert.equal(voucherStateAt(voucher({ status: "zrušený" }), "2027-06-01"), "zrušený");
});

test("use applies at most the remaining value and keeps the rest", () => {
  assert.deepEqual(evaluateVoucherUse(voucher(), 1500, "2027-06-01"), {
    ok: true,
    appliedCents: 1500,
    remainingAfterCents: 500,
    payableCents: 0,
  });
  assert.deepEqual(evaluateVoucherUse(voucher(), 3500, "2027-06-01"), {
    ok: true,
    appliedCents: 2000,
    remainingAfterCents: 0,
    payableCents: 1500,
  });
  assert.equal(evaluateVoucherUse(voucher(), 0, "2027-06-01").ok, false);
  assert.equal(evaluateVoucherUse(voucher(), -5, "2027-06-01").ok, false);
});

test("invalid drafts are rejected", () => {
  assert.equal(isValidVoucherDraft(voucher()), true);
  assert.equal(isValidVoucherDraft(voucher({ remainingCents: 3000 })), false);
  assert.equal(isValidVoucherDraft(voucher({ valueCents: 0 })), false);
  assert.equal(
    isValidVoucherDraft(voucher({ validFrom: "2027-12-31", validUntil: "2027-01-01" })),
    false,
  );
  assert.equal(isValidVoucherDraft(voucher({ validFrom: "1.1.2027" })), false);
});

test("summary counts states and outstanding value; rules cover combinations", () => {
  const summary = summarizeVouchers(
    [voucher(), voucher({ id: "b", status: "návrh" }), voucher({ id: "c", remainingCents: 0 })],
    "2027-06-01",
  );
  assert.equal(summary.counts.platný, 1);
  assert.equal(summary.counts.návrh, 1);
  assert.equal(summary.counts.vyčerpaný, 1);
  assert.equal(summary.outstandingCents, 2000);
  assert.equal(formatVoucherEur(1250), "12,50 €");
  assert.ok(VOUCHER_RULES.some((rule) => rule.includes("kombinovať")));
  assert.ok(PROMOTION_RULES.some((rule) => rule.includes("nekombinujú")));
});
