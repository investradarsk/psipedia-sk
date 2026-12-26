import {
  FULFILLMENT_TRANSITIONS,
  FULFILLMENT_STATUS_LABELS,
  type FulfillmentStatus,
} from "./shop-order-lifecycle.ts";
import type { DemoPayment } from "./shop-demo-options.ts";
import type { ShopCartLine } from "./shop-private-cart";
import type { ShopShippingCountry, ShopShippingQuote } from "./private-shop-shipping";
import { evaluateDemoCoupon } from "./shop-private-coupons.ts";

// A deliberately temporary admin-only record. Never include contact or address data.
export const MAX_DEMO_ORDERS = 30;
export const DEMO_ORDER_STATES = ["new", "artwork", "ready", "cancelled"] as const;
export type DemoOrderState = (typeof DEMO_ORDER_STATES)[number];
export const DEMO_ORDER_LABELS: Record<DemoOrderState, string> = {
  new: "Nová",
  artwork: "Kontrola grafiky",
  ready: "Pripravená na test výroby",
  cancelled: "Zrušená (test)",
};
export type DemoOrderLine = Pick<
  ShopCartLine,
  | "id"
  | "productId"
  | "supplier"
  | "title"
  | "variant"
  | "variantKey"
  | "owner"
  | "dog"
  | "cents"
  | "quantity"
>;
export type DemoDispatch = {
  supplier: DemoOrderLine["supplier"];
  status: FulfillmentStatus;
  at: string;
};
export type DemoOrder = {
  dispatches?: DemoDispatch[];
  payment?: DemoPayment;
  id: string;
  createdAt: string;
  state: DemoOrderState;
  customerId: string | null;
  country: ShopShippingCountry;
  shippingName: string | null;
  couponCode: string | null;
  discountCents: number;
  subtotalCents: number;
  shippingCents: number | null;
  totalCents: number | null;
  lines: DemoOrderLine[];
};
const money = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function createDemoOrder(input: {
  id: string;
  createdAt: string;
  lines: readonly ShopCartLine[];
  country: ShopShippingCountry;
  shippingName: string | null;
  quote: ShopShippingQuote | null;
  coupon?: { code: string; discountCents: number } | null;
}): DemoOrder | null {
  if (
    !input.id ||
    !input.lines.length ||
    input.lines.length > 100 ||
    !Number.isFinite(Date.parse(input.createdAt)) ||
    !["SK", "CZ"].includes(input.country)
  )
    return null;
  const lines = input.lines.map(
    ({ id, productId, supplier, title, variant, variantKey, owner, dog, cents, quantity }) => ({
      id,
      productId,
      supplier,
      title,
      variant,
      variantKey,
      owner,
      dog,
      cents,
      quantity,
    }),
  );
  if (
    new Set(lines.map((line) => line.id)).size !== lines.length ||
    lines.some(
      (line) =>
        !line.productId ||
        !["Printify", "Printful"].includes(line.supplier) ||
        !line.variantKey ||
        !line.dog.trim() ||
        !money(line.cents) ||
        line.cents < 1 ||
        !Number.isInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > 99,
    )
  )
    return null;
  const subtotalCents = lines.reduce((sum, line) => sum + line.cents * line.quantity, 0);
  if (!money(subtotalCents)) return null;
  // A demo coupon snapshot must recompute exactly; forged discounts are rejected.
  let couponCode: string | null = null;
  let discountCents = 0;
  if (input.coupon) {
    const evaluated = evaluateDemoCoupon(input.coupon.code, subtotalCents);
    if (!evaluated.ok || evaluated.discountCents !== input.coupon.discountCents) return null;
    couponCode = evaluated.coupon.code;
    discountCents = evaluated.discountCents;
  }
  const quote = input.quote;
  if (
    quote &&
    (quote.country !== input.country ||
      !money(quote.priceCents) ||
      !money(quote.totalCents) ||
      quote.totalCents !== subtotalCents - discountCents + quote.priceCents ||
      !input.shippingName)
  )
    return null;
  return {
    id: input.id,
    createdAt: input.createdAt,
    state: "new",
    customerId: null,
    country: input.country,
    shippingName: quote ? input.shippingName : null,
    couponCode,
    discountCents,
    subtotalCents,
    shippingCents: quote?.priceCents ?? null,
    totalCents: quote?.totalCents ?? null,
    lines,
  };
}

export function appendDemoOrder(orders: readonly DemoOrder[], order: DemoOrder): DemoOrder[] {
  if (orders.length >= MAX_DEMO_ORDERS || orders.some((existing) => existing.id === order.id))
    return [...orders];
  return [order, ...orders];
}
export function updateDemoOrder(
  orders: readonly DemoOrder[],
  id: string,
  state: DemoOrderState,
): DemoOrder[] {
  return orders.map((order) =>
    order.id === id && demoNextStates(order).includes(state) ? { ...order, state } : order,
  );
}
export function demoOrderGroups(order: DemoOrder) {
  return (["Printify", "Printful"] as const).flatMap((supplier) => {
    const lines = order.lines.filter((line) => line.supplier === supplier);
    return lines.length
      ? [{ supplier, lines, quantity: lines.reduce((sum, line) => sum + line.quantity, 0) }]
      : [];
  });
}

export function demoNextStates(order: DemoOrder): readonly DemoOrderState[] {
  if (order.dispatches?.length || order.state === "cancelled") return [];
  if (order.state === "new") return ["artwork", "ready", "cancelled"];
  if (order.state === "artwork") return ["ready", "cancelled"];
  return ["cancelled"];
}

export function demoShipments(order: DemoOrder) {
  return demoOrderGroups(order).map((group) => {
    const events = order.dispatches?.filter((e) => e.supplier === group.supplier) ?? [];
    const status: FulfillmentStatus = events.at(-1)?.status ?? "not_sent";
    const previous = events.at(-2)?.status;
    const next =
      order.state === "ready"
        ? FULFILLMENT_TRANSITIONS[status].filter((target) => {
            // Leave room to complete both parcels even after repeated incidents.
            if (target === "problem" && (order.dispatches?.length ?? 0) >= 54) return false;
            if (status !== "problem") return true;
            return target === (previous === "shipped" ? "shipped" : "in_production");
          })
        : [];
    return { ...group, events, status, next };
  });
}
export function demoOrderPhase(order: DemoOrder) {
  if (!order.dispatches?.length) return order.state;
  const shipments = demoShipments(order);
  if (shipments.some((item) => item.status === "problem")) return "issue";
  return shipments.every((item) => item.status === "delivered") ? "delivered" : "processing";
}
export function demoOrderSummary(order: DemoOrder) {
  if (!order.dispatches?.length) return DEMO_ORDER_LABELS[order.state];
  const shipments = demoShipments(order);
  if (shipments.some((item) => item.status === "problem")) return "Problém so zásielkou";
  if (shipments.every((item) => item.status === "delivered")) return "Doručená (test)";
  if (shipments.some((item) => item.status === "delivered")) return "Čiastočne doručená";
  if (shipments.every((item) => item.status === shipments[0].status))
    return FULFILLMENT_STATUS_LABELS[shipments[0].status];
  return "Rozdelená na zásielky";
}
