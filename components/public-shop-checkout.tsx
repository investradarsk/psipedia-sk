"use client";

import { PublicShopNotice } from "@/components/public-shop-notice";
import { PublicShopTrust } from "@/components/public-shop-trust";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePublicCart } from "@/components/public-shop-cart";
import type { ShopShippingSettings } from "@/lib/private-shop-shipping";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { publicCartTotals, reconcilePublicCart } from "@/lib/shop-public-cart";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  publicCheckoutSummary,
  validatePublicCheckout,
  type PublicCheckoutErrors,
  type PublicCheckoutValues,
} from "@/lib/shop-public-checkout";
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
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!ready) return;
    const next = reconcilePublicCart(items, products);
    if (JSON.stringify(next) !== JSON.stringify(items)) update(next);
    // Reconcile once when the cart is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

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
    setChecked(false);
  };

  const field = (
    name: keyof PublicCheckoutValues,
    label: string,
    options: {
      type?: string;
      inputMode?: "email" | "tel" | "numeric";
      maxLength?: number;
      autoComplete?: string;
    } = {},
  ) => (
    <div>
      <label htmlFor={`checkout-${name}`}>{label}</label>
      <input
        id={`checkout-${name}`}
        type={options.type ?? "text"}
        inputMode={options.inputMode}
        maxLength={options.maxLength ?? 120}
        autoComplete={options.autoComplete ?? "off"}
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
        Predaj zatiaľ nie je spustený a platba nie je aktívna. Údaje z tohto formulára sa nikam
        neodosielajú ani neukladajú — slúžia len na kontrolu objednávky pred spustením obchodu.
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
        <div className={styles.coupon}>
          <label htmlFor="checkout-coupon">Zľavový kupón</label>
          <input
            id="checkout-coupon"
            value={coupon}
            maxLength={32}
            autoComplete="off"
            onChange={(event) => setCoupon(event.target.value)}
          />
          <button type="button" onClick={() => setAppliedCoupon(coupon)}>
            Použiť kupón
          </button>
          {summary.couponMessage && (
            <p className={styles.error} role="alert">
              {summary.couponMessage}
            </p>
          )}
        </div>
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

      <section aria-label="Spôsob doručenia" className={styles.card}>
        <h2>Spôsob doručenia</h2>
        {summary.shippingMethods.length ? (
          summary.shippingMethods.map((method) => {
            const freeText = publicFreeShippingText(method, summary.discountedSubtotalCents);
            const effectiveCents =
              method.priceCents === 0 ||
              (method.freeFromCents !== null &&
                summary.discountedSubtotalCents >= method.freeFromCents)
                ? 0
                : method.priceCents;
            return (
              <div key={method.id}>
                <label className={styles.shippingOption}>
                  <input
                    type="radio"
                    name="shipping-method"
                    value={method.id}
                    checked={shippingMethodId === method.id}
                    onChange={() => setShippingMethodId(method.id)}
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
      </section>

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

      <PublicShopTrust />

      <button
        type="button"
        className={styles.primary}
        onClick={() => {
          const next = validatePublicCheckout(values);
          setErrors(next);
          setChecked(Object.keys(next).length === 0);
        }}
      >
        Skontrolovať údaje
      </button>
      {checked && (
        <p role="status" className={styles.checked}>
          Údaje sú vyplnené správne. Objednať a zaplatiť sa bude dať po spustení predaja — nič sa
          zatiaľ neodoslalo.
        </p>
      )}
      <p>
        <Link href="/obchod/kosik" className={styles.backLink}>
          ← Späť do košíka
        </Link>
      </p>
    </div>
  );
}
