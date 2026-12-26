-- Prepared before launch; apply only with owner approval (no production
-- migration has been run for this file).
CREATE TABLE `shop_orders` (
  `id` text PRIMARY KEY NOT NULL,
  `order_number` text NOT NULL,
  `idempotency_key` text NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `payment_status` text DEFAULT 'unpaid' NOT NULL,
  `currency` text DEFAULT 'EUR' NOT NULL,
  `subtotal_cents` integer NOT NULL,
  `discount_cents` integer DEFAULT 0 NOT NULL,
  `shipping_cents` integer NOT NULL,
  `vat_rate_percent` integer NOT NULL,
  `vat_cents` integer NOT NULL,
  `total_cents` integer NOT NULL,
  `coupon_code` text,
  `shipping_method_id` text NOT NULL,
  `shipping_country` text NOT NULL,
  `buyer_name` text NOT NULL,
  `buyer_email` text NOT NULL,
  `buyer_phone` text NOT NULL,
  `buyer_street` text NOT NULL,
  `buyer_city` text NOT NULL,
  `buyer_postal_code` text NOT NULL,
  `company_name` text DEFAULT '' NOT NULL,
  `ico` text DEFAULT '' NOT NULL,
  `dic` text DEFAULT '' NOT NULL,
  `ic_dph` text DEFAULT '' NOT NULL,
  `terms_version` text NOT NULL,
  `privacy_version` text NOT NULL,
  `terms_accepted_at` text NOT NULL,
  `marketing_consent` integer DEFAULT 0 NOT NULL,
  `marketing_consent_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  CONSTRAINT `shop_orders_status_check` CHECK(`status` IN ('draft','placed','cancelled','completed')),
  CONSTRAINT `shop_orders_payment_check` CHECK(`payment_status` IN ('unpaid','paid','refunded','failed')),
  CONSTRAINT `shop_orders_money_check` CHECK(`total_cents` >= 0 AND `subtotal_cents` >= 0 AND `discount_cents` >= 0 AND `shipping_cents` >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_orders_number_unique` ON `shop_orders` (`order_number`);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_orders_idempotency_unique` ON `shop_orders` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `shop_orders_status_created_idx` ON `shop_orders` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `shop_orders_email_created_idx` ON `shop_orders` (`buyer_email`,`created_at`);
--> statement-breakpoint
CREATE TABLE `shop_order_items` (
  `id` text PRIMARY KEY NOT NULL,
  `order_id` text NOT NULL,
  `product_slug` text NOT NULL,
  `title_snapshot` text NOT NULL,
  `variant_snapshot` text NOT NULL,
  `quantity` integer NOT NULL,
  `unit_price_cents` integer NOT NULL,
  `line_total_cents` integer NOT NULL,
  CONSTRAINT `shop_order_items_quantity_check` CHECK(`quantity` BETWEEN 1 AND 99),
  FOREIGN KEY (`order_id`) REFERENCES `shop_orders`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `shop_order_items_order_idx` ON `shop_order_items` (`order_id`);
--> statement-breakpoint
CREATE TABLE `shop_coupon_redemptions` (
  `id` text PRIMARY KEY NOT NULL,
  `coupon_code` text NOT NULL,
  `order_id` text NOT NULL,
  `discount_cents` integer NOT NULL,
  `created_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `shop_orders`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_coupon_redemptions_order_unique` ON `shop_coupon_redemptions` (`order_id`);
--> statement-breakpoint
CREATE INDEX `shop_coupon_redemptions_code_idx` ON `shop_coupon_redemptions` (`coupon_code`,`created_at`);
--> statement-breakpoint
CREATE TABLE `shop_payment_events` (
  `id` text PRIMARY KEY NOT NULL,
  `provider` text NOT NULL,
  `provider_event_id` text NOT NULL,
  `order_id` text,
  `event_type` text NOT NULL,
  `processed_at` text NOT NULL,
  FOREIGN KEY (`order_id`) REFERENCES `shop_orders`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_payment_events_provider_event_unique` ON `shop_payment_events` (`provider`,`provider_event_id`);
