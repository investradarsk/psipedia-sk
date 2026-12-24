"use client";

import { PublicShopIcon } from "@/components/public-shop-icons";
import { PublicShopNotice } from "@/components/public-shop-notice";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  addPublicCartItem,
  changePublicCartVariant,
  parseStoredPublicCart,
  publicCartItemKey,
  publicCartTotals,
  reconcilePublicCart,
  removePublicCartItem,
  setPublicCartQuantity,
  type PublicCartItem,
} from "@/lib/shop-public-cart";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { getShippingMethods, type ShopShippingSettings } from "@/lib/private-shop-shipping";
import {
  PUBLIC_PRICE_NO_DELIVERY_PROMISE,
  PUBLIC_PRICE_NO_HIDDEN_FEES,
  lowestPublicFreeShippingThreshold,
  publicPriceBreakdownLines,
} from "@/lib/shop-public-price-breakdown";
import styles from "./public-shop-cart.module.css";

/**
 * Browser-only public cart. Items persist in localStorage on this device;
 * nothing is sent to a server, supplier or payment provider. Checkout is
 * intentionally absent until the owner launches the sale.
 */
const STORAGE_KEY = "psipedia-public-cart-v1";
const CART_EVENT = "psipedia-public-cart-changed";

function writeCart(items: PublicCartItem[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage may be unavailable; the cart then lives only in this tab.
  }
  window.dispatchEvent(new Event(CART_EVENT));
}

let cachedRaw: string | null | undefined;
let cachedItems: PublicCartItem[] = [];

function cartSnapshot(): PublicCartItem[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = parseStoredPublicCart(raw);
  }
  return cachedItems;
}

function subscribeCart(onChange: () => void) {
  window.addEventListener(CART_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CART_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const EMPTY_CART: PublicCartItem[] = [];

export function usePublicCart() {
  const items = useSyncExternalStore(subscribeCart, cartSnapshot, () => EMPTY_CART);
  const ready = useSyncExternalStore(
    subscribeCart,
    () => true,
    () => false,
  );

  const update = useCallback((next: PublicCartItem[]) => {
    writeCart(next);
  }, []);

  return { items, ready, update };
}

export function PublicCartLink() {
  const { items, ready } = usePublicCart();
  const { count } = publicCartTotals(items);
  return (
    <Link href="/obchod/kosik" className={styles.cartLink}>
      <PublicShopIcon name="cart" />
      <span>Košík</span>
      {ready && count > 0 ? <span className={styles.cartCount}>{count}</span> : null}
    </Link>
  );
}

export function AddToPublicCart({ product }: { product: PublicShopProduct }) {
  const { items, update } = usePublicCart();
  const [variant, setVariant] = useState(product.variants[0] ?? "");
  const [quantity, setQuantity] = useState(1);
  const [personalization, setPersonalization] = useState("");
  const [addedCount, setAddedCount] = useState(0);

  const add = () => {
    update(addPublicCartItem(items, product, { variant, quantity, personalization }));
    setAddedCount((count) => count + 1);
  };

  return (
    <div className={styles.addBox}>
      <fieldset className={styles.variantField}>
        <legend>Variant</legend>
        <div className={styles.variantPills}>
          {product.variants.map((option) => (
            <label key={option} className={styles.variantPill}>
              <input
                type="radio"
                name={`variant-${product.slug}`}
                value={option}
                checked={variant === option}
                onChange={(event) => setVariant(event.target.value)}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Množstvo
        <input
          inputMode="numeric"
          type="number"
          min={1}
          max={99}
          value={quantity}
          onChange={(event) => setQuantity(Number(event.target.value) || 1)}
        />
      </label>
      <label>
        Meno na produkte (nepovinné)
        <input
          type="text"
          maxLength={40}
          value={personalization}
          onChange={(event) => setPersonalization(event.target.value)}
          placeholder="napr. Rex"
          aria-describedby={`personalizacia-nahlad-${product.slug}`}
        />
      </label>
      <p id={`personalizacia-nahlad-${product.slug}`} className={styles.personalizationHint}>
        {personalization.trim() ? (
          <>
            Na produkte bude:{" "}
            <span className={styles.personalizationPreview}>{personalization.trim()}</span>
          </>
        ) : (
          "Meno sa vytlačí presne tak, ako ho napíšete."
        )}
      </p>
      <button
        type="button"
        onClick={add}
        disabled={!variant}
        className={addedCount > 0 ? styles.addButtonAdded : undefined}
      >
        <PublicShopIcon name="cart" />
        {addedCount > 0 ? "✓ Pridané — pridať ďalší" : "Pridať do košíka"}
      </button>
      {addedCount > 0 && (
        <p key={addedCount} role="status" className={styles.addedFeedback}>
          Pridané do košíka. <Link href="/obchod/kosik">Pozrieť košík</Link>
        </p>
      )}
    </div>
  );
}

export function PublicCartView({
  products,
  shippingSettings,
}: {
  products: PublicShopProduct[];
  shippingSettings?: ShopShippingSettings | null;
}) {
  const { items, ready, update } = usePublicCart();
  const reconciled = useRef(false);

  useEffect(() => {
    if (!ready || reconciled.current) return;
    reconciled.current = true;
    const next = reconcilePublicCart(items, products);
    if (JSON.stringify(next) !== JSON.stringify(items)) update(next);
  }, [ready, items, products, update]);

  if (!ready) return <p>Načítavam košík…</p>;
  if (!items.length) {
    return <PublicShopNotice kind="cart-empty" />;
  }

  const totals = publicCartTotals(items);
  const productFor = (item: PublicCartItem) =>
    products.find((product) => product.slug === item.slug);

  return (
    <div className={styles.cart}>
      <ul className={styles.items}>
        {items.map((item) => {
          const key = publicCartItemKey(item);
          const product = productFor(item);
          return (
            <li key={key} className={styles.item}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
              <img
                src={item.image}
                alt=""
                width={96}
                height={96}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              <div className={styles.itemBody}>
                <Link href={`/obchod/${item.slug}`}>
                  <strong>{item.title}</strong>
                </Link>
                {item.personalization && (
                  <span className={styles.personalization}>Meno: {item.personalization}</span>
                )}
                <label>
                  Variant
                  <select
                    aria-label={`Variant produktu ${item.title}`}
                    value={item.variant}
                    disabled={!product}
                    onChange={(event) =>
                      product &&
                      update(changePublicCartVariant(items, key, event.target.value, product))
                    }
                  >
                    {(product?.variants ?? [item.variant]).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Množstvo
                  <input
                    aria-label={`Množstvo produktu ${item.title}`}
                    inputMode="numeric"
                    type="number"
                    min={0}
                    max={99}
                    value={item.quantity}
                    onChange={(event) =>
                      update(setPublicCartQuantity(items, key, Number(event.target.value)))
                    }
                  />
                </label>
                <span className={styles.itemPrice}>
                  {formatPreviewPrice(item.priceCents)} / ks · spolu{" "}
                  <strong>{formatPreviewPrice(item.priceCents * item.quantity)}</strong>
                </span>
                <button
                  type="button"
                  aria-label={`Odstrániť ${item.title} z košíka`}
                  onClick={() => update(removePublicCartItem(items, key))}
                >
                  Odstrániť
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <section aria-label="Prehľad cien" className={styles.priceOverview}>
        <h2>Prehľad cien</h2>
        <dl className={styles.totals} aria-live="polite">
          {publicPriceBreakdownLines({
            subtotalCents: totals.subtotalCents,
            shippingCents: null,
          }).map((line) => (
            <div className={styles.totalLine} key={line.key}>
              <dt>{line.key === "products" ? `${line.label} (${totals.count} ks)` : line.label}</dt>
              <dd>
                {line.cents === null
                  ? line.key === "shipping"
                    ? "Vypočíta sa v pokladni"
                    : "Medzisúčet + doprava"
                  : formatPreviewPrice(line.cents)}
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Doprava sa vypočíta v pokladni podľa krajiny a spôsobu doručenia, zľavový kupón sa zadáva
          tiež v pokladni. {PUBLIC_PRICE_NO_HIDDEN_FEES}
        </p>
        {shippingSettings &&
          (["SK", "CZ"] as const).map((country) => {
            const threshold = lowestPublicFreeShippingThreshold(
              getShippingMethods(shippingSettings, country),
            );
            if (threshold === null) return null;
            const remaining = threshold - totals.subtotalCents;
            return (
              <p key={country}>
                {remaining <= 0
                  ? `Pri doručení do krajiny ${country === "SK" ? "Slovensko" : "Česko"} môže byť doprava zadarmo — hranica ${formatPreviewPrice(threshold)} je dosiahnutá. Hranica sa posudzuje z hodnoty produktov po zľave z kupónu.`
                  : `Pri doručení do krajiny ${country === "SK" ? "Slovensko" : "Česko"} je doprava zadarmo od ${formatPreviewPrice(threshold)} — chýba vám ešte ${formatPreviewPrice(remaining)}. Hranica sa posudzuje z hodnoty produktov po zľave z kupónu.`}
              </p>
            );
          })}
        <p>{PUBLIC_PRICE_NO_DELIVERY_PROMISE}</p>
        <p>
          Predaj zatiaľ nie je spustený — objednať a zaplatiť sa bude dať po spustení obchodu.
          Podrobnosti: <Link href="/obchod/doprava-a-platba">Doprava a platba</Link>.
        </p>
      </section>
      <p className={styles.actions}>
        <Link href="/obchod/pokladna" className={styles.primaryLink}>
          Pokračovať do pokladne
        </Link>
        <Link href="/obchod" className={styles.secondaryLink}>
          Pokračovať v nákupe
        </Link>
      </p>
    </div>
  );
}
