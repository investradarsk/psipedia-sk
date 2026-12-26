import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Order data model prepared before launch (migration 0197, not applied to
 * production). Money is integer EUR cents; buyer/price snapshots are frozen
 * at order creation; idempotency and coupon redemption are unique.
 */
export const shopOrders = sqliteTable(
  "shop_orders",
  {
    id: text("id").primaryKey(),
    orderNumber: text("order_number").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("draft"),
    paymentStatus: text("payment_status").notNull().default("unpaid"),
    currency: text("currency").notNull().default("EUR"),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    shippingCents: integer("shipping_cents").notNull(),
    vatRatePercent: integer("vat_rate_percent").notNull(),
    vatCents: integer("vat_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    couponCode: text("coupon_code"),
    shippingMethodId: text("shipping_method_id").notNull(),
    shippingCountry: text("shipping_country").notNull(),
    buyerName: text("buyer_name").notNull(),
    buyerEmail: text("buyer_email").notNull(),
    buyerPhone: text("buyer_phone").notNull(),
    buyerStreet: text("buyer_street").notNull(),
    buyerCity: text("buyer_city").notNull(),
    buyerPostalCode: text("buyer_postal_code").notNull(),
    companyName: text("company_name").notNull().default(""),
    ico: text("ico").notNull().default(""),
    dic: text("dic").notNull().default(""),
    icDph: text("ic_dph").notNull().default(""),
    termsVersion: text("terms_version").notNull(),
    privacyVersion: text("privacy_version").notNull(),
    termsAcceptedAt: text("terms_accepted_at").notNull(),
    marketingConsent: integer("marketing_consent").notNull().default(0),
    marketingConsentAt: text("marketing_consent_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("shop_orders_number_unique").on(table.orderNumber),
    uniqueIndex("shop_orders_idempotency_unique").on(table.idempotencyKey),
    check(
      "shop_orders_status_check",
      sql`${table.status} IN ('draft','placed','cancelled','completed')`,
    ),
    check(
      "shop_orders_payment_check",
      sql`${table.paymentStatus} IN ('unpaid','paid','refunded','failed')`,
    ),
    check(
      "shop_orders_money_check",
      sql`${table.totalCents} >= 0 AND ${table.subtotalCents} >= 0 AND ${table.discountCents} >= 0 AND ${table.shippingCents} >= 0`,
    ),
    index("shop_orders_status_created_idx").on(table.status, table.createdAt),
    index("shop_orders_email_created_idx").on(table.buyerEmail, table.createdAt),
  ],
);

export const shopOrderItems = sqliteTable(
  "shop_order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => shopOrders.id, { onDelete: "restrict" }),
    productSlug: text("product_slug").notNull(),
    titleSnapshot: text("title_snapshot").notNull(),
    variantSnapshot: text("variant_snapshot").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    lineTotalCents: integer("line_total_cents").notNull(),
  },
  (table) => [
    check("shop_order_items_quantity_check", sql`${table.quantity} BETWEEN 1 AND 99`),
    index("shop_order_items_order_idx").on(table.orderId),
  ],
);

export const shopCouponRedemptions = sqliteTable(
  "shop_coupon_redemptions",
  {
    id: text("id").primaryKey(),
    couponCode: text("coupon_code").notNull(),
    orderId: text("order_id")
      .notNull()
      .references(() => shopOrders.id, { onDelete: "restrict" }),
    discountCents: integer("discount_cents").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("shop_coupon_redemptions_order_unique").on(table.orderId),
    index("shop_coupon_redemptions_code_idx").on(table.couponCode, table.createdAt),
  ],
);

/** Provider/payment webhook events: unique event id makes replays no-ops. */
export const shopPaymentEvents = sqliteTable(
  "shop_payment_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    orderId: text("order_id").references(() => shopOrders.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    processedAt: text("processed_at").notNull(),
  },
  (table) => [
    uniqueIndex("shop_payment_events_provider_event_unique").on(
      table.provider,
      table.providerEventId,
    ),
  ],
);
