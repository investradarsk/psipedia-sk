// Návrh analytiky e-shopu Psipedia — len príprava v admine.
// Meranie zatiaľ nie je zapnuté a nič sa neodosiela tretím stranám.
// Udalosti nesú len agregovateľné údaje o produkte, nikdy osobné údaje
// zákazníka (meno, e-mail, adresa, telefón, IP, presný čas ani meno psa
// z personalizácie). Zapnutie až po spustení predaja a kontrole GDPR/cookies.

export type ShopAnalyticsEventId =
  | "view_catalog"
  | "view_product"
  | "add_to_cart"
  | "begin_checkout"
  | "use_coupon"
  | "purchase";

export type ShopAnalyticsEvent = {
  id: ShopAnalyticsEventId;
  title: string;
  when: string;
  fields: string[];
  status: "pripravené" | "až po spustení predaja";
};

export const SHOP_ANALYTICS_EVENTS: ShopAnalyticsEvent[] = [
  {
    id: "view_catalog",
    title: "Zobrazenie katalógu",
    when: "Otvorenie /obchod alebo filtra kategórie",
    fields: ["kategória", "deň"],
    status: "pripravené",
  },
  {
    id: "view_product",
    title: "Zobrazenie produktu",
    when: "Otvorenie detailu produktu",
    fields: ["slug produktu", "kategória", "dodávateľ (Printify/Printful)", "deň"],
    status: "pripravené",
  },
  {
    id: "add_to_cart",
    title: "Pridanie do košíka",
    when: "Pridanie variantu do košíka",
    fields: ["slug produktu", "kategória", "dodávateľ", "počet kusov", "predajná cena", "deň"],
    status: "pripravené",
  },
  {
    id: "begin_checkout",
    title: "Začatie pokladne",
    when: "Otvorenie pokladne z košíka",
    fields: ["počet položiek", "medzisúčet", "krajina doručenia (SK/CZ)", "deň"],
    status: "pripravené",
  },
  {
    id: "use_coupon",
    title: "Použitie kupónu",
    when: "Uplatnenie kupónu v pokladni",
    fields: ["kód kupónu", "výška zľavy", "deň"],
    status: "pripravené",
  },
  {
    id: "purchase",
    title: "Dokončená objednávka",
    when: "Potvrdená platba (Stripe)",
    fields: ["počet položiek", "celková suma", "krajina doručenia (SK/CZ)", "deň"],
    status: "až po spustení predaja",
  },
];

// Polia, ktoré sa do analytiky nikdy nesmú dostať.
export const SHOP_ANALYTICS_FORBIDDEN_FIELDS = [
  "meno a priezvisko",
  "e-mail",
  "telefón",
  "adresa a PSČ",
  "meno psa z personalizácie",
  "IP adresa",
  "presný čas udalosti",
  "číslo objednávky",
  "platobné údaje",
] as const;

const ALLOWED_PAYLOAD_KEYS = new Set([
  "productSlug",
  "category",
  "supplier",
  "quantity",
  "priceCents",
  "itemCount",
  "subtotalCents",
  "totalCents",
  "discountCents",
  "couponCode",
  "country",
  "day",
]);

export type ShopAnalyticsPayload = Record<string, string | number>;

// Prepustí len povolené kľúče; všetko ostatné (osobné údaje) zahodí.
export function sanitizeShopAnalyticsPayload(
  payload: Record<string, unknown>,
): ShopAnalyticsPayload {
  const clean: ShopAnalyticsPayload = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!ALLOWED_PAYLOAD_KEYS.has(key)) continue;
    if (typeof value === "string" || typeof value === "number") clean[key] = value;
  }
  return clean;
}

export type ShopAnalyticsSampleRow = {
  label: string;
  count: number;
};

// Ukážkové čísla na náhľad panelu — nie sú to skutočné dáta.
export const SHOP_ANALYTICS_SAMPLE: ShopAnalyticsSampleRow[] = [
  { label: "Zobrazenia katalógu", count: 1240 },
  { label: "Zobrazenia produktov", count: 860 },
  { label: "Pridania do košíka", count: 132 },
  { label: "Začaté pokladne", count: 74 },
  { label: "Použité kupóny", count: 18 },
];

export function funnelStepPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round((current / previous) * 1000) / 10;
}

export function formatSamplePercent(value: number | null): string {
  if (value === null) return "—";
  return `${value.toFixed(1).replace(".", ",")} %`;
}

export type ShopAnalyticsBuiltEvent = {
  id: ShopAnalyticsEventId;
  payload: ShopAnalyticsPayload;
};

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const COUPON_PATTERN = /^[A-Z0-9-]{2,32}$/;

/**
 * Strict value validation on top of the key allowlist: even an allowed key
 * is dropped when its value could carry personal data (free text, e-mail,
 * precise timestamps) or is out of range.
 */
export function sanitizeShopAnalyticsValues(
  payload: Record<string, unknown>,
): ShopAnalyticsPayload {
  const clean = sanitizeShopAnalyticsPayload(payload);
  const out: ShopAnalyticsPayload = {};
  for (const [key, value] of Object.entries(clean)) {
    if (key === "productSlug" && typeof value === "string" && SLUG_PATTERN.test(value)) {
      out[key] = value;
    } else if (key === "day" && typeof value === "string" && DAY_PATTERN.test(value)) {
      out[key] = value;
    } else if (key === "country" && (value === "SK" || value === "CZ")) {
      out[key] = value;
    } else if (key === "supplier" && (value === "printify" || value === "printful")) {
      out[key] = value;
    } else if (key === "couponCode" && typeof value === "string" && COUPON_PATTERN.test(value)) {
      out[key] = value;
    } else if (
      key === "category" &&
      typeof value === "string" &&
      value.length <= 60 &&
      !value.includes("@")
    ) {
      out[key] = value;
    } else if (
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value <= 10_000_000
    ) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Build one analytics event. Returns null without analytics consent and
 * for the purchase event before the sale launches, so nothing is measured
 * or sent until both conditions are met.
 */
export function buildShopAnalyticsEvent(input: {
  id: ShopAnalyticsEventId;
  payload: Record<string, unknown>;
  analyticsConsent: boolean;
  saleLaunched?: boolean;
}): ShopAnalyticsBuiltEvent | null {
  if (!input.analyticsConsent) return null;
  if (input.id === "purchase" && !input.saleLaunched) return null;
  if (!SHOP_ANALYTICS_EVENTS.some((event) => event.id === input.id)) return null;
  return { id: input.id, payload: sanitizeShopAnalyticsValues(input.payload) };
}

/** Aggregate built events into per-day, per-event counts (no identifiers). */
export function aggregateShopAnalyticsEvents(
  events: readonly ShopAnalyticsBuiltEvent[],
): { day: string; id: ShopAnalyticsEventId; count: number }[] {
  const counts = new Map<string, { day: string; id: ShopAnalyticsEventId; count: number }>();
  for (const event of events) {
    const day = typeof event.payload.day === "string" ? event.payload.day : "";
    if (!DAY_PATTERN.test(day)) continue;
    const key = `${day}:${event.id}`;
    const row = counts.get(key) ?? { day, id: event.id, count: 0 };
    row.count += 1;
    counts.set(key, row);
  }
  return [...counts.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id),
  );
}
