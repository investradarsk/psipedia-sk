/**
 * Životný cyklus objednávky a idempotentné udalosti dodávateľov — návrh.
 *
 * Čistá logika bez volaní API a bez ukladania: platba, objednávka a
 * výroba/doručenie u Printify/Printful sú tri oddelené stavové modely,
 * lebo jedna objednávka môže mať viac zásielok (napr. časť od Printify
 * a časť od Printful) a platba môže byť vrátená nezávisle od výroby.
 * Skutočné spracovanie webhookov, ukladanie a platby vzniknú až po
 * spustení predaja (predajca, živnosť, Stripe) a napojení tokenov.
 */

export type ShopProvider = "printify" | "printful";

export type PaymentStatus = "unpaid" | "paid" | "refunded" | "failed";
export type OrderStatus = "draft" | "placed" | "cancelled" | "completed";
export type FulfillmentStatus =
  | "not_sent"
  | "sent_to_provider"
  | "in_production"
  | "shipped"
  | "delivered"
  | "problem";

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Nezaplatená",
  paid: "Zaplatená",
  refunded: "Platba vrátená",
  failed: "Platba zlyhala",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  draft: "Koncept",
  placed: "Zadaná",
  cancelled: "Zrušená",
  completed: "Dokončená",
};

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  not_sent: "Neodoslaná dodávateľovi",
  sent_to_provider: "Odoslaná dodávateľovi",
  in_production: "Vo výrobe",
  shipped: "Odoslaná zákazníkovi",
  delivered: "Doručená",
  problem: "Problém",
};

/**
 * Povolené prechody. Chýbajúci prechod znamená zákaz: stav sa nedá
 * preskočiť (shipped pred in_production, delivered pred shipped) ani
 * vrátiť späť. Vrátenie platby je možné len po zaplatení.
 */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  unpaid: ["paid", "failed"],
  paid: ["refunded"],
  refunded: [],
  failed: ["unpaid"],
};

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ["placed", "cancelled"],
  placed: ["cancelled", "completed"],
  cancelled: [],
  completed: [],
};

export const FULFILLMENT_TRANSITIONS: Record<FulfillmentStatus, readonly FulfillmentStatus[]> = {
  not_sent: ["sent_to_provider"],
  sent_to_provider: ["in_production", "problem"],
  in_production: ["shipped", "problem"],
  shipped: ["delivered", "problem"],
  delivered: [],
  problem: ["in_production", "shipped"],
};

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function canTransitionFulfillment(from: FulfillmentStatus, to: FulfillmentStatus): boolean {
  return FULFILLMENT_TRANSITIONS[from].includes(to);
}

export type ShopShipment = {
  id: string;
  provider: ShopProvider;
  status: FulfillmentStatus;
};

export type ShopOrderLifecycle = {
  orderId: string;
  payment: PaymentStatus;
  order: OrderStatus;
  shipments: readonly ShopShipment[];
  /** Kľúče už spracovaných udalostí dodávateľov: `${provider}:${providerEventId}`. */
  processedEventKeys: readonly string[];
};

export type TransitionResult =
  | { result: "applied"; lifecycle: ShopOrderLifecycle }
  | { result: "rejected"; reason: string; lifecycle: ShopOrderLifecycle };

function rejected(lifecycle: ShopOrderLifecycle, reason: string): TransitionResult {
  return { result: "rejected", reason, lifecycle };
}

export function applyPaymentTransition(
  lifecycle: ShopOrderLifecycle,
  to: PaymentStatus,
): TransitionResult {
  if (!canTransitionPayment(lifecycle.payment, to)) {
    return rejected(
      lifecycle,
      `Platbu nemožno previesť zo stavu ${lifecycle.payment} do stavu ${to}.`,
    );
  }
  return { result: "applied", lifecycle: { ...lifecycle, payment: to } };
}

/**
 * Prechody objednávky majú navyše podmienky naprieč stavmi: zadať sa dá
 * len zaplatená objednávka, zrušiť len pred začiatkom výroby ktorejkoľvek
 * zásielky a dokončiť len keď sú všetky zásielky doručené.
 */
export function applyOrderTransition(
  lifecycle: ShopOrderLifecycle,
  to: OrderStatus,
): TransitionResult {
  if (!canTransitionOrder(lifecycle.order, to)) {
    return rejected(
      lifecycle,
      `Objednávku nemožno previesť zo stavu ${lifecycle.order} do stavu ${to}.`,
    );
  }
  if (to === "placed" && lifecycle.payment !== "paid") {
    return rejected(lifecycle, "Objednávku možno zadať až po zaplatení.");
  }
  if (to === "cancelled") {
    const inProduction = lifecycle.shipments.some(
      (shipment) =>
        shipment.status === "in_production" ||
        shipment.status === "shipped" ||
        shipment.status === "delivered" ||
        shipment.status === "problem",
    );
    if (inProduction) {
      return rejected(
        lifecycle,
        "Objednávku nemožno zrušiť po začiatku výroby; rieši sa reklamáciou alebo vrátením.",
      );
    }
  }
  if (to === "completed") {
    const allDelivered =
      lifecycle.shipments.length > 0 &&
      lifecycle.shipments.every((shipment) => shipment.status === "delivered");
    if (!allDelivered) {
      return rejected(lifecycle, "Objednávku možno dokončiť až po doručení všetkých zásielok.");
    }
  }
  return { result: "applied", lifecycle: { ...lifecycle, order: to } };
}

/** Udalosť od dodávateľa (webhook Printify/Printful) — návrh tvaru. */
export type ProviderEvent = {
  provider: ShopProvider;
  /** Jedinečné ID udalosti u dodávateľa; základ idempotencie. */
  providerEventId: string;
  orderId: string;
  shipmentId: string;
  /** Cieľový stav výroby/doručenia, ktorý udalosť oznamuje. */
  type: Exclude<FulfillmentStatus, "not_sent">;
};

export type ProviderEventResult =
  | { result: "applied"; lifecycle: ShopOrderLifecycle }
  | { result: "duplicate"; lifecycle: ShopOrderLifecycle }
  | { result: "rejected"; reason: string; lifecycle: ShopOrderLifecycle };

/**
 * Idempotentné spracovanie udalosti dodávateľa:
 * - tá istá udalosť (provider + providerEventId) druhýkrát je no-op
 *   a vráti "duplicate", stav sa nemení;
 * - udalosť pre inú objednávku, neznámu zásielku alebo iného dodávateľa,
 *   než ku ktorému zásielka patrí, sa odmietne;
 * - udalosť mimo poradia (preskočenie alebo návrat stavu späť) sa
 *   odmietne a neoznačí ako spracovaná, takže po dorazení chýbajúcej
 *   udalosti ju možno spracovať znova.
 */
export function applyProviderEvent(
  lifecycle: ShopOrderLifecycle,
  event: ProviderEvent,
): ProviderEventResult {
  if (event.orderId !== lifecycle.orderId) {
    return {
      result: "rejected",
      reason: "Udalosť patrí inej objednávke.",
      lifecycle,
    };
  }
  const shipment = lifecycle.shipments.find((item) => item.id === event.shipmentId);
  if (!shipment) {
    return {
      result: "rejected",
      reason: "Udalosť patrí neznámej zásielke tejto objednávky.",
      lifecycle,
    };
  }
  if (shipment.provider !== event.provider) {
    return {
      result: "rejected",
      reason: "Udalosť je od iného dodávateľa, než ku ktorému zásielka patrí.",
      lifecycle,
    };
  }
  const eventKey = `${event.provider}:${event.providerEventId}`;
  if (lifecycle.processedEventKeys.includes(eventKey)) {
    return { result: "duplicate", lifecycle };
  }
  if (lifecycle.order !== "placed") {
    return {
      result: "rejected",
      reason: "Udalosti dodávateľa sa spracúvajú len pre zadanú objednávku.",
      lifecycle,
    };
  }
  if (!canTransitionFulfillment(shipment.status, event.type)) {
    return {
      result: "rejected",
      reason: `Zásielku nemožno previesť zo stavu ${shipment.status} do stavu ${event.type}.`,
      lifecycle,
    };
  }
  return {
    result: "applied",
    lifecycle: {
      ...lifecycle,
      shipments: lifecycle.shipments.map((item) =>
        item.id === shipment.id ? { ...item, status: event.type } : item,
      ),
      processedEventKeys: [...lifecycle.processedEventKeys, eventKey],
    },
  };
}

export const ORDER_LIFECYCLE_RULES: readonly string[] = [
  "Platba, objednávka a výroba/doručenie sú oddelené stavy: zaplatená objednávka ešte nemusí byť vo výrobe a jedna objednávka môže mať zásielku od Printify aj od Printful v rôznych stavoch.",
  "Stav sa nedá preskočiť ani vrátiť späť: odoslaná zásielka musí najprv prejsť výrobou a doručená najprv odoslaním.",
  "Zrušiť možno len pred začiatkom výroby; potom sa vec rieši reklamáciou alebo vrátením tovaru, nie zrušením.",
  "Vrátiť platbu možno len po zaplatení; objednávka sa zadáva dodávateľom až po zaplatení.",
  "Duplicitná udalosť dodávateľa (rovnaký dodávateľ a ID udalosti) nič nezmení — spracovanie je idempotentné, takže opakované doručenie webhooku je bezpečné.",
  "Udalosť pre inú objednávku alebo iného dodávateľa sa odmietne; udalosť mimo poradia sa neoznačí ako spracovaná a môže sa spracovať po dorazení chýbajúcej.",
];

/** Len ukážka pre admin panel; skutočné objednávky zatiaľ neexistujú. */
export const SAMPLE_ORDER_LIFECYCLE: ShopOrderLifecycle = {
  orderId: "UKAZKA-OBJEDNAVKA-1",
  payment: "paid",
  order: "placed",
  shipments: [
    { id: "UKAZKA-ZASIELKA-PRINTIFY", provider: "printify", status: "in_production" },
    { id: "UKAZKA-ZASIELKA-PRINTFUL", provider: "printful", status: "shipped" },
  ],
  processedEventKeys: ["printful:UKAZKA-UDALOST-ODOSLANE"],
};

/** Ukážková udalosť, ktorá už bola spracovaná — druhé spracovanie je no-op. */
export const SAMPLE_DUPLICATE_EVENT: ProviderEvent = {
  provider: "printful",
  providerEventId: "UKAZKA-UDALOST-ODOSLANE",
  orderId: "UKAZKA-OBJEDNAVKA-1",
  shipmentId: "UKAZKA-ZASIELKA-PRINTFUL",
  type: "shipped",
};
