"use client";
import { paymentMethods, type DemoPayment } from "@/lib/shop-demo-options";

import { useEffect, useState } from "react";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import {
  getShippingMethods,
  quoteShipping,
  type ShopShippingSettings,
} from "@/lib/private-shop-shipping";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import {
  CHECKOUT_COUNTRIES,
  checkoutCountryLabel,
  checkoutFormValues,
  checkoutSchema,
  exampleCheckoutValues,
  type CheckoutCountry,
  type CheckoutDetails,
  type CheckoutFormValues,
} from "@/lib/shop-private-checkout";
import styles from "./admin-shop-checkout-form.module.css";

export type CheckoutShippingSelection = { country: CheckoutCountry; methodId: string };

type Props = {
  initial?: CheckoutDetails | null;
  onSubmit: (details: CheckoutDetails, shipping: CheckoutShippingSelection | null) => void;
  shippingSettings: ShopShippingSettings;
  subtotalCents: number;
  discountCents?: number;
  couponCode?: string | null;
  initialShipping?: CheckoutShippingSelection | null;
  onBack: () => void;
  /** Shipping may react to the country only; all customer data remains in form state. */
  onCountryChange?: (country: CheckoutCountry) => void;
};

type TextField = Exclude<
  keyof CheckoutFormValues,
  "country" | "billingCountry" | "separateBilling" | "demoAcknowledged"
>;
type InputOptions = {
  type?: "text" | "email" | "tel";
  inputMode?: "text" | "email" | "tel" | "numeric";
  maxLength?: number;
};

export function AdminShopCheckoutForm({
  initial,
  onSubmit,
  onBack,
  onCountryChange,
  shippingSettings,
  subtotalCents,
  discountCents = 0,
  couponCode = null,
  initialShipping,
}: Props) {
  const discountedSubtotalCents = Math.max(0, subtotalCents - discountCents);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<CheckoutFormValues>({
    defaultValues: checkoutFormValues(initial),
    shouldUnregister: false,
  });
  const separateBilling = useWatch({ control, name: "separateBilling" });
  const deliveryCountry = useWatch({ control, name: "country" });
  const [shipping, setShipping] = useState<CheckoutShippingSelection | null>(
    initialShipping ?? null,
  );
  const [shippingError, setShippingError] = useState("");
  const methods = getShippingMethods(shippingSettings, deliveryCountry ?? "");
  const selectedMethod =
    shipping && shipping.country === deliveryCountry
      ? methods.find((method) => method.id === shipping.methodId)
      : undefined;
  const shippingQuote = selectedMethod
    ? quoteShipping(
        shippingSettings,
        deliveryCountry ?? "",
        selectedMethod.id,
        discountedSubtotalCents,
      )
    : null;

  useEffect(() => {
    if (deliveryCountry) onCountryChange?.(deliveryCountry);
  }, [deliveryCountry, onCountryChange]);

  function submit(values: CheckoutFormValues) {
    clearErrors();
    const result = checkoutSchema.safeParse(values);
    if (!result.success) {
      const seen = new Set<string>();
      for (const issue of result.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (!field || seen.has(field)) continue;
        const shouldFocus = seen.size === 0;
        seen.add(field);
        setError(
          field as FieldPath<CheckoutFormValues>,
          { type: "validation", message: issue.message },
          { shouldFocus },
        );
      }
      return;
    }
    const country = result.data.delivery.country;
    const available = getShippingMethods(shippingSettings, country);
    const selection =
      shipping?.country === country && available.some((method) => method.id === shipping.methodId)
        ? shipping
        : null;
    const quote = selection
      ? quoteShipping(shippingSettings, country, selection.methodId, discountedSubtotalCents)
      : null;
    if (available.length && !quote) {
      setShippingError("Vyberte platný spôsob doručenia.");
      return;
    }
    setShippingError("");
    onSubmit(result.data, quote ? selection : null);
  }

  const attempt = handleSubmit(submit);

  function textField(field: TextField, label: string, options: InputOptions = {}, wide = false) {
    const id = "demo-checkout-" + field;
    const message = errors[field]?.message;
    return (
      <div className={wide ? styles.wide : undefined} key={field}>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type={options.type ?? "text"}
          inputMode={options.inputMode}
          maxLength={options.maxLength ?? 120}
          autoComplete="off"
          {...register(field)}
          aria-required="true"
          aria-invalid={Boolean(message)}
          aria-describedby={message ? id + "-error" : undefined}
        />
        {message && (
          <p id={id + "-error"} className={styles.error} role="alert">
            {message}
          </p>
        )}
      </div>
    );
  }
  function countryField(field: "country" | "billingCountry", label: string) {
    const id = "demo-checkout-" + field;
    return (
      <div>
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          {...register(field, {
            onChange: () => {
              if (field === "country") {
                setShipping(null);
                setShippingError("");
              }
            },
          })}
          aria-required="true"
          aria-invalid={Boolean(errors[field]?.message)}
        >
          {CHECKOUT_COUNTRIES.map((value) => (
            <option key={value} value={value}>
              {checkoutCountryLabel(value)}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <section
      className={styles.checkout}
      role="form"
      aria-label="Testovacie údaje objednávky"
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          event.target instanceof HTMLInputElement &&
          event.target.type !== "checkbox"
        ) {
          event.preventDefault();
          void attempt();
        }
      }}
    >
      <h3>Pokladňa bez registrácie</h3>
      <p className={styles.notice}>
        Použite iba fiktívne údaje. Ide o skúšobnú objednávku. Obchod ju neodošle na výrobu a nič
        vám nezaúčtuje.
      </p>
      <button
        type="button"
        className={styles.example}
        onClick={() => {
          reset(exampleCheckoutValues());
          setShipping(null);
          setShippingError("");
        }}
      >
        Vyplniť testovacie údaje
      </button>
      <fieldset>
        <legend>1. Kontaktné údaje</legend>
        <div className={styles.fields}>
          {textField("contactName", "Meno a priezvisko", { maxLength: 120 }, true)}
          {textField("email", "E-mail", { type: "email", inputMode: "email", maxLength: 254 })}
          {textField("phone", "Telefón", { type: "tel", inputMode: "tel", maxLength: 25 })}
        </div>
      </fieldset>
      <fieldset>
        <legend>2. Dodacia adresa</legend>
        <div className={styles.fields}>
          {textField("street", "Ulica a číslo domu", { maxLength: 120 }, true)}
          {textField("city", "Mesto alebo obec", { maxLength: 80 })}
          {textField("postalCode", "PSČ", { inputMode: "numeric", maxLength: 6 })}
          {countryField("country", "Krajina doručenia")}
        </div>
      </fieldset>
      <fieldset>
        <legend>3. Fakturačné údaje</legend>
        <label className={styles.check}>
          <input type="checkbox" {...register("separateBilling")} />
          Fakturačná adresa je iná ako dodacia
        </label>
        {!separateBilling ? (
          <p className={styles.hint}>Použije sa meno a dodacia adresa uvedená vyššie.</p>
        ) : (
          <div className={styles.fields}>
            {textField("billingName", "Fakturačné meno", { maxLength: 120 }, true)}
            {textField("billingStreet", "Fakturačná ulica a číslo", { maxLength: 120 }, true)}
            {textField("billingCity", "Fakturačné mesto", { maxLength: 80 })}
            {textField("billingPostalCode", "Fakturačné PSČ", {
              inputMode: "numeric",
              maxLength: 6,
            })}
            {countryField("billingCountry", "Fakturačná krajina")}
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend>4. Spôsob doručenia</legend>
        {methods.length ? (
          <div className={styles.shippingOptions} role="group" aria-label="Spôsoby doručenia">
            {methods.map((method) => {
              const quote = quoteShipping(
                shippingSettings,
                deliveryCountry ?? "",
                method.id,
                discountedSubtotalCents,
              );
              return (
                <label className={styles.shippingOption} key={method.id}>
                  <input
                    type="radio"
                    name="demo-shipping-method"
                    value={method.id}
                    checked={selectedMethod?.id === method.id}
                    onChange={() => {
                      setShipping({ country: method.country, methodId: method.id });
                      setShippingError("");
                    }}
                  />
                  <span>
                    {method.title}
                    {method.freeFromCents !== null && (
                      <small>
                        Bez poplatku pri produktoch od {formatPreviewPrice(method.freeFromCents)}
                      </small>
                    )}
                  </span>
                  <strong>{quote ? formatPreviewPrice(quote.priceCents) : "Neznáma cena"}</strong>
                </label>
              );
            })}
          </div>
        ) : (
          <p className={styles.hint}>
            Pre túto krajinu zatiaľ nie je nakonfigurovaný spôsob doručenia. Test môže pokračovať
            bez výpočtu dopravy.
          </p>
        )}
        {shippingError && (
          <p role="alert" className={styles.error}>
            {shippingError}
          </p>
        )}
        <dl className={styles.shippingTotals} aria-live="polite">
          <dt>Medzisúčet produktov</dt>
          <dd>{formatPreviewPrice(subtotalCents)}</dd>
          {discountCents > 0 && (
            <>
              <dt>Testovací kupón{couponCode ? " " + couponCode : ""}</dt>
              <dd>−{formatPreviewPrice(discountCents)}</dd>
            </>
          )}
          <dt>Doprava</dt>
          <dd>{shippingQuote ? formatPreviewPrice(shippingQuote.priceCents) : "Neznáma"}</dd>
          <dt>Produkty + doprava (test)</dt>
          <dd>{shippingQuote ? formatPreviewPrice(shippingQuote.totalCents) : "Zatiaľ neznáme"}</dd>
        </dl>
        <p className={styles.hint}>
          Pracovné ceny doručenia v EUR. Dane a platba nie sú v tomto teste spracované.
        </p>
      </fieldset>
      <div className={styles.acknowledgment}>
        <label className={styles.check}>
          <input
            type="checkbox"
            {...register("demoAcknowledged")}
            aria-invalid={Boolean(errors.demoAcknowledged?.message)}
            aria-describedby={
              errors.demoAcknowledged?.message ? "demo-checkout-ack-error" : undefined
            }
          />
          Potvrdzujem, že používam iba fiktívne údaje.
        </label>
        {errors.demoAcknowledged?.message && (
          <p id="demo-checkout-ack-error" className={styles.error} role="alert">
            {errors.demoAcknowledged.message}
          </p>
        )}
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onBack}>
          Späť do košíka
        </button>
        <button type="button" className={styles.primary} onClick={() => void attempt()}>
          Skontrolovať testovacie údaje
        </button>
      </div>
    </section>
  );
}

export function CheckoutDetailsSummary({
  details,
  onEdit,
}: {
  details: CheckoutDetails;
  onEdit: () => void;
}) {
  const addressText = (address: CheckoutDetails["delivery"]) =>
    `${address.street}, ${address.postalCode} ${address.city}, ${checkoutCountryLabel(address.country)}`;
  return (
    <section className={styles.review} aria-label="Kontrola kontaktných a dodacích údajov">
      <h4>Testovacie kontaktné a adresné údaje</h4>
      <dl>
        <dt>Kontakt</dt>
        <dd>
          {details.contact.name}
          <br />
          {details.contact.email}
          <br />
          {details.contact.phone}
        </dd>
        <dt>Dodacia adresa</dt>
        <dd>
          {details.delivery.name}
          <br />
          {addressText(details.delivery)}
        </dd>
        <dt>Fakturačná adresa</dt>
        <dd>
          {details.separateBilling ? (
            <>
              {details.billing.name}
              <br />
              {addressText(details.billing)}
            </>
          ) : (
            "Rovnaká ako dodacia adresa."
          )}
        </dd>
      </dl>
      <button type="button" className={styles.secondary} onClick={onEdit}>
        Upraviť kontaktné a adresné údaje
      </button>
      <p className={styles.hint}>
        Údaje sú iba na kontrolu v tejto ukážke. Po simulácii ich nezachovávame.
      </p>
    </section>
  );
}

export function DemoSteps({ step }: { step: number }) {
  return (
    <ol className={styles.steps} aria-label="Priebeh nákupu">
      {["Košík", "Doručenie", "Platba", "Hotovo"].map((item, i) => (
        <li key={item} aria-current={i === step ? "step" : undefined} data-done={i < step}>
          <span>{i < step ? "✓" : i + 1}</span>
          {item}
        </li>
      ))}
    </ol>
  );
}

export function DemoTerms({ shared = false }: { shared?: boolean }) {
  return (
    <section className={styles.terms} aria-label="Informácie o nákupe">
      <details>
        <summary>Obchodné podmienky skúšobného nákupu</summary>
        <p>
          Psipedia umožňuje vyskúšať výber výrobku, úpravu motívu a objednávku. Ide o simuláciu.
          Nevzniká kúpna zmluva, povinnosť zaplatiť ani nárok na dodanie.
        </p>
        <p>
          Pred potvrdením skontrolujte variant, pravopis mena, množstvo, adresu a celkovú sumu.
          Údaje zmeníte návratom k doručeniu alebo do košíka. Obrázky dodávateľa môžu obsahovať
          ukážkové meno. Náhľad neslúži ako výrobný súbor.
        </p>
        <p>
          Pred otvorením predaja doplníme identitu a kontakt predajcu, záväzné ceny, dodacie lehoty
          a schválené podmienky skutočného nákupu.
        </p>
      </details>
      <details>
        <summary>Doprava a platba</summary>
        <p>
          Pri doručení na Slovensko alebo do Česka sa ponuka mení podľa krajiny. Metódy označené
          „demo“ používajú ilustračné sadzby. Pri voľbe kuriéra používame dodaciu adresu. Fakturačná
          adresa môže byť odlišná.
        </p>
        <p>
          Sumy sú v eurách. Zľava sa odpočíta pred výpočtom dopravy. Pri simulácii karty, prevodu
          ani dobierky nič neplaťte. Nikdy nezadávajte údaje karty. Kuriéra neobjednávame.
        </p>
      </details>
      <details>
        <summary>Storno, vrátenie a reklamácie</summary>
        <p>
          Pred potvrdením môžete zmeniť košík alebo ho vyprázdniť. Novú skúšobnú objednávku zrušíte
          cez „Zrušiť objednávku“ v potvrdení alebo v dostupnej histórii. Záznam dostane stav
          zrušená.
        </p>
        <p>
          V deme nevzniká zásielka ani platba na vrátenie. Postup reklamácie, odstúpenia a podmienky
          pre výrobky na mieru bude potrebné potvrdiť pred spustením predaja.
        </p>
      </details>
      <details>
        <summary>Ochrana údajov</summary>
        <p>
          Použite iba vymyslené mená, adresy a kontakty. Dodaciu a fakturačnú adresu z pokladne ani
          vlastnú fotografiu neodosielame dodávateľom.{" "}
          {shared
            ? "Košík a história zostávajú v pamäti tejto stránky a po obnovení zmiznú."
            : "Skúšobný záznam môže v súkromnej správe obsahovať mená z potlače, položky, krajinu, spôsob dopravy a platby. Kontakty a adresy z pokladne sa doň neukladajú."}
        </p>
      </details>
    </section>
  );
}

export function DemoPaymentPicker({
  value,
  onChange,
  shared = false,
}: {
  value: DemoPayment;
  onChange: (value: DemoPayment) => void;
  shared?: boolean;
}) {
  return (
    <div className={styles.paymentPane}>
      <fieldset className={styles.payment}>
        <legend>Spôsob platby</legend>
        {paymentMethods.map((method, i) => (
          <label key={method}>
            <input
              type="radio"
              name="payment-choice"
              checked={method === value}
              onChange={() => onChange(method)}
            />
            <span>
              <strong>{method}</strong>
              <small>
                {
                  [
                    "Simulácia bez čísla karty",
                    "Bez odoslania peňazí",
                    "Simulácia platby pri prevzatí",
                  ][i]
                }
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <DemoTerms shared={shared} />
    </div>
  );
}

export function CancelDemo({ onCancel }: { onCancel: () => Promise<boolean> }) {
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "failed" | "done">("idle");
  if (state === "done") return <p role="status">Objednávka bola zrušená.</p>;
  return (
    <div className={styles.cancel}>
      {state === "idle" ? (
        <button type="button" onClick={() => setState("confirm")}>
          Zrušiť objednávku
        </button>
      ) : (
        <>
          <p>
            {state === "failed"
              ? "Storno sa nepodarilo. Skontrolujte stav objednávky."
              : "Naozaj chcete zrušiť túto skúšobnú objednávku?"}
          </p>
          <button type="button" disabled={state === "busy"} onClick={() => setState("idle")}>
            Ponechať objednávku
          </button>
          <button
            type="button"
            disabled={state === "busy"}
            onClick={async () => {
              setState("busy");
              try {
                setState((await onCancel()) ? "done" : "failed");
              } catch {
                setState("failed");
              }
            }}
          >
            Potvrdiť storno
          </button>
        </>
      )}
    </div>
  );
}
