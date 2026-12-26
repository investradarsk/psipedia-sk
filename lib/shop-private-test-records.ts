import { paymentMethods } from "./shop-demo-options.ts";
import { z } from "zod";
import { FULFILLMENT_TRANSITIONS, type FulfillmentStatus } from "./shop-order-lifecycle.ts";
import {
  demoShipments,
  updateDemoOrder,
  DEMO_ORDER_STATES,
  MAX_DEMO_ORDERS,
  type DemoOrder,
} from "./shop-private-orders.ts";
import { evaluateDemoCoupon } from "./shop-private-coupons.ts";
import {
  demoCustomerSchema,
  MAX_DEMO_CUSTOMERS,
  type DemoCustomer,
} from "./shop-private-customers.ts";

// Only synthetic records. Do not extend these schemas to accept real checkout contacts.
const uuid = z.uuid();
const orderId = z
  .string()
  .regex(/^DEMO-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const country = z.enum(["SK", "CZ"]);
const state = z.enum(DEMO_ORDER_STATES);
const cents = z.number().int().min(0).max(10_000_000_000);
const supplier = z.enum(["Printify", "Printful"]);
const deliveryStatus = z.enum(
  Object.keys(FULFILLMENT_TRANSITIONS) as [FulfillmentStatus, ...FulfillmentStatus[]],
);
const dispatch = z.strictObject({ supplier, status: deliveryStatus, at: z.iso.datetime() });
const line = z.strictObject({
  id: uuid,
  productId: z.string().min(1).max(200),
  supplier,
  title: z.string().min(1).max(300),
  variant: z.string().min(1).max(250),
  variantKey: z.string().min(1).max(300),
  owner: z.string().max(25),
  dog: z.string().trim().min(1).max(25),
  cents: cents.min(1).max(1_000_000),
  quantity: z.number().int().min(1).max(99),
});
const order = z
  .strictObject({
    dispatches: z.array(dispatch).max(64).optional(),
    payment: z.enum(paymentMethods).optional(),
    id: orderId,
    createdAt: z.iso.datetime(),
    state,
    customerId: uuid.nullable(),
    country,
    shippingName: z.string().min(1).max(120).nullable(),
    // Optional on read so records stored before demo coupons still parse.
    couponCode: z.string().min(1).max(40).nullable().default(null),
    discountCents: cents.default(0),
    subtotalCents: cents,
    shippingCents: cents.nullable(),
    totalCents: cents.nullable(),
    lines: z.array(line).min(1).max(100),
  })
  .refine(
    (value) =>
      new Set(value.lines.map((item) => item.id)).size === value.lines.length &&
      value.lines.reduce((sum, item) => sum + item.cents * item.quantity, 0) ===
        value.subtotalCents &&
      (value.couponCode === null
        ? value.discountCents === 0
        : (() => {
            const evaluated = evaluateDemoCoupon(value.couponCode, value.subtotalCents);
            return evaluated.ok && evaluated.discountCents === value.discountCents;
          })()) &&
      (value.shippingCents === null
        ? value.totalCents === null && value.shippingName === null
        : value.totalCents === value.subtotalCents - value.discountCents + value.shippingCents &&
          value.shippingName !== null),
    "Neplatný súčet testovacej objednávky.",
  );
const customer = z.strictObject({
  id: uuid,
  name: demoCustomerSchema.shape.name,
  email: demoCustomerSchema.shape.email,
  addressCountry: country.nullable(),
});
const records = z
  .strictObject({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    orders: z.array(order).max(MAX_DEMO_ORDERS),
    customers: z.array(customer).max(MAX_DEMO_CUSTOMERS),
  })
  .refine(
    (value) =>
      new Set(value.orders.map((o) => o.id)).size === value.orders.length &&
      new Set(value.customers.map((c) => c.id)).size === value.customers.length &&
      new Set(value.customers.map((c) => c.email)).size === value.customers.length &&
      value.orders.every(
        (o) => o.customerId === null || value.customers.some((c) => c.id === o.customerId),
      ),
  );
export type ShopTestRecords = { revision: number; orders: DemoOrder[]; customers: DemoCustomer[] };
export function emptyShopTestRecords(): ShopTestRecords {
  return { revision: 0, orders: [], customers: [] };
}
export function parseShopTestRecords(value: unknown): ShopTestRecords {
  return records.parse(value);
}
const mutation = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("order"), order }),
  z.strictObject({ type: z.literal("shipment"), id: orderId, supplier, status: deliveryStatus }),
  z.strictObject({ type: z.literal("status"), id: orderId, state }),
  z.strictObject({ type: z.literal("remove"), id: orderId }),
  z.strictObject({ type: z.literal("customer"), customer }),
  z.strictObject({ type: z.literal("address"), id: uuid, country: country.nullable() }),
  z.strictObject({ type: z.literal("clear") }),
]);
export type ShopTestMutation = z.infer<typeof mutation>;
export function applyShopTestMutation(current: ShopTestRecords, input: unknown): ShopTestRecords {
  const change = mutation.parse(input);
  let orders = current.orders;
  let customers = current.customers;
  switch (change.type) {
    case "clear":
      orders = [];
      customers = [];
      break;
    case "order":
      if (
        change.order.dispatches !== undefined ||
        change.order.state !== "new" ||
        orders.some((o) => o.id === change.order.id)
      )
        throw Error("Neplatná nová testovacia objednávka.");
      orders = [{ ...change.order }, ...orders];
      break;
    case "status": {
      const updated = updateDemoOrder(orders, change.id, change.state);
      if (!updated.some((o, i) => o !== orders[i]))
        throw Error("Tento stav objednávky už nie je možné zmeniť.");
      orders = updated;
      break;
    }
    case "shipment": {
      const order = orders.find((o) => o.id === change.id);
      const shipment =
        order && demoShipments(order).find((group) => group.supplier === change.supplier);
      if (!shipment?.next.includes(change.status))
        throw Error("Tento krok zásielky nie je povolený.");
      const event = {
        supplier: change.supplier,
        status: change.status,
        at: new Date().toISOString(),
      };
      orders = orders.map((o) =>
        o.id === change.id ? { ...o, dispatches: [...(o.dispatches ?? []), event] } : o,
      );
      break;
    }
    case "remove":
      if (!orders.some((o) => o.id === change.id)) throw Error("Testovacia objednávka neexistuje.");
      orders = orders.filter((o) => o.id !== change.id);
      break;
    case "customer":
      if (change.customer.addressCountry !== null) throw Error("Neplatné nové testovacie konto.");
      customers = [...customers, change.customer];
      break;
    case "address":
      if (!customers.some((c) => c.id === change.id)) throw Error("Testovacie konto neexistuje.");
      customers = customers.map((c) =>
        c.id === change.id ? { ...c, addressCountry: change.country } : c,
      );
      break;
  }
  return parseShopTestRecords({ revision: current.revision + 1, orders, customers });
}
