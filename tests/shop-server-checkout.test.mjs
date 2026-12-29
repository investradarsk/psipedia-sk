import test from "node:test";
import assert from "node:assert/strict";
import {
  buildServerCheckout,
  divideHalfUp,
  isValidIco,
  priceServerCheckout,
  validateBuyerSnapshot,
} from "../lib/shop-server-checkout.ts";
import {
  manualTransferPaymentProvider,
  deferredInvoiceService,
  PENDING_LICENSE_INTEGRATION,
} from "../lib/shop-payment-invoice.ts";
import { FixedWindowRateLimiter } from "../lib/shop-rate-limit.ts";
import { shopProductStructuredData } from "../lib/shop-structured-data.ts";
import { orderTransitionSql, paymentTransitionSql } from "../lib/shop-order-store.ts";
import { readFileSync } from "node:fs";

const catalogue = [
  {
    slug: "printify-abc",
    title: "Tričko",
    category: "Tričká",
    description: "x",
    priceCents: 2490,
    image: "/x.jpg",
    gallery: ["/x.jpg"],
    variants: ["M", "L"],
  },
];
const shippingSettings = {
  revision: 1,
  methods: [
    {
      id: "sk-kurier",
      country: "SK",
      title: "Kuriér",
      enabled: true,
      priceCents: 490,
      freeFromCents: 5000,
      position: 1,
    },
  ],
};
const buyer = {
  contactName: "Jana Nováková",
  email: "JANA@example.sk",
  phone: "+421900123456",
  street: "Hlavná 1",
  city: "Nitra",
  postalCode: "949 01",
  country: "SK",
  note: "",
};

test("server pricing ignores client prices and extracts VAT half-up", () => {
  const result = priceServerCheckout({
    catalogue,
    items: [{ slug: "printify-abc", variant: "M", quantity: 2, priceCents: 1, totalCents: 1 }],
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(result.ok, true);
  assert.equal(result.quote.subtotalCents, 4980);
  assert.equal(result.quote.shippingCents, 490);
  assert.equal(result.quote.totalCents, 5470);
  assert.equal(result.quote.netCents + result.quote.vatCents, 5470);
  assert.equal(divideHalfUp(105, 100), 1);
  assert.equal(divideHalfUp(150, 100), 2);
});

test("invalid quantity, stale variant and bad coupon are rejected", () => {
  for (const items of [
    [{ slug: "printify-abc", variant: "M", quantity: 0 }],
    [{ slug: "printify-abc", variant: "M", quantity: 1.5 }],
    [{ slug: "printify-abc", variant: "XXL", quantity: 1 }],
    [{ slug: "printify-gone", variant: "M", quantity: 1 }],
  ]) {
    const r = priceServerCheckout({
      catalogue,
      items,
      shippingSettings,
      country: "SK",
      shippingMethodId: "sk-kurier",
    });
    assert.equal(r.ok, false);
  }
  const badCoupon = priceServerCheckout({
    catalogue,
    items: [{ slug: "printify-abc", variant: "M", quantity: 1 }],
    couponCode: "NOPE",
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(badCoupon.ok, false);
});

test("checkout snapshot freezes buyer, B2B and consent version+timestamp", () => {
  const result = buildServerCheckout({
    catalogue,
    items: [{ slug: "printify-abc", variant: "L", quantity: 1 }],
    shippingSettings,
    shippingMethodId: "sk-kurier",
    buyer: {
      ...buyer,
      companyName: "Firma s.r.o.",
      ico: "12345679",
      dic: "2020123456",
      icDph: "SK2020123456",
    },
    termsAccepted: true,
    marketingConsent: false,
    idempotencyKey: "test-key-1234567890",
    now: new Date("2026-12-26T18:00:00Z"),
  });
  assert.equal(result.ok, true);
  assert.equal(result.buyer.email, "jana@example.sk");
  assert.equal(result.consent.termsAcceptedAt, "2026-12-26T18:00:00.000Z");
  assert.ok(result.consent.termsVersion.length > 0);
  assert.equal(isValidIco("12345679"), true);
  assert.equal(isValidIco("12345678"), false);
  const noConsent = buildServerCheckout({
    catalogue,
    items: [{ slug: "printify-abc", variant: "L", quantity: 1 }],
    shippingSettings,
    shippingMethodId: "sk-kurier",
    buyer,
    termsAccepted: false,
    marketingConsent: false,
    idempotencyKey: "test-key-1234567890",
  });
  assert.equal(noConsent.ok, false);
});

test("payment/invoice stubs never fake paid or fiscal documents", async () => {
  const payment = await manualTransferPaymentProvider.createPayment({
    orderId: "ord-1",
    amountCents: 5470,
    currency: "EUR",
    idempotencyKey: "k",
  });
  assert.equal(payment.status, "pending_manual_transfer");
  assert.equal(payment.integration, PENDING_LICENSE_INTEGRATION);
  const invoice = await deferredInvoiceService.createInvoiceDraft("ord-1");
  assert.equal(invoice.status, "deferred_draft");
});

test("rate limit, structured data gate and atomic transitions", () => {
  const limiter = new FixedWindowRateLimiter();
  let last;
  for (let i = 0; i < 31; i++) last = limiter.check("checkoutQuote", "1.2.3.4", 1000);
  assert.equal(last.allowed, false);
  assert.equal(shopProductStructuredData(catalogue[0], false), null);
  const data = shopProductStructuredData(catalogue[0], true);
  assert.equal(data[0].offers.price, "24.90");
  assert.match(orderTransitionSql("draft", "placed"), /WHERE id = \? AND status = \?/);
  assert.equal(orderTransitionSql("completed", "placed"), null);
  assert.equal(paymentTransitionSql("refunded", "paid"), null);
});

test("order schema migration has unique idempotency and snapshots", () => {
  const sql = readFileSync(new URL("../drizzle/0197_shop_orders.sql", import.meta.url), "utf8");
  assert.match(sql, /shop_orders_idempotency_unique/);
  assert.match(sql, /shop_payment_events_provider_event_unique/);
  assert.match(sql, /title_snapshot/);
  assert.match(sql, /terms_accepted_at/);
});

import { toPublicShopProducts } from "../lib/shop-public-catalog.ts";
import {
  addPublicCartItem,
  changePublicCartVariant,
  publicCartItemKey,
  reconcilePublicCart,
} from "../lib/shop-public-cart.ts";
test("EUR prices follow available variants through cart changes and server verification", () => {
  const [product] = toPublicShopProducts([
    {
      ...catalogue[0],
      live: true,
      supplier: "Printify",
      id: "a".repeat(24),
      priceCurrency: "EUR",
      variants: [
        { label: "M", available: true, retailCents: 2490 },
        { label: "L", available: true, retailCents: 2990 },
        { label: "XL", available: true, retailCents: null },
        { label: "S", available: false, retailCents: 1000 },
      ],
    },
  ]);
  assert.deepEqual(product.variants, ["M", "L"]);
  assert.equal(product.priceCents, 2490);
  const cart = addPublicCartItem([], product, { variant: "L", quantity: 2 });
  assert.equal(cart[0].priceCents, 2990);
  assert.equal(
    changePublicCartVariant(cart, publicCartItemKey(cart[0]), "M", product)[0].priceCents,
    2490,
  );
  const tampered = [{ ...cart[0], priceCents: 1 }];
  assert.equal(reconcilePublicCart(tampered, [product])[0].priceCents, 2990);
  const result = priceServerCheckout({
    catalogue: [product],
    items: tampered,
    shippingSettings,
    country: "SK",
    shippingMethodId: "sk-kurier",
  });
  assert.equal(result.quote.totalCents, 5980);
});

test("buyer validation is runtime-safe: no crash, no silent SK default", () => {
  const build = (patch) =>
    buildServerCheckout({
      catalogue,
      items: [{ slug: "printify-abc", variant: "M", quantity: 1 }],
      shippingSettings,
      shippingMethodId: "sk-kurier",
      buyer,
      termsAccepted: true,
      marketingConsent: false,
      idempotencyKey: "test-key-1234567890",
      ...patch,
    });
  // Missing country must not silently price Slovak shipping.
  const { country, ...withoutCountry } = buyer;
  assert.equal(build({ buyer: withoutCountry }).ok, false);
  assert.match(validateBuyerSnapshot(withoutCountry).join(" "), /Vyberte krajinu/);
  // Untrusted JSON shapes are validation errors, never TypeErrors.
  for (const badBuyer of [
    null,
    "Jana",
    [buyer],
    { ...buyer, contactName: 123 },
    { ...buyer, ico: 12345679 },
    { ...buyer, note: { text: "x" } },
    { ...buyer, country: 421 },
  ]) {
    assert.equal(build({ buyer: badBuyer }).ok, false);
    assert.ok(validateBuyerSnapshot(badBuyer).length > 0);
  }
  // Consent/idempotency values must have the right runtime types too.
  assert.equal(build({ termsAccepted: "yes" }).ok, false);
  assert.equal(build({ marketingConsent: "yes" }).ok, false);
  assert.equal(build({ idempotencyKey: 1234567890123456 }).ok, false);
  // Company name is capped like every other snapshot field.
  assert.equal(build({ buyer: { ...buyer, companyName: "x".repeat(161) } }).ok, false);
  assert.equal(build({ buyer: { ...buyer, companyName: "x" } }).ok, false);
  // Control characters stay out of the snapshot; a note may span lines.
  assert.equal(build({ buyer: { ...buyer, contactName: "Jana\r\nNováková" } }).ok, false);
  assert.equal(build({ buyer: { ...buyer, note: "prvý riadok\ndruhý riadok" } }).ok, true);
});

test("buyer snapshot normalizes phone and postal code", () => {
  const result = buildServerCheckout({
    catalogue,
    items: [{ slug: "printify-abc", variant: "M", quantity: 1 }],
    shippingSettings,
    shippingMethodId: "sk-kurier",
    buyer: { ...buyer, phone: "+421 900 123 456", postalCode: "94901" },
    termsAccepted: true,
    marketingConsent: false,
    idempotencyKey: "test-key-1234567890",
  });
  assert.equal(result.ok, true);
  assert.equal(result.buyer.phone, "+421900123456");
  assert.equal(result.buyer.postalCode, "949 01");
  assert.equal(result.buyer.country, "SK");
});
