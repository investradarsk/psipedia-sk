import { z } from "zod";

/** Only for the private Admin demo. No payment, address lookup, or order is made. */
export const CHECKOUT_COUNTRIES = ["SK", "CZ"] as const;
export type CheckoutCountry = (typeof CHECKOUT_COUNTRIES)[number];

export function checkoutCountryLabel(country: CheckoutCountry) {
  return country === "CZ" ? "Česko" : "Slovensko";
}

const requiredText = (message: string, maximum = 120) =>
  z.string().trim().min(2, message).max(maximum, `Najviac ${maximum} znakov.`);
const country = z.enum(CHECKOUT_COUNTRIES, { error: "Vyberte krajinu." });
const postcode = z
  .string()
  .trim()
  .regex(/^\d{3} ?\d{2}$/, "PSČ má mať päť číslic (napr. 123 45).");
const phone = z
  .string()
  .trim()
  .min(7, "Zadajte telefónne číslo.")
  .max(25, "Telefón je príliš dlhý.")
  .refine(
    (value) =>
      /^\+?[\d ()-]+$/.test(value) &&
      value.replace(/\D/g, "").length >= 7 &&
      value.replace(/\D/g, "").length <= 15,
    "Použite 7 až 15 číslic. Môžete pridať medzery, predvoľbu alebo pomlčku.",
  );
const addressSchema = z.strictObject({
  name: requiredText("Zadajte meno a priezvisko."),
  street: requiredText("Zadajte ulicu a číslo domu."),
  city: requiredText("Zadajte mesto alebo obec.", 80),
  postalCode: postcode,
  country,
});

type Address = z.infer<typeof addressSchema>;
const normaliseAddress = (address: Address): Address => ({
  ...address,
  postalCode: address.postalCode.replace(/ /g, "").replace(/^(\d{3})(\d{2})$/, "$1 $2"),
});

/** Keep input flat so nested conditional billing errors can map to accessible fields. */
export const checkoutSchema = z
  .strictObject({
    contactName: requiredText("Zadajte meno a priezvisko."),
    email: z
      .string()
      .trim()
      .max(254, "E-mail je príliš dlhý.")
      .pipe(z.email({ error: "Zadajte platný e-mail." })),
    phone,
    street: requiredText("Zadajte ulicu a číslo domu."),
    city: requiredText("Zadajte mesto alebo obec.", 80),
    postalCode: postcode,
    country,
    separateBilling: z.boolean(),
    billingName: z.string(),
    billingStreet: z.string(),
    billingCity: z.string(),
    billingPostalCode: z.string(),
    billingCountry: country,
    demoAcknowledged: z.boolean().refine(Boolean, "Potvrďte, že používate iba fiktívne údaje."),
  })
  .superRefine((value, context) => {
    if (!value.separateBilling) return;
    const billing = addressSchema.safeParse({
      name: value.billingName,
      street: value.billingStreet,
      city: value.billingCity,
      postalCode: value.billingPostalCode,
      country: value.billingCountry,
    });
    const fieldMap = {
      name: "billingName",
      street: "billingStreet",
      city: "billingCity",
      postalCode: "billingPostalCode",
      country: "billingCountry",
    } as const;
    if (!billing.success) {
      for (const issue of billing.error.issues) {
        const field = fieldMap[issue.path[0] as keyof typeof fieldMap];
        if (field) context.addIssue({ code: "custom", path: [field], message: issue.message });
      }
    }
  })
  .transform((value) => {
    const delivery = normaliseAddress({
      name: value.contactName,
      street: value.street,
      city: value.city,
      postalCode: value.postalCode,
      country: value.country,
    });
    const billing = value.separateBilling
      ? normaliseAddress({
          name: value.billingName.trim(),
          street: value.billingStreet.trim(),
          city: value.billingCity.trim(),
          postalCode: value.billingPostalCode.trim(),
          country: value.billingCountry,
        })
      : { ...delivery };
    return {
      contact: { name: value.contactName, email: value.email, phone: value.phone },
      delivery,
      billing,
      separateBilling: value.separateBilling,
    };
  });

export type CheckoutFormValues = z.input<typeof checkoutSchema>;
export type CheckoutDetails = z.output<typeof checkoutSchema>;

export function checkoutFormValues(initial?: CheckoutDetails | null): CheckoutFormValues {
  return {
    contactName: initial?.contact.name ?? "",
    email: initial?.contact.email ?? "",
    phone: initial?.contact.phone ?? "",
    street: initial?.delivery.street ?? "",
    city: initial?.delivery.city ?? "",
    postalCode: initial?.delivery.postalCode ?? "",
    country: initial?.delivery.country ?? "SK",
    separateBilling: initial?.separateBilling ?? false,
    billingName: initial?.separateBilling ? initial.billing.name : "",
    billingStreet: initial?.separateBilling ? initial.billing.street : "",
    billingCity: initial?.separateBilling ? initial.billing.city : "",
    billingPostalCode: initial?.separateBilling ? initial.billing.postalCode : "",
    billingCountry: initial?.separateBilling
      ? initial.billing.country
      : (initial?.delivery.country ?? "SK"),
    demoAcknowledged: false,
  };
}

/** Deliberately fictitious examples, not customer data or a real delivery destination. */
export function exampleCheckoutValues(): CheckoutFormValues {
  return {
    ...checkoutFormValues(),
    contactName: "Testovací Zákazník",
    email: "objednavka@example.invalid",
    phone: "+421 000 000 000",
    street: "Ukážková ulica 1",
    city: "Testovacie mesto",
    postalCode: "123 45",
  };
}
