"use client";

import { PublicShopNotice } from "@/components/public-shop-notice";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { publicVariantPrice, type PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  addPublicCartItem,
  changePublicCartVariant,
  movePublicCartItemToSaved,
  parseStoredPublicCart,
  publicCartItemKey,
  publicCartTotals,
  reconcilePublicCart,
  removePublicCartItem,
  restoreSavedPublicCartItem,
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
const SAVED_STORAGE_KEY = "psipedia-public-cart-saved-v1";
const CART_EVENT = "psipedia-public-cart-changed";

function writeStored(key: string, items: PublicCartItem[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Storage may be unavailable; the cart then lives only in this tab.
  }
  window.dispatchEvent(new Event(CART_EVENT));
}

function writeCart(items: PublicCartItem[]) {
  writeStored(STORAGE_KEY, items);
}

const snapshotCaches = new Map<
  string,
  { raw: string | null | undefined; items: PublicCartItem[] }
>();

function storedSnapshot(key: string): PublicCartItem[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    raw = null;
  }
  const cached = snapshotCaches.get(key);
  if (!cached || cached.raw !== raw) {
    const items = parseStoredPublicCart(raw);
    snapshotCaches.set(key, { raw, items });
    return items;
  }
  return cached.items;
}

function cartSnapshot(): PublicCartItem[] {
  return storedSnapshot(STORAGE_KEY);
}

function savedSnapshot(): PublicCartItem[] {
  return storedSnapshot(SAVED_STORAGE_KEY);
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

/** Save-for-later list; browser-only like the cart, excluded from totals. */
function useSavedForLater() {
  const saved = useSyncExternalStore(subscribeCart, savedSnapshot, () => EMPTY_CART);
  const updateSaved = useCallback((next: PublicCartItem[]) => {
    writeStored(SAVED_STORAGE_KEY, next);
  }, []);
  return { saved, updateSaved };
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

/**
 * Quantity field that keeps a local draft while typing: clearing the field
 * to type a new number must not remove the item (empty used to commit 0).
 * Only whole numbers 1–99 commit; an empty/invalid draft reverts on blur.
 */
function QuantityInput({
  value,
  ariaLabel,
  onCommit,
}: {
  value: number;
  ariaLabel?: string;
  onCommit: (quantity: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={ariaLabel}
      inputMode="numeric"
      enterKeyHint="done"
      type="number"
      min={1}
      max={99}
      value={draft ?? value}
      onChange={(event) => {
        setDraft(event.target.value);
        const parsed = Number(event.target.value);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 99) onCommit(parsed);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export function AddToPublicCart({ product }: { product: PublicShopProduct }) {
  const { items, update } = usePublicCart();
  const [variant, setVariant] = useState(product.variants[0] ?? "");
  const [quantity, setQuantity] = useState(1);
  const [personalization, setPersonalization] = useState("");
  const [added, setAdded] = useState<"" | "ok" | "capped" | "full">("");

  const add = () => {
    const next = addPublicCartItem(items, product, { variant, quantity, personalization });
    const before = publicCartTotals(items).count;
    const after = publicCartTotals(next).count;
    update(next);
    // Never claim success when the cart cap silently dropped the item.
    setAdded(after === before ? "full" : after - before < quantity ? "capped" : "ok");
  };

  return (
    <div className={styles.addBox}>
      {product.variantPrices && (
        <strong aria-live="polite">
          Vybraný variant za {formatPreviewPrice(publicVariantPrice(product, variant))}
        </strong>
      )}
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
        <QuantityInput value={quantity} onCommit={setQuantity} />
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
      <button type="button" onClick={add} disabled={!variant}>
        Pridať do košíka
      </button>
      {added === "ok" && (
        <p role="status">
          Pridané. <Link href="/obchod/kosik">Pozrieť košík</Link>
        </p>
      )}
      {added === "capped" && (
        <p role="status">
          V košíku je už najvyššie množstvo tejto položky (99 ks), viac sa nepridalo.{" "}
          <Link href="/obchod/kosik">Pozrieť košík</Link>
        </p>
      )}
      {added === "full" && (
        <p role="alert">
          Košík je plný, položka sa nepridala. Odstráňte z košíka inú položku a skúste to znova.{" "}
          <Link href="/obchod/kosik">Pozrieť košík</Link>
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
  const { saved, updateSaved } = useSavedForLater();
  const [notice, setNotice] = useState("");
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const reconciled = useRef(false);
  // Tlačidlo, ktoré položku odstránilo/presunulo, z DOM zmizne; bez presunu
  // focusu by klávesnicový používateľ skončil na začiatku stránky a o
  // výsledku by sa nedozvedel. Oznámenie preto dostane aj focus.
  const announce = (text: string, moveFocus: boolean) => {
    setNotice(text);
    // Focus presúvame len pri ovládaní klávesnicou/čítačkou; pri dotyku by
    // stránka zbytočne odskočila na oznámenie hore.
    if (moveFocus) requestAnimationFrame(() => noticeRef.current?.focus());
  };
  const keyboardActivated = (event: React.MouseEvent) => event.detail === 0;

  useEffect(() => {
    if (!ready || reconciled.current) return;
    reconciled.current = true;
    const next = reconcilePublicCart(items, products);
    if (JSON.stringify(next) !== JSON.stringify(items)) update(next);
    const nextSaved = reconcilePublicCart(saved, products);
    if (JSON.stringify(nextSaved) !== JSON.stringify(saved)) updateSaved(nextSaved);
  }, [ready, items, saved, products, update, updateSaved]);

  if (!ready) return <p>Načítavam košík…</p>;

  const saveForLater = (item: PublicCartItem, moveFocus: boolean) => {
    const result = movePublicCartItemToSaved(items, saved, publicCartItemKey(item));
    if (!result.moved) {
      announce("Uložené na neskôr je plné, položka zostáva v košíku.", moveFocus);
      return;
    }
    update(result.items);
    updateSaved(result.saved);
    announce(`„${item.title}“ je uložené na neskôr a nepočíta sa do súčtu košíka.`, moveFocus);
  };

  const restoreSaved = (item: PublicCartItem, moveFocus: boolean) => {
    const result = restoreSavedPublicCartItem(items, saved, publicCartItemKey(item));
    if (!result.moved) {
      announce("Košík je plný, položka zostáva uložená na neskôr.", moveFocus);
      return;
    }
    update(result.items);
    updateSaved(result.saved);
    announce(`„${item.title}“ je späť v košíku.`, moveFocus);
  };

  const removeItem = (item: PublicCartItem, moveFocus: boolean) => {
    update(removePublicCartItem(items, publicCartItemKey(item)));
    announce(`„${item.title}“ je odstránené z košíka.`, moveFocus);
  };

  const removeSaved = (item: PublicCartItem, moveFocus: boolean) => {
    updateSaved(removePublicCartItem(saved, publicCartItemKey(item)));
    announce(`„${item.title}“ je odstránené z uložených na neskôr.`, moveFocus);
  };

  const savedSection = saved.length > 0 && (
    <section aria-label="Uložené na neskôr" className={styles.saved}>
      <h2>Uložené na neskôr ({saved.length})</h2>
      <p>Tieto položky nie sú v košíku a nepočítajú sa do jeho súčtu ani do pokladne.</p>
      <ul className={styles.items}>
        {saved.map((item) => {
          const key = publicCartItemKey(item);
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
                <span>
                  Variant: {item.variant} · {item.quantity} ks
                  {item.personalization ? ` · Meno: ${item.personalization}` : ""}
                </span>
                <span className={styles.itemPrice}>{formatPreviewPrice(item.priceCents)} / ks</span>
                <span className={styles.itemActions}>
                  <button
                    type="button"
                    aria-label={`Vrátiť ${item.title} do košíka`}
                    onClick={(event) => restoreSaved(item, keyboardActivated(event))}
                  >
                    Vrátiť do košíka
                  </button>
                  <button
                    type="button"
                    aria-label={`Odstrániť ${item.title} z uložených na neskôr`}
                    onClick={(event) => removeSaved(item, keyboardActivated(event))}
                  >
                    Odstrániť
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );

  if (!items.length) {
    return (
      <div className={styles.cartEmpty}>
        <PublicShopNotice kind="cart-empty" />
        {notice && (
          <p role="status" ref={noticeRef} tabIndex={-1} className={styles.notice}>
            {notice}
          </p>
        )}
        {savedSection}
      </div>
    );
  }

  const totals = publicCartTotals(items);
  const productFor = (item: PublicCartItem) =>
    products.find((product) => product.slug === item.slug);

  return (
    <div className={styles.cart}>
      {notice && (
        <p role="status" ref={noticeRef} tabIndex={-1} className={styles.notice}>
          {notice}
        </p>
      )}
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
                  <QuantityInput
                    ariaLabel={`Množstvo produktu ${item.title}`}
                    value={item.quantity}
                    onCommit={(quantity) => update(setPublicCartQuantity(items, key, quantity))}
                  />
                </label>
                <span className={styles.itemPrice}>
                  {formatPreviewPrice(item.priceCents)} / ks · spolu{" "}
                  <strong>{formatPreviewPrice(item.priceCents * item.quantity)}</strong>
                </span>
                <span className={styles.itemActions}>
                  <button
                    type="button"
                    aria-label={`Uložiť ${item.title} na neskôr`}
                    onClick={(event) => saveForLater(item, keyboardActivated(event))}
                  >
                    Uložiť na neskôr
                  </button>
                  <button
                    type="button"
                    aria-label={`Odstrániť ${item.title} z košíka`}
                    onClick={(event) => removeItem(item, keyboardActivated(event))}
                  >
                    Odstrániť
                  </button>
                </span>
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
      {savedSection}
    </div>
  );
}
