// Textové šablóny e-mailov e-shopu Psipedia — len príprava v admine.
// Nič sa odtiaľto neodosiela; náhľad používa ukážkové údaje a miesta na
// doplnenie údajov predajcu sú označené [DOPLNIŤ: ...]. Ostré odosielanie
// až po živnosti, platbách a právnej kontrole podmienok.

export type ShopEmailTemplateId = "order-confirmation" | "order-shipped" | "order-return";

export type ShopEmailSampleItem = {
  name: string;
  variant: string;
  quantity: number;
  priceCents: number;
};

export type ShopEmailSample = {
  customerName: string;
  orderNumber: string;
  items: ShopEmailSampleItem[];
  shippingCents: number;
  discountCents: number;
  trackingUrl: string;
  returnDeadline: string;
};

export const SHOP_EMAIL_SAMPLE: ShopEmailSample = {
  customerName: "Jana Ukážková",
  orderNumber: "UKAZKA-0001",
  items: [
    {
      name: "Tričko „Jazvečík“",
      variant: "Veľkosť M, meno psa: REX",
      quantity: 1,
      priceCents: 2490,
    },
    {
      name: "Hrnček „Môj parťák“",
      variant: "Bez personalizácie",
      quantity: 1,
      priceCents: 1490,
    },
  ],
  shippingCents: 499,
  discountCents: 0,
  trackingUrl: "https://psipedia.sk/obchod (ukážkový odkaz)",
  returnDeadline: "[DOPLNIŤ: lehota na vrátenie podľa podmienok]",
};

export function formatEmailEur(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

export function sampleOrderTotalCents(sample: ShopEmailSample): number {
  const itemsTotal = sample.items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
  return itemsTotal + sample.shippingCents - sample.discountCents;
}

function itemsLines(sample: ShopEmailSample): string[] {
  return sample.items.map(
    (item) =>
      `- ${item.name} (${item.variant}) × ${item.quantity} — ${formatEmailEur(item.priceCents * item.quantity)}`,
  );
}

function totalsLines(sample: ShopEmailSample): string[] {
  const lines = itemsLines(sample);
  if (sample.discountCents > 0) {
    lines.push(`Zľava: −${formatEmailEur(sample.discountCents)}`);
  }
  lines.push(`Doprava: ${formatEmailEur(sample.shippingCents)}`);
  lines.push(`Celkom: ${formatEmailEur(sampleOrderTotalCents(sample))}`);
  return lines;
}

const SELLER_PLACEHOLDERS = [
  "Predajca: [DOPLNIŤ: obchodné meno a sídlo]",
  "IČO: [DOPLNIŤ] · Kontakt: [DOPLNIŤ: e-mail a telefón]",
];

export type ShopEmailTemplate = {
  id: ShopEmailTemplateId;
  title: string;
  subject: (sample: ShopEmailSample) => string;
  body: (sample: ShopEmailSample) => string;
};

export const SHOP_EMAIL_TEMPLATES: ShopEmailTemplate[] = [
  {
    id: "order-confirmation",
    title: "Potvrdenie objednávky",
    subject: (sample) => `Psipedia.sk — potvrdenie objednávky ${sample.orderNumber}`,
    body: (sample) =>
      [
        `Dobrý deň, ${sample.customerName},`,
        "",
        `ďakujeme za objednávku ${sample.orderNumber} v obchode Psipedia.sk.`,
        "Produkty sa vyrábajú na objednávku u našich výrobných partnerov, preto",
        "sa termín doručenia riadi výrobou a dopravou.",
        "",
        "Objednané položky:",
        ...totalsLines(sample),
        "",
        "Platba: [DOPLNIŤ: spôsob platby a stav úhrady]",
        "Doručenie: [DOPLNIŤ: spôsob a predpokladaný termín]",
        "",
        "Ak niečo v objednávke nesedí, odpíšte na tento e-mail.",
        "",
        ...SELLER_PLACEHOLDERS,
      ].join("\n"),
  },
  {
    id: "order-shipped",
    title: "Odoslanie zásielky",
    subject: (sample) => `Psipedia.sk — objednávka ${sample.orderNumber} bola odoslaná`,
    body: (sample) =>
      [
        `Dobrý deň, ${sample.customerName},`,
        "",
        `vaša objednávka ${sample.orderNumber} bola odoslaná.`,
        "",
        "Odoslané položky:",
        ...itemsLines(sample),
        "",
        `Sledovanie zásielky: ${sample.trackingUrl}`,
        "Dopravca: [DOPLNIŤ: názov dopravcu]",
        "",
        "Ak zásielka nedorazí v očakávanom termíne, ozvite sa nám.",
        "",
        ...SELLER_PLACEHOLDERS,
      ].join("\n"),
  },
  {
    id: "order-return",
    title: "Vrátenie tovaru",
    subject: (sample) => `Psipedia.sk — vrátenie tovaru k objednávke ${sample.orderNumber}`,
    body: (sample) =>
      [
        `Dobrý deň, ${sample.customerName},`,
        "",
        `k objednávke ${sample.orderNumber} sme prijali vašu žiadosť o vrátenie.`,
        "",
        "Vracané položky:",
        ...itemsLines(sample),
        "",
        `Lehota a podmienky vrátenia: ${sample.returnDeadline}`,
        "Postup: [DOPLNIŤ: adresa a spôsob vrátenia]",
        "Vrátenie platby: [DOPLNIŤ: spôsob a termín vrátenia peňazí]",
        "",
        "Upozornenie: produkty vyrobené na mieru podľa vášho želania môžu mať",
        "osobitné podmienky vrátenia podľa obchodných podmienok.",
        "",
        ...SELLER_PLACEHOLDERS,
      ].join("\n"),
  },
];

export function renderShopEmailPreview(template: ShopEmailTemplate, sample: ShopEmailSample) {
  return {
    subject: template.subject(sample),
    body: template.body(sample),
  };
}
