"use client";

import type { ServerCheckoutQuote } from "@/lib/shop-server-checkout";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { PublicShopTrust } from "@/components/public-shop-trust";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePublicCart } from "@/components/public-shop-cart";
import { quoteShipping, type ShopShippingSettings } from "@/lib/private-shop-shipping";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { publicCartTotals, reconcilePublicCart } from "@/lib/shop-public-cart";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  hasPublicCheckoutUnsavedData,
  publicCheckoutSummary,
  validatePublicCheckout,
  validatePublicCheckoutConsents,
  type PublicCheckoutErrors,
  type PublicCheckoutValues,
} from "@/lib/shop-public-checkout";
import { normalizeCouponCode } from "@/lib/shop-private-coupons";
import {
  PUBLIC_PRICE_NO_DELIVERY_PROMISE,
  PUBLIC_PRICE_NO_HIDDEN_FEES,
  publicFreeShippingText,
  publicPriceBreakdownLines,
} from "@/lib/shop-public-price-breakdown";
import styles from "./public-shop-checkout.module.css";

const initial: PublicCheckoutValues = {
  contactName: "",
  email: "",
  phone: "",
  street: "",
  city: "",
  postalCode: "",
  country: "SK",
  note: "",
};

/**
 * Checkout preparation only. Payment is not active, no order is created and
 * the entered data never leaves this browser tab.
 */
export function PublicCheckoutView({
  products,
  shippingSettings,
}: {
  products: PublicShopProduct[];
  shippingSettings: ShopShippingSettings;
}) {
  const { items, ready, update } = usePublicCart();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<PublicCheckoutErrors>({});
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [shippingMethodId, setShippingMethodId] = useState("");
  const [result, setResult] = useState<{ cart: typeof items; status: string } | null>(null);
  const verification = result?.cart === items ? result.status : "";
  function setVerification(status: string) {
    setResult({ cart: items, status });
  }
  const pending = useRef<AbortController | null>(null);
  function resetQuote() {
    pending.current?.abort();
    setVerification("");
  }
  useEffect(() => () => pending.current?.abort(), [items]);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [consentError, setConsentError] = useState("");
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const shippingRef = useRef<HTMLFieldSetElement>(null);

  const hasUnsavedData = hasPublicCheckoutUnsavedData(values);
  useEffect(() => {
    if (!hasUnsavedData) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedData]);

  useEffect(() => {
    if (!ready) return;
    const next = reconcilePublicCart(items, products);
    if (JSON.stringify(next) !== JSON.stringify(items)) update(next);
  }, [ready, items, products, update]);

  if (!ready) return <p>Načítavam pokladňu…</p>;
  if (!items.length) {
    return <PublicShopNotice kind="cart-empty" />;
  }

  const totals = publicCartTotals(items);
  const summary = publicCheckoutSummary({
    subtotalCents: totals.subtotalCents,
    couponCode: appliedCoupon,
    shippingSettings,
    country: values.country,
    shippingMethodId,
  });

  const set = (field: keyof PublicCheckoutValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    // Editing a field invalidates its earlier validation error, so the
    // message and the error summary do not stay stale while it is fixed.
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    resetQuote();
  };

  const field = (
    name: keyof PublicCheckoutValues,
    label: string,
    options: {
      type?: string;
      inputMode?: "email" | "tel" | "numeric";
      maxLength?: number;
      autoComplete?: string;
      // Codes and e-mail addresses must not be rewritten by the mobile
      // keyboard's autocorrect or automatic capitalisation.
      code?: boolean;
    } = {},
  ) => (
    <div>
      <label htmlFor={`checkout-${name}`}>{label}</label>
      <input
        id={`checkout-${name}`}
        name={name}
        type={options.type ?? "text"}
        inputMode={options.inputMode}
        maxLength={options.maxLength ?? 120}
        autoComplete={options.autoComplete ?? "off"}
        autoCapitalize={options.code ? "none" : undefined}
        autoCorrect={options.code ? "off" : undefined}
        spellCheck={options.code ? false : undefined}
        enterKeyHint="next"
        value={values[name]}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `checkout-${name}-error` : undefined}
        onChange={(event) => set(name, event.target.value)}
      />
      {errors[name] && (
        <p className={styles.error} id={`checkout-${name}-error`} role="alert">
          {errors[name]}
        </p>
      )}
    </div>
  );

  return (
    <div className={styles.checkout}>
      <p className={styles.notice}>
        Predaj zatiaľ nie je spustený a platba nie je aktívna. Na overenie ceny sa odošlú len
        položky bez personalizácie, krajina, spôsob dopravy a kupón. Kontaktné údaje a adresa
        zostanú v prehliadači.
      </p>

      <section aria-label="Súhrn objednávky" className={styles.card}>
        <h2>Súhrn objednávky</h2>
        <ul className={styles.items}>
          {items.map((item) => (
            <li key={`${item.slug}-${item.variant}-${item.personalization}`}>
              <span>
                {item.title} ({item.variant})
                {item.personalization ? `, meno: ${item.personalization}` : ""} × {item.quantity}
              </span>
              <strong>{formatPreviewPrice(item.priceCents * item.quantity)}</strong>
            </li>
          ))}
        </ul>
        <form
          className={styles.coupon}
          onSubmit={(event) => {
            // Enter in the coupon field applies the coupon, same as the
            // button; nothing is sent anywhere.
            event.preventDefault();
            resetQuote();
            setAppliedCoupon(coupon);
          }}
        >
          <label htmlFor="checkout-coupon">Zľavový kupón</label>
          <input
            id="checkout-coupon"
            name="coupon"
            value={coupon}
            maxLength={32}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={summary.couponMessage ? true : undefined}
            aria-describedby={summary.couponMessage ? "checkout-coupon-error" : undefined}
            onChange={(event) => {
              resetQuote();
              setCoupon(event.target.value);
              // Editing the code invalidates the earlier result, so a stale
              // error or "coupon applied" notice (and its discount) does not
              // stay attached to a different code than the one in the field.
              if (
                normalizeCouponCode(event.target.value) !==
                normalizeCouponCode(appliedCoupon)
              ) {
                setAppliedCoupon("");
              }
            }}
          />
          <button type="submit">Použiť kupón</button>
          {summary.couponMessage && (
            <p className={styles.error} id="checkout-coupon-error" role="alert">
              {summary.couponMessage}
            </p>
          )}
          {summary.couponCode && summary.discountCents > 0 && (
            <p className={styles.success} role="status">
              Kupón {summary.couponCode} bol použitý – zľava{" "}
              {formatPreviewPrice(summary.discountCents)}.
            </p>
          )}
        </form>
      </section>

      <section aria-label="Dodacie údaje" className={styles.card}>
        <h2>Dodacie údaje</h2>
        <div className={styles.fields}>
          {field("contactName", "Meno a priezvisko", { autoComplete: "name" })}
          {field("email", "E-mail", {
            type: "email",
            inputMode: "email",
            maxLength: 254,
            autoComplete: "email",
            code: true,
          })}
          {field("phone", "Telefón", {
            type: "tel",
            inputMode: "tel",
            maxLength: 25,
            autoComplete: "tel",
          })}
          {field("street", "Ulica a číslo domu", { autoComplete: "street-address" })}
          {field("city", "Mesto alebo obec", { maxLength: 80, autoComplete: "address-level2" })}
          {field("postalCode", "PSČ", {
            inputMode: "numeric",
            maxLength: 6,
            autoComplete: "postal-code",
          })}
          <div>
            <label htmlFor="checkout-country">Krajina doručenia</label>
            <select
              id="checkout-country"
              name="country"
              value={values.country}
              onChange={(event) => {
                set("country", event.target.value);
                setShippingMethodId("");
              }}
            >
              <option value="SK">Slovensko</option>
              <option value="CZ">Česko</option>
            </select>
          </div>
          {field("note", "Poznámka (nepovinná)", { maxLength: 500 })}
        </div>
      </section>

      <fieldset className={styles.card} id="checkout-shipping" ref={shippingRef} tabIndex={-1}>
        <legend>
          <h2>Spôsob doručenia</h2>
        </legend>
        {summary.shippingMethods.length ? (
          summary.shippingMethods.map((method) => {
            const freeText = publicFreeShippingText(method, summary.discountedSubtotalCents);
            const delivery = quoteShipping(
              shippingSettings,
              values.country,
              method.id,
              summary.discountedSubtotalCents,
            );
            if (!delivery) return null;
            const effectiveCents = delivery.priceCents;
            return (
              <div key={method.id}>
                <label className={styles.shippingOption}>
                  <input
                    type="radio"
                    name="shipping-method"
                    value={method.id}
                    checked={shippingMethodId === method.id}
                    onChange={() => {
                      resetQuote();
                      setShippingMethodId(method.id);
                    }}
                  />
                  <span>{method.title}</span>
                  <strong>
                    {effectiveCents === 0 ? "Zadarmo" : formatPreviewPrice(effectiveCents)}
                  </strong>
                </label>
                {freeText && <p className={styles.shippingNote}>{freeText}</p>}
              </div>
            );
          })
        ) : (
          <p>Pre túto krajinu zatiaľ nie je nastavený spôsob doručenia.</p>
        )}
        <p>{PUBLIC_PRICE_NO_DELIVERY_PROMISE}</p>
      </fieldset>

      <section aria-label="Prehľad cien" className={styles.summaryCard}>
        <h2>Prehľad cien</h2>
        <dl className={styles.totals} aria-live="polite">
          {publicPriceBreakdownLines({
            subtotalCents: summary.subtotalCents,
            discountCents: summary.discountCents,
            couponCode: summary.couponCode,
            shippingCents: summary.shippingCents,
          }).map((line) => (
            <div className={styles.totalLine} key={line.key}>
              <dt>{line.label}</dt>
              <dd>
                {line.cents === null
                  ? line.key === "shipping"
                    ? "Vyberte spôsob doručenia"
                    : "Zatiaľ neznáme"
                  : line.key === "shipping" && line.cents === 0
                    ? "Zadarmo"
                    : line.cents < 0
                      ? `−${formatPreviewPrice(-line.cents)}`
                      : formatPreviewPrice(line.cents)}
              </dd>
            </div>
          ))}
        </dl>
        <p>{PUBLIC_PRICE_NO_HIDDEN_FEES}</p>
      </section>

      <div className={styles.trust}>
        <PublicShopTrust />
      </div>

      <fieldset className={styles.card}>
        <legend>
          <h2>Súhlasy</h2>
        </legend>
        <label className={styles.consent}>
          <input
            type="checkbox"
            id="checkout-terms"
            checked={termsAccepted}
            aria-invalid={Boolean(consentError)}
            aria-describedby={consentError ? "checkout-terms-error" : undefined}
            onChange={(event) => {
              setTermsAccepted(event.target.checked);
              setConsentError("");
              resetQuote();
            }}
          />
          <span>
            Súhlasím s <Link href="/obchod/obchodne-podmienky">obchodnými podmienkami</Link> a
            beriem na vedomie{" "}
            <Link href="/obchod/ochrana-osobnych-udajov">ochranu osobných údajov</Link>. *
          </span>
        </label>
        {consentError && (
          <p className={styles.error} id="checkout-terms-error" role="alert">
            {consentError}
          </p>
        )}
        <label className={styles.consent}>
          <input
            type="checkbox"
            checked={marketingConsent}
            onChange={(event) => setMarketingConsent(event.target.checked)}
          />
          <span>
            Chcem dostávať novinky a akcie obchodu e-mailom. Nepovinné, súhlas môžem kedykoľvek
            odvolať a nákup na ňom nezávisí.
          </span>
        </label>
      </fieldset>

      <div className={styles.actions}>
        {(Object.keys(errors).length > 0 || consentError) && (
          <div
            ref={errorSummaryRef}
            tabIndex={-1}
            role="alert"
            aria-label="Chyby vo formulári"
            className={styles.card}
          >
            <h2>Skontrolujte prosím formulár</h2>
            <ul>
              {Object.entries(errors).map(([name, message]) => (
                <li key={name}>
                  <a href={`#checkout-${name}`}>{message}</a>
                </li>
              ))}
              {consentError && (
                <li>
                  <a href="#checkout-terms">{consentError}</a>
                </li>
              )}
            </ul>
          </div>
        )}

        <button
          type="button"
          className={styles.primary}
          disabled={verification === "pending"}
          onClick={async () => {
            const next = validatePublicCheckout(values);
            const consentErrors = validatePublicCheckoutConsents({
              termsAccepted,
              marketingConsent,
            });
            setErrors(next);
            setConsentError(consentErrors.termsAccepted ?? "");
            const ok = Object.keys(next).length === 0 && !consentErrors.termsAccepted;
            resetQuote();
            if (!ok) {
              requestAnimationFrame(() => errorSummaryRef.current?.focus());
              return;
            }
            if (summary.totalCents === null) {
              setVerification("Vyberte spôsob dopravy.");
              // Move keyboard/screen-reader users to the choice they missed,
              // not just show the message under the button.
              requestAnimationFrame(() => shippingRef.current?.focus());
              return;
            }
            if (normalizeCouponCode(coupon) !== normalizeCouponCode(appliedCoupon)) {
              setVerification("Potvrďte zmenu tlačidlom Použiť kupón.");
              return;
            }
            if (summary.couponMessage) {
              setVerification("Opravte alebo odstráňte neplatný kupón.");
              return;
            }
            const controller = new AbortController();
            pending.current = controller;
            setVerification("pending");
            try {
              const response = await fetch("/api/obchod/checkout-quote", {
                method: "POST",
                cache: "no-store",
                mode: "same-origin",
                signal: controller.signal,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  items: items.map(({ slug, variant, quantity }) => ({ slug, variant, quantity })),
                  country: values.country,
                  shippingMethodId,
                  couponCode: summary.couponCode ?? "",
                }),
              });
              const payload = response.ok
                ? ((await response.json()) as { quote?: ServerCheckoutQuote } | null)
                : null;
              const q = payload?.quote;
              if (controller.signal.aborted) return;
              // The server merges rows with the same slug+variant (the
              // printed name stays in the browser), so compare aggregated
              // quantities per slug+variant, not row by row.
              const expected = new Map<string, { quantity: number; unitPriceCents: number }>();
              for (const item of items) {
                const key = `${item.slug}\n${item.variant}`;
                const row = expected.get(key);
                if (row) row.quantity += item.quantity;
                else expected.set(key, { quantity: item.quantity, unitPriceCents: item.priceCents });
              }
              const matches =
                q?.currency === "EUR" &&
                q.totalCents === summary.totalCents &&
                q.subtotalCents === summary.subtotalCents &&
                q.discountCents === summary.discountCents &&
                q.shippingCents === summary.shippingCents &&
                q.couponCode === summary.couponCode &&
                Array.isArray(q.lines) &&
                q.lines.length === expected.size &&
                q.lines.every((line) => {
                  const row = expected.get(`${line?.slug}\n${line?.variant}`);
                  return (
                    row !== undefined &&
                    line.quantity === row.quantity &&
                    line.unitPriceCents === row.unitPriceCents &&
                    line.lineTotalCents === row.unitPriceCents * row.quantity
                  );
                });
              setVerification(
                matches
                  ? "ok"
                  : "Cenu sa nepodarilo potvrdiť. Obnovte stránku a skontrolujte košík.",
              );
            } catch {
              if (!controller.signal.aborted)
                setVerification("Overenie ceny zlyhalo. Skúste to znova.");
            }
          }}
        >
          Skontrolovať údaje
        </button>
        {verification === "pending" ? (
          <p role="status">Overujem cenu…</p>
        ) : verification === "ok" ? (
          <p role="status" className={styles.checked}>
            Cena je overená a údaje sú vyplnené. Objednávka nevznikla.
          </p>
        ) : verification ? (
          <p role="alert" className={styles.error}>
            {verification}
          </p>
        ) : null}
        <p>
          <Link href="/obchod/kosik" className={styles.backLink}>
            ← Späť do košíka
          </Link>
        </p>
      </div>
    </div>
  );
}
