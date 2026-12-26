"use client";
import { CancelDemo } from "./admin-shop-checkout-form";
import { customerVariant } from "@/lib/shop-customer-labels";
import { useForm } from "react-hook-form";
import { useState } from "react";
import {
  demoCustomerOrders,
  demoCustomerSchema,
  MAX_DEMO_CUSTOMERS,
  type DemoCustomer,
  type DemoCustomerInput,
} from "@/lib/shop-private-customers";
import { DemoShipmentTracker } from "./shop-demo-shipment-tracker";
import { demoOrderSummary, type DemoOrder } from "@/lib/shop-private-orders";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import type { CheckoutCountry } from "@/lib/shop-private-checkout";
import styles from "./admin-shop-demo-account.module.css";

type Props = {
  onCancel: (id: string) => Promise<boolean>;
  customers: readonly DemoCustomer[];
  customer: DemoCustomer | null;
  orders: readonly DemoOrder[];
  onCreate: (input: DemoCustomerInput) => boolean | Promise<boolean>;
  persistent?: boolean;
  disabled?: boolean;
  storageError?: string;
  onSelect: (id: string | null) => void;
  onAddress: (country: CheckoutCountry | null) => void;
  onContinue: () => void;
};
const date = new Intl.DateTimeFormat("sk-SK", {
  dateStyle: "medium",
  timeZone: "Europe/Bratislava",
});
export function AdminShopDemoAccount({
  onCancel,
  customers,
  customer,
  orders,
  onCreate,
  onSelect,
  onAddress,
  onContinue,
  persistent = false,
  disabled = false,
  storageError = "",
}: Props) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    clearErrors,
    setError: fieldError,
    formState: { errors },
  } = useForm<DemoCustomerInput>({ defaultValues: { name: "", email: "" } });
  async function create(values: DemoCustomerInput) {
    setError("");
    clearErrors();
    const result = demoCustomerSchema.safeParse(values);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "email") fieldError(key, { message: issue.message });
      }
      return;
    }
    if (!(await onCreate(result.data))) {
      setError(
        "Toto testovacie konto už existuje alebo je dosiahnutý limit. Vyberte existujúce konto.",
      );
      return;
    }
    reset({ name: "", email: "" });
  }
  const own = demoCustomerOrders(orders, customer);
  return (
    <section className={styles.account} aria-label="Skúšobný zákaznícky účet">
      <p className={styles.notice}>
        <strong>DEMO · Súkromný test.</strong> Používaj iba vymyslené údaje. Nevytvárame skutočný
        účet, heslo ani overovací e-mail.{" "}
        {persistent
          ? "Skúšobné kontá a história zostanú uložené v súkromnom Admine; prepínanie nie je skutočné prihlásenie."
          : "Všetko zmizne po obnovení stránky."}
      </p>
      {storageError && <p role="alert">{storageError}</p>}
      {!customer ? (
        <>
          <div className={styles.switch} aria-label="Účet">
            <button
              type="button"
              aria-pressed={mode === "register"}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Registrácia
            </button>
            <button
              type="button"
              aria-pressed={mode === "login"}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Prihlásenie
            </button>
          </div>
          {mode === "register" ? (
            <form className={styles.form} onSubmit={handleSubmit(create)} noValidate>
              <h3>Vytvor si skúšobné konto</h3>
              <label>
                Fiktívne meno
                <input
                  {...register("name")}
                  maxLength={60}
                  autoComplete="off"
                  aria-invalid={Boolean(errors.name)}
                />
              </label>
              {errors.name && <p role="alert">{errors.name.message}</p>}
              <label>
                Testovací e-mail
                <input
                  {...register("email")}
                  type="email"
                  maxLength={120}
                  placeholder="zakaznik@example.invalid"
                  autoComplete="off"
                  aria-invalid={Boolean(errors.email)}
                />
              </label>
              {errors.email && <p role="alert">{errors.email.message}</p>}
              {error && <p role="alert">{error}</p>}
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  let next = customers.length + 1;
                  while (customers.some((c) => c.email === `zakaznik${next}@example.invalid`))
                    next++;
                  reset({
                    name: `Testovací zákazník ${next}`,
                    email: `zakaznik${next}@example.invalid`,
                  });
                  setError("");
                }}
              >
                Vyplniť fiktívne údaje
              </button>
              <button
                type="submit"
                className={styles.primary}
                disabled={disabled || customers.length >= MAX_DEMO_CUSTOMERS}
              >
                Vytvoriť testovacie konto
              </button>
            </form>
          ) : (
            <div className={styles.form}>
              <h3>Prihlásenie do skúšobného konta</h3>
              <p>Vyberte konto vytvorené v tomto náhľade. Nejde o skutočné overenie totožnosti.</p>
              {!customers.length ? (
                <p>Zatiaľ nie je vytvorené žiadne testovacie konto.</p>
              ) : (
                customers.map((item) => (
                  <button
                    type="button"
                    className={styles.secondary}
                    key={item.id}
                    onClick={() => onSelect(item.id)}
                  >
                    {item.name} · {item.email}
                  </button>
                ))
              )}
            </div>
          )}
          <button
            type="button"
            className={styles.secondary}
            disabled={disabled}
            onClick={onContinue}
          >
            Pokračovať bez registrácie
          </button>
        </>
      ) : (
        <>
          <div className={styles.profile}>
            <div>
              <span>Môj účet (test)</span>
              <h3>{customer.name}</h3>
              <p>{customer.email}</p>
            </div>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setMode("login");
                onSelect(null);
              }}
            >
              Odhlásiť testovacie konto
            </button>
          </div>
          <section className={styles.section}>
            <h3>Dodacia adresa</h3>
            <p>
              Na výber je len vymyslená adresa. Ak ju zvolíš, predvyplní sa v testovacej pokladni.
            </p>
            <label>
              Testovacia krajina
              <select
                disabled={disabled}
                value={customer.addressCountry ?? ""}
                onChange={(event) =>
                  onAddress(
                    event.target.value === "SK" || event.target.value === "CZ"
                      ? event.target.value
                      : null,
                  )
                }
              >
                <option value="">Bez uloženej adresy</option>
                <option value="SK">Slovensko</option>
                <option value="CZ">Česko</option>
              </select>
            </label>
            {customer.addressCountry && (
              <p>
                Ukážková ulica 1, 123 45 Testovacie mesto ·{" "}
                {customer.addressCountry === "SK" ? "Slovensko" : "Česko"}
              </p>
            )}
          </section>
          <section className={styles.section} aria-label="História objednávok">
            <h3>História objednávok ({own.length})</h3>
            {!own.length ? (
              <p className={styles.empty}>Zatiaľ nemáte žiadnu testovaciu objednávku.</p>
            ) : (
              <ul className={styles.history}>
                {own.map((order) => (
                  <li key={order.id}>
                    <div className={styles.orderHeader}>
                      <strong>{order.id}</strong>
                      <span>{date.format(new Date(order.createdAt))}</span>
                    </div>
                    <div>
                      <span className={styles.badge}>{demoOrderSummary(order)}</span>
                    </div>
                    <ul>
                      {order.lines.map((line) => (
                        <li key={line.id}>
                          <strong>
                            {line.quantity}× {line.title}
                          </strong>
                          <span>
                            {customerVariant(line.variant)} ·{" "}
                            {[line.owner, line.dog].filter(Boolean).join(" & ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p>
                      Spolu (test):{" "}
                      <strong>
                        {order.totalCents === null
                          ? "Neznáme"
                          : formatPreviewPrice(order.totalCents)}
                      </strong>
                    </p>
                    <p>
                      {order.shippingName} {order.payment && " · " + order.payment}
                    </p>
                    <DemoShipmentTracker order={order} />
                    {order.state === "new" && <CancelDemo onCancel={() => onCancel(order.id)} />}
                    <small>Platba neprebehla. Nič nebolo odoslané.</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <button type="button" className={styles.primary} disabled={disabled} onClick={onContinue}>
            Pokračovať v nakupovaní
          </button>
        </>
      )}
    </section>
  );
}
