"use client";
import {
  AdminShopCheckoutForm,
  CheckoutDetailsSummary,
  DemoSteps,
  DemoPaymentPicker,
  CancelDemo,
  type CheckoutShippingSelection,
} from "./admin-shop-checkout-form";
import { sampleDelivery, type DemoPayment } from "@/lib/shop-demo-options";
import { getShippingMethods, quoteShipping } from "@/lib/private-shop-shipping";
import type { CheckoutDetails } from "@/lib/shop-private-checkout";
import { motifTitle } from "@/lib/shop-motif-series";
import { customerVariant } from "@/lib/shop-customer-labels";

import { useId, useState } from "react";
import { downloadLocalPhotoDraft, type LocalPhotoDraft } from "@/lib/shop-private-photo";
import type { SharedShopProduct } from "@/lib/shop-share-preview";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import {
  SHOP_CART_MAX_NAME,
  SHOP_CART_MAX_QUANTITY,
  validCartQuantity,
} from "@/lib/shop-private-cart";
import styles from "./admin-shop-storefront-preview.module.css";
import share from "./shop-share-preview.module.css";

export type SharedLine = {
  id: string;
  product: SharedShopProduct;
  variant: string;
  owner: string;
  dog: string;
  photo: string | null;
  photoDraft?: LocalPhotoDraft;
  quantity: number;
};
export type SharedReceipt = { shipping: string; payment: DemoPayment; deliveryCents: number };
export type SharedOrder = SharedReceipt & {
  cancelled?: boolean;
  id: string;
  lines: { title: string; variant: string; quantity: number }[];
  subtotal: number;
  time: string;
};
export const demoCartLimit = 20;
export const demoOrderLimit = 20;
export function sharedPrice(p: SharedShopProduct, variant: string) {
  return p.variantPrices ? (p.variantPrices[p.variants.indexOf(variant)] ?? null) : p.priceCents;
}
export const demoSubtotal = (lines: SharedLine[]) =>
  lines.reduce(
    (sum, line) => sum + (sharedPrice(line.product, line.variant) ?? 0) * line.quantity,
    0,
  );
export const demoCount = (lines: SharedLine[]) =>
  lines.reduce((sum, line) => sum + line.quantity, 0);
export function validDemoCart(lines: SharedLine[]) {
  return (
    lines.length > 0 &&
    lines.length <= demoCartLimit &&
    lines.every(
      (line) =>
        (sharedPrice(line.product, line.variant) ?? 0) > 0 &&
        line.product.variants.includes(line.variant) &&
        validCartQuantity(line.quantity) &&
        line.dog.trim().length > 0 &&
        line.dog.length <= SHOP_CART_MAX_NAME &&
        line.owner.length <= SHOP_CART_MAX_NAME &&
        (!line.product.photoPersonalization || !!line.photo),
    )
  );
}

export function ShopQuantity({
  value, onChange, unit, disabled = false,
}: {
  value: number;
  onChange: (quantity: number) => void;
  unit: number | null;
  disabled?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && !validCartQuantity(Number(draft));
  function step(delta: number) {
    setDraft(null);
    if (validCartQuantity(value + delta)) onChange(value + delta);
  }
  return (
    <div className={share.quantityBlock}>
      <label htmlFor={id}>Množstvo</label>
      <div className={share.quantityRow}>
        <div className={share.stepper}>
          <button type="button" aria-label="Ubrať kus" disabled={disabled || value <= 1}
            onClick={() => step(-1)}>−</button>
          <input id={id} type="number" inputMode="numeric" min={1} max={SHOP_CART_MAX_QUANTITY}
            disabled={disabled} value={draft ?? value} aria-invalid={invalid}
            aria-describedby={invalid ? id + "-hint" : undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              if (validCartQuantity(e.target.valueAsNumber)) onChange(e.target.valueAsNumber);
            }}
            onBlur={() => setDraft(null)}
          />
          <button type="button" aria-label="Pridať kus"
            disabled={disabled || value >= SHOP_CART_MAX_QUANTITY}
            onClick={() => step(1)}>+</button>
        </div>
        {unit !== null && (
          <div className={share.linePrice} aria-live="polite" aria-atomic="true">
            <small>{value} × {formatPreviewPrice(unit)}</small>
            <strong>Spolu {formatPreviewPrice(unit * value)}</strong>
          </div>
        )}
      </div>
      {invalid && <small id={id + "-hint"} role="status">
        Zadajte 1 až {SHOP_CART_MAX_QUANTITY} kusov. Zatiaľ platí posledné platné množstvo.
      </small>}
    </div>
  );
}

function LinePicture({ line }: { line: SharedLine }) {
  const { product, variant, photo } = line;
  const matches = product.variantImageIndexes?.[product.variants.indexOf(variant)] ?? [];
  const [failed, setFailed] = useState<string[]>([]);
  const url = photo || matches.map((i) => product.images[i]).find((src) => src && !failed.includes(src));
  if (!url || failed.includes(url)) return null;
  return (
    <img className={photo ? share.localProof : share.variantThumb} src={url}
      alt={photo ? "Pracovný fotomotív v košíku" : motifTitle(product) + " · " + customerVariant(variant)}
      referrerPolicy="no-referrer" onError={() => setFailed((old) => [...old, url])}
    />
  );
}

export function SharedCart({
  lines,
  onChange,
  onCheckout,
  onBrowse,
  onOpen,
  canOrder,
}: {
  lines: SharedLine[];
  onChange: (lines: SharedLine[]) => void;
  onCheckout: () => void;
  onBrowse: () => void;
  onOpen: (p: SharedShopProduct) => void;
  canOrder: boolean;
}) {
  const [removed, setRemoved] = useState<{ line: SharedLine; index: number } | null>(null);
  const patch = (id: string, value: Partial<SharedLine>) =>
    onChange(lines.map((line) => (line.id === id ? { ...line, ...value } : line)));
  return (
    <section className={share.demoPane} aria-label="Skúšobný košík">
      <DemoSteps step={0} />
      <h1>Váš košík</h1>
      <p>Skúšobný nákup. Údaje zostávajú v pamäti tejto stránky.</p>
      {removed && (
        <div className={share.undo} role="status">
          <span>Odstránené · {motifTitle(removed.line.product)} · {removed.line.dog}</span>
          <button type="button" onClick={() => {
            const restored = lines.slice();
            restored.splice(removed.index, 0, removed.line);
            onChange(restored);
            setRemoved(null);
          }}>Vrátiť do košíka</button>
        </div>
      )}
      {!lines.length ? (
        <>
          <p>V košíku zatiaľ nič nie je.</p>
          <button className={styles.primary} onClick={onBrowse}>
            Pokračovať v nakupovaní
          </button>
        </>
      ) : (
        <>
          {lines.map((line, index) => (
            <article key={line.id} className={share.cartLine}>
              <button className={share.textButton} onClick={() => onOpen(line.product)}>
                {motifTitle(line.product)}
              </button>
              <LinePicture line={line} />
              <label>
                Variant
                <select
                  aria-label="Variant"
                  value={line.variant}
                  disabled={!!line.photo}
                  onChange={(e) => patch(line.id, { variant: e.target.value })}
                >
                  {line.product.variants.map((v) => (
                    <option key={v} value={v} disabled={!sharedPrice(line.product, v)}>
                      {customerVariant(v)}
                    </option>
                  ))}
                </select>
              </label>
              <ShopQuantity value={line.quantity} unit={sharedPrice(line.product, line.variant)}
                onChange={(quantity) => patch(line.id, { quantity })} />
              {line.photoDraft && (
                <button type="button" onClick={() => downloadLocalPhotoDraft(line.photoDraft!)}>
                  Stiahnuť pracovný PNG ({line.photoDraft.width} × {line.photoDraft.height} px)
                </button>
              )}
              {line.photo ? (
                <p>
                  Motív: {line.dog}
                  {line.owner ? " · " + line.owner : ""}. Fotomotív je uložený iba dočasne. Pre iný
                  variant ho vytvorte znova.
                </p>
              ) : (
                <div className={share.formGrid}>
                  <label>
                    Meno psa
                    <input
                      value={line.dog}
                      maxLength={SHOP_CART_MAX_NAME}
                      onChange={(e) => patch(line.id, { dog: e.target.value })}
                    />
                  </label>
                  <label>
                    Meno majiteľa (nepovinné)
                    <input
                      value={line.owner}
                      maxLength={SHOP_CART_MAX_NAME}
                      onChange={(e) => patch(line.id, { owner: e.target.value })}
                    />
                  </label>
                </div>
              )}

              <button
                className={share.back}
                onClick={() => {
                  setRemoved({ line, index });
                  onChange(lines.filter((l) => l.id !== line.id));
                }}
              >
                Odstrániť
              </button>
            </article>
          ))}
          <div className={share.summary}>
            <strong>Medzisúčet {formatPreviewPrice(demoSubtotal(lines))}</strong>
            <p>Dopravu a platbu si môžete vyskúšať bez reálnej objednávky.</p>
            <button
              className={styles.primary}
              disabled={!validDemoCart(lines) || !canOrder}
              onClick={onCheckout}
            >
              Pokračovať na skúšobnú pokladňu
            </button>
            {!validDemoCart(lines) && (
              <p role="status">Skontrolujte varianty a mená pred pokračovaním.</p>
            )}
            {!canOrder && (
              <p role="status">Limit skúšobných objednávok bol dosiahnutý. Obnovte náhľad.</p>
            )}
            <button className={share.back} onClick={onBrowse}>
              Pokračovať v nakupovaní
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function SharedCheckout({
  lines,
  onBack,
  onFinish,
}: {
  lines: SharedLine[];
  onBack: () => void;
  onFinish: (receipt: SharedReceipt) => void;
}) {
  const [details, setDetails] = useState<CheckoutDetails | null>(null);
  const [selection, setSelection] = useState<CheckoutShippingSelection | null>(null);
  const [editing, setEditing] = useState(true);
  const [payment, setPayment] = useState<DemoPayment>("Karta");
  const [confirmed, setConfirmed] = useState(false);
  const country = details?.delivery.country ?? "";
  const method = getShippingMethods(sampleDelivery, country).find(
    (m) => m.id === selection?.methodId,
  );
  const quote = method
    ? quoteShipping(sampleDelivery, country, method.id, demoSubtotal(lines))
    : null;
  const review = !!(!editing && details && method && quote);
  return (
    <section aria-label="Skúšobná pokladňa" className={share.demoPane}>
      <DemoSteps step={review ? 2 : 1} />
      <h1>Pokladňa</h1>
      {!review || !details || !method || !quote ? (
        <AdminShopCheckoutForm
          initial={details}
          initialShipping={selection}
          shippingSettings={sampleDelivery}
          subtotalCents={demoSubtotal(lines)}
          onBack={onBack}
          onSubmit={(next, shipping) => {
            setDetails(next);
            setSelection(shipping);
            setEditing(false);
            setConfirmed(false);
            window.scrollTo({ top: 0 });
          }}
        />
      ) : (
        <>
          <CheckoutDetailsSummary details={details} onEdit={() => setEditing(true)} />
          <DemoPaymentPicker value={payment} onChange={setPayment} shared />
          <h2>Zhrnutie nákupu</h2>
          <ul className={share.orderList}>
            {lines.map((line) => (
              <li key={line.id}>
                <LinePicture line={line} />
                {motifTitle(line.product)} · {customerVariant(line.variant)} × {line.quantity} ·{" "}
                {formatPreviewPrice((sharedPrice(line.product, line.variant) ?? 0) * line.quantity)}
                <div>
                  {line.dog}
                  {line.owner ? " · " + line.owner : ""}
                </div>
              </li>
            ))}
          </ul>
          <strong>Medzisúčet {formatPreviewPrice(demoSubtotal(lines))}</strong>
          <p>
            {method.title} · {formatPreviewPrice(quote.priceCents)}
          </p>
          <h2>Spolu {formatPreviewPrice(quote.totalCents)}</h2>
          <label className={share.check}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{" "}
            Rozumiem, že ide iba o simuláciu.
          </label>
          <div className={share.actions}>
            <button className={share.back} onClick={onBack}>
              Späť do košíka
            </button>
            <button
              className={styles.primary}
              disabled={!confirmed || !validDemoCart(lines)}
              onClick={() =>
                onFinish({ shipping: method.title, payment, deliveryCents: quote.priceCents })
              }
            >
              Vytvoriť skúšobnú objednávku
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function SharedAccount({
  onCancel,
  orders,
  signedIn,
  onSignIn,
  onSignOut,
  onBrowse,
}: {
  orders: SharedOrder[];
  onCancel: (id: string) => Promise<boolean>;
  signedIn: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onBrowse: () => void;
}) {
  return (
    <section className={share.demoPane} aria-label="Skúšobný účet">
      <h1>Môj účet</h1>
      <p>
        Účet a história objednávok sú iba ukážka v tomto okne. Nevytvára sa skutočný účet a
        nepožadujeme heslo ani osobné údaje.
      </p>
      {signedIn ? (
        <div className={share.address}>
          <strong>Testovací zákazník</strong>
          <span>demo@example.invalid</span>
          <button className={share.back} onClick={onSignOut}>
            Odhlásiť demo účet
          </button>
        </div>
      ) : (
        <button className={styles.primary} onClick={onSignIn}>
          Vyskúšať registráciu / prihlásenie
        </button>
      )}
      <h2>História skúšobných objednávok</h2>
      {!orders.length ? (
        <p>Zatiaľ nemáte skúšobné objednávky.</p>
      ) : (
        orders.map((order) => (
          <article className={share.cartLine} key={order.id}>
            <strong>
              {order.id} · {order.cancelled ? "Objednávka zrušená" : "Simulácia dokončená"}
            </strong>
            <small>{order.time}</small>
            <ul className={share.orderList}>
              {order.lines.map((line, index) => (
                <li key={index}>
                  {line.title} · {customerVariant(line.variant)} × {line.quantity}
                </li>
              ))}
            </ul>
            <span>
              {order.shipping} · {order.payment}
            </span>
            <strong>Spolu {formatPreviewPrice(order.subtotal + order.deliveryCents)}</strong>
            {!order.cancelled && <CancelDemo onCancel={() => onCancel(order.id)} />}
            <small>Žiadna zásielka ani platba nebola vytvorená.</small>
          </article>
        ))
      )}
      <button className={share.back} onClick={onBrowse}>
        Späť do obchodu
      </button>
    </section>
  );
}
