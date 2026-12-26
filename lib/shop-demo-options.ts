import type { ShopShippingSettings } from "./private-shop-shipping.ts";

export const paymentMethods = ["Karta", "Bankový prevod", "Dobierka"] as const;
export type DemoPayment = (typeof paymentMethods)[number];

// These example tariffs are for a private simulation only. Do not mix them with a
// configured price list or use them when a configured list could not be read.
export const sampleDelivery: ShopShippingSettings = {
  revision: 0,
  methods: (["SK", "CZ"] as const).flatMap((country) => [
    {
      country,
      id: "demo-courier-" + country,
      title: "Kuriér na adresu · demo",
      priceCents: country === "SK" ? 390 : 590,
      freeFromCents: 7000,
      enabled: true,
      position: 0,
    },
    {
      country,
      id: "demo-express-" + country,
      title: "Expresný kuriér · demo",
      priceCents: country === "SK" ? 590 : 790,
      freeFromCents: null,
      enabled: true,
      position: 1,
    },
  ]),
};
