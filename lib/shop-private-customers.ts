import { z } from "zod";
import type { DemoOrder } from "./shop-private-orders";
import type { CheckoutCountry, CheckoutDetails } from "./shop-private-checkout";

export const MAX_DEMO_CUSTOMERS = 10;
export type DemoCustomer = {
  id: string;
  name: string;
  email: string;
  addressCountry: CheckoutCountry | null;
};
export const demoCustomerSchema = z.strictObject({
  name: z.string().trim().min(2, "Zadaj fiktívne meno.").max(60, "Najviac 60 znakov."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(120)
    .pipe(z.email({ error: "Zadaj platný testovací e-mail." }))
    .refine(
      (email) => email.endsWith("@example.invalid"),
      "Použi len testovaciu adresu @example.invalid.",
    ),
});
export type DemoCustomerInput = z.input<typeof demoCustomerSchema>;

export function createDemoCustomer(
  existing: readonly DemoCustomer[],
  input: unknown,
  id: string,
): DemoCustomer | null {
  const validated = demoCustomerSchema.safeParse(input);
  if (
    !id ||
    !validated.success ||
    existing.length >= MAX_DEMO_CUSTOMERS ||
    existing.some((customer) => customer.id === id || customer.email === validated.data.email)
  )
    return null;
  return { id, ...validated.data, addressCountry: null };
}

/** Not an authorization mechanism. Only isolates synthetic previews in the current page. */
export function demoCustomerOrders(
  orders: readonly DemoOrder[],
  customer: DemoCustomer | null,
): DemoOrder[] {
  return customer ? orders.filter((order) => order.customerId === customer.id) : [];
}

/** Pre-fill an intentionally fictitious address, never store the address submitted at checkout. */
export function demoCustomerCheckout(customer: DemoCustomer | null): CheckoutDetails | null {
  if (!customer?.addressCountry) return null;
  const delivery = {
    name: customer.name,
    street: "Ukážková ulica 1",
    city: "Testovacie mesto",
    postalCode: "123 45",
    country: customer.addressCountry,
  };
  return {
    contact: { name: customer.name, email: customer.email, phone: "+421 000 000 000" },
    delivery,
    billing: { ...delivery },
    separateBilling: false,
  };
}
