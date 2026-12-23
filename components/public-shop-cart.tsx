"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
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
import styles from "./public-shop-cart.module.css";

/**
 * Browser-only public cart. Items persist in localStorage on this device;
 * nothing is sent to a server, supplier or payment provider. Checkout is
 * intentionally absent until the owner launches the sale.
 */
const STORAGE_KEY = "psipedia-public-cart-v1";
const CART_EVENT = "psipedia-public-cart-changed";

function readCart(): PublicCartItem[] {
  try {
    return parseStoredPublicCart(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function writeCart(items: PublicCartItem[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage may be unavailable; the cart then lives only in this tab.
  }
  window.dispatchEvent(new Event(CART_EVENT));
}

export function usePublicCart() {
  const [items, setItems] = useState<PublicCartItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sync = () => setItems(readCart());
    sync();
    setReady(true);
    window.addEventListener(CART_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CART_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = useCallback((next: PublicCartItem[]) => {
    setItems(next);
    writeCart(next);
  }, []);

  return { items, ready, update };
}

export function PublicCartLink() {
  const { items, ready } = usePublicCart();
  const { count } = publicCartTotals(items);
  return (
    <Link href="/obchod/kosik" className={styles.cartLink}>
      Košík{ready && count > 0 ? ` (${count})` : ""}
    </Link>
  );
}

export function AddToPublicCart({ product }: { product: PublicShopProduct }) {
  const { items, update } = usePublicCart();
  const [variant, setVariant] = useState(product.variants[0] ?? "");
  const [quantity, setQuantity] = useState(1);
  const [personalization, setPersonalization] = useState("");
  const [added, setAdded] = useState(false);

  const add = () => {
    update(addPublicCartItem(items, product, { variant, quantity, personalization }));
    setAdded(true);
  };

  return (
    <div className={styles.addBox}>
      <label>
        Variant
        <select value={variant} onChange={(event) => setVariant(event.target.value)}>
          {product.variants.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
      <label>
        Množstvo
        <input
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
        />
      </label>
      <button type="button" onClick={add} disabled={!variant}>
        Pridať do košíka
      </button>
      {added && (
        <p role="status">
          Pridané. <Link href="/obchod/kosik">Pozrieť košík</Link>
        </p>
      )}
    </div>
  );
}

export function PublicCartView({ products }: { products: PublicShopProduct[] }) {
  const { items, ready, update } = usePublicCart();
  const [reconciled, setReconciled] = useState(false);

  useEffect(() => {
    if (!ready || reconciled) return;
    setReconciled(true);
    const next = reconcilePublicCart(items, products);
    if (JSON.stringify(next) !== JSON.stringify(items)) update(next);
  }, [ready, reconciled, items, products, update]);

  if (!ready) return <p>Načítavam košík…</p>;
  if (!items.length) {
    return (
      <p>
        Košík je prázdny. <Link href="/obchod">Prezrieť produkty</Link>
      </p>
    );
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
              <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <div className={styles.itemBody}>
                <Link href={`/obchod/${item.slug}`}>
                  <strong>{item.title}</strong>
                </Link>
                {item.personalization && <span>Meno: {item.personalization}</span>}
                <label>
                  Variant
                  <select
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
                    type="number"
                    min={0}
                    max={99}
                    value={item.quantity}
                    onChange={(event) =>
                      update(setPublicCartQuantity(items, key, Number(event.target.value)))
                    }
                  />
                </label>
                <span>
                  {formatPreviewPrice(item.priceCents)} / ks · spolu{" "}
                  {formatPreviewPrice(item.priceCents * item.quantity)}
                </span>
                <button type="button" onClick={() => update(removePublicCartItem(items, key))}>
                  Odstrániť
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className={styles.total}>
        Medzisúčet ({totals.count} ks): <strong>{formatPreviewPrice(totals.subtotalCents)}</strong>
      </p>
      <p>
        Doprava sa pripočíta v pokladni. Predaj zatiaľ nie je spustený — objednať a zaplatiť sa bude
        dať po spustení obchodu.
      </p>
      <p>
        <Link href="/obchod/pokladna">Pokračovať do pokladne</Link>
      </p>
    </div>
  );
}
