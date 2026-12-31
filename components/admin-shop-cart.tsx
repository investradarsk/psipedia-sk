"use client";
import { DemoPaymentPicker, CancelDemo, DemoSteps } from "./admin-shop-checkout-form";
import { sampleDelivery, type DemoPayment } from "@/lib/shop-demo-options";
import { customerVariant } from "@/lib/shop-customer-labels";

import { useEffect, useState, useRef } from "react";
import type { ShopPreviewProduct } from "@/lib/shop-supplier-preview";
import {
  SHOP_CART_MAX_NAME,
  SHOP_CART_MAX_QUANTITY,
  canReviewCart,
  cartCount,
  cartCurrentProduct,
  cartDraft,
  cartLineIsCurrent,
  cartLineSubtotal,
  cartSubtotal,
  cartVariantsForProduct,
  cartVariantPrice,
  createCartLine,
  editCartLine,
  validCartQuantity,
  type ShopCartDraft,
  type ShopCartLine,
} from "@/lib/shop-private-cart";
import {
  downloadLocalPhotoDraft,
  downloadLocalManifest,
  localPrintManifest,
} from "@/lib/shop-private-photo";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { createDemoOrder, type DemoOrder } from "@/lib/shop-private-orders";
import { DEMO_COUPONS, evaluateDemoCoupon } from "@/lib/shop-private-coupons";
import { initialPhotoForVariant } from "@/lib/shop-detail-selection";
import type { CheckoutDetails } from "@/lib/shop-private-checkout";
import {
  getShippingMethods,
  quoteShipping,
  type ShopShippingSettings,
} from "@/lib/private-shop-shipping";
import {
  AdminShopCheckoutForm,
  CheckoutDetailsSummary,
  type CheckoutShippingSelection,
} from "./admin-shop-checkout-form";
import styles from "./admin-shop-cart.module.css";

type Props = {
  lines: ShopCartLine[];
  products?: readonly ShopPreviewProduct[];
  shippingSettings?: ShopShippingSettings;
  onChange: (lines: ShopCartLine[]) => void;
  onContinue: () => void;
  onRecordDemo: (order: DemoOrder) => boolean | Promise<boolean>;
  persistent?: boolean;
  storageError?: string;
  demoCapacity: boolean;
  onShowOrders: () => void;
  onCancel: (id: string) => Promise<boolean>;
  initialCheckout?: CheckoutDetails | null;
  customerName?: string;
  routeStage?: "cart" | "checkout";
  onRouteStage?: (stage: "cart" | "checkout") => void;
};
type Edit = { id: string; draft: ShopCartDraft };
const EMPTY_SHIPPING: ShopShippingSettings = { revision: 0, methods: [] };
type Stage = "cart" | "checkout" | "review" | "complete";

function CartPhoto({ src, title }: { src: string; title: string }) {
  const [unavailable, setUnavailable] = useState(false);
  return unavailable ? null : (
    // eslint-disable-next-line @next/next/no-img-element -- Verified real supplier photo.
    <img
      className={styles.cartPhoto}
      src={src}
      alt={"Produktový náhľad: " + title}
      referrerPolicy="no-referrer"
      onError={() => setUnavailable(true)}
    />
  );
}
/** Protected Admin modal. Only the synthetic order snapshot is passed to the test recorder. */
export function AdminShopCart({
  lines,
  products,
  onChange,
  onContinue,
  onRecordDemo,
  demoCapacity,
  onShowOrders,
  onCancel,
  initialCheckout,
  customerName,
  persistent = false,
  storageError = "",
  shippingSettings: configured,
  routeStage,
  onRouteStage,
}: Props) {
  const shippingSettings =
    configured && !configured.methods.length && configured.revision === 0
      ? sampleDelivery
      : (configured ?? EMPTY_SHIPPING);
  const [checking,setChecking]=useState(false);
  const [report,setReport]=useState<{cart:WeakSet<ShopCartLine[]>;results:string[]}|null>(null);
  async function checkDrafts(){
    if(checking)return;
    setChecking(true);
    const results:string[]=[];
    try{
      for(const line of lines){
        if(!line.photo && !line.photoDraft)continue;
        let verified=false;
        try{
          verified=!!(line.photoDraft && current(line) && await localPrintManifest(line.photoDraft,line));
        }catch{ /* Missing or unreadable local file. */ }
        results.push(line.title+" · "+line.supplier+" · "+line.quantity+" ks · "+
          (verified?"PNG a variant sa zhodujú":"vyžaduje kontrolu variantu alebo tlačovej plochy"));
      }
      setReport({cart:new WeakSet([lines]),results});
    }finally{setChecking(false)}
  }
  const [payment, setPayment] = useState<DemoPayment>("Karta");
  const [decline, setDecline] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const container = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<Stage>("cart");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const [checkoutDetails, setCheckoutDetails] = useState<CheckoutDetails | null>(
    initialCheckout ?? null,
  );
  const [shippingSelection, setShippingSelection] = useState<CheckoutShippingSelection | null>(
    null,
  );
  const [couponInput, setCouponInput] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [couponError, setCouponError] = useState("");
  const subtotalCents = cartSubtotal(lines);
  const couponEvaluation = appliedCouponCode
    ? evaluateDemoCoupon(appliedCouponCode, subtotalCents)
    : null;
  const discountCents = couponEvaluation?.ok ? couponEvaluation.discountCents : 0;
  const discountedSubtotalCents = subtotalCents - discountCents;
  const shippingCountry =
    checkoutDetails?.delivery.country ??
    (stage === "complete" ? shippingSelection?.country : undefined);
  const availableMethods = shippingCountry
    ? getShippingMethods(shippingSettings, shippingCountry)
    : [];
  const selectedMethod =
    shippingSelection && shippingSelection.country === shippingCountry
      ? availableMethods.find((method) => method.id === shippingSelection.methodId)
      : undefined;
  const currentQuote =
    selectedMethod && shippingCountry
      ? quoteShipping(shippingSettings, shippingCountry, selectedMethod.id, discountedSubtotalCents)
      : null;
  const shippingReady = Boolean(currentQuote) || (!availableMethods.length && !shippingSelection);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const modal = node.closest("dialog");
    if (modal) modal.scrollTop = 0;
    else if (routeStage) window.scrollTo({ top: 0 });
  }, [stage, routeStage]);
  const current = (line: ShopCartLine) => !products || cartLineIsCurrent(line, products);
  const ready = canReviewCart(lines) && lines.every(current);
  const itemCount = cartCount(lines);
  useEffect(() => {
    if (!routeStage) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (routeStage === "cart") setStage("cart");
      else if (ready) setStage((previous) => (previous === "cart" ? "checkout" : previous));
    });
    return () => {
      active = false;
    };
  }, [routeStage, ready]);
  function goCart() {
    setStage("cart");
    onRouteStage?.("cart");
  }

  function changeQuantity(line: ShopCartLine, quantity: number) {
    if (!validCartQuantity(quantity)) return;
    if (editing && editing.id === line.id) {
      setEditing({ ...editing, draft: { ...editing.draft, quantity } });
      return;
    }
    onChange(lines.map((item) => (item.id === line.id ? { ...item, quantity } : item)));
    setError("");
  }
  function beginEdit(line: ShopCartLine) {
    setError("");
    setEditing({ id: line.id, draft: cartDraft(line) });
  }
  function updateDraft(patch: Partial<ShopCartDraft>) {
    setEditing((value) => (value ? { ...value, draft: { ...value.draft, ...patch } } : value));
  }
  function saveEdit(line: ShopCartLine) {
    if (!editing || editing.id !== line.id) return;
    if (line.photo && editing.draft.variant !== line.variantKey) {
      setError("Pre iný variant vytvorte fotomotív znova v detaile produktu.");
      return;
    }
    const product = products ? cartCurrentProduct(line, products) : undefined;
    const edited = products
      ? product
        ? createCartLine(product, editing.draft, line.id, line.photo)
        : null
      : editCartLine(line, editing.draft);
    if (!edited) {
      setError(
        "Skontrolujte variant, meno psa, počet kusov a aktuálnu cenu. Produkt môže byť už nedostupný.",
      );
      return;
    }
    onChange(
      lines.map((item) =>
        item.id === line.id
          ? {
              ...edited,
              title: line.title,
              ...(line.photoDraft ? { photoDraft: line.photoDraft } : {}),
            }
          : item,
      ),
    );
    setEditing(null);
    setError("");
  }
  function remove(lineId: string) {
    onChange(lines.filter((line) => line.id !== lineId));
    if (editing?.id === lineId) setEditing(null);
    setError("");
    goCart();
  }
  function applyCoupon() {
    const evaluated = evaluateDemoCoupon(couponInput, subtotalCents);
    if (!evaluated.ok) {
      setCouponError(evaluated.message);
      return;
    }
    setAppliedCouponCode(evaluated.coupon.code);
    setCouponInput("");
    setCouponError("");
  }
  function removeCoupon() {
    setAppliedCouponCode(null);
    setCouponError("");
  }
  function review() {
    if (ready && !editing) {
      setStage("checkout");
      onRouteStage?.("checkout");
      setError("");
    }
  }
  async function complete() {
    if (stage !== "review" || !ready || !checkoutDetails || !shippingReady || !demoCapacity) return;
    if (appliedCouponCode && !couponEvaluation?.ok) {
      setError("Testovací kupón už pre tento košík neplatí. Vráťte sa do košíka a odstráňte ho.");
      return;
    }
    if (payment === "Karta" && decline) {
      setDecline(false);
      setError(
        "Skúšobná platba bola zamietnutá. Objednávka nevznikla. Skúste to znova alebo zmeňte spôsob platby.",
      );
      return;
    }
    setError("");
    const order = createDemoOrder({
      id: "DEMO-" + crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      lines,
      country: checkoutDetails.delivery.country,
      shippingName: selectedMethod?.title ?? null,
      quote: currentQuote,
      coupon: couponEvaluation?.ok
        ? { code: couponEvaluation.coupon.code, discountCents: couponEvaluation.discountCents }
        : null,
    });
    if (submitting) return;
    setSubmitting(true);
    let recorded = false;
    try {
      recorded = !!order && (await onRecordDemo({ ...order, payment }));
    } catch {
      recorded = false;
    } finally {
      setSubmitting(false);
    }
    if (!order || !recorded) {
      setError(
        "Testovaciu objednávku sa nepodarilo zaznamenať. Skontrolujte košík a limit testov.",
      );
      return;
    }
    setOrderId(order.id);
    setCheckoutDetails(null);
    setStage("complete");
  }

  return (
    <section ref={container} className={styles.cart} aria-label="Testovací objednávkový proces">
      <DemoSteps step={["cart", "checkout", "review", "complete"].indexOf(stage)} />
      <p className={styles.banner}>
        <strong>DEMO · Neverejný obchod.</strong> Bez úhrady a výroby. Dodaciu adresu neukladáme.{" "}
        {persistent
          ? "Použite vymyslené mená. Údaje z potlače uvidí správca."
          : "Testovací záznam ostáva iba v pamäti stránky."}
      </p>
      {storageError && <p role="alert">{storageError}</p>}
      {customerName && (
        <p className={styles.banner}>
          Skúšobné konto: <strong>{customerName}</strong> · záznam sa zobrazí v jeho testovacej
          histórii.
        </p>
      )}
      {stage === "cart" ? (
        <>
          <h3 className={styles.heading}>
            Obsah košíka <small>({itemCount} ks)</small>
          </h3>
          {!lines.length ? (
            <p className={styles.empty}>Košík je zatiaľ prázdny.</p>
          ) : (
            <ul className={styles.lines}>
              {lines.map((line, index) => {
                const product = products ? cartCurrentProduct(line, products) : undefined;
                const editForLine = editing && editing.id === line.id ? editing : null;
                const options = products
                  ? product
                    ? cartVariantsForProduct(product)
                    : []
                  : line.variants;
                const selectedKey = editForLine?.draft.variant ?? "";
                const editPrice =
                  product && editForLine ? cartVariantPrice(product, selectedKey) : line.cents;
                const lineName = line.title + " (" + (index + 1) + ")";
                const selectedValue = line.variantKey.startsWith("id:")
                  ? line.variantKey.slice(3)
                  : line.variant;
                const photo =
                  line.photo ?? (product ? initialPhotoForVariant(product, selectedValue) : "");
                return (
                  <li key={line.id} className={styles.line}>
                    <div className={styles.productLine}>
                      {photo && <CartPhoto key={photo} src={photo} title={line.title} />}
                      <div className={styles.description}>
                        <h4>{line.title}</h4>
                        {line.photoDraft && (
                          <p>
                            <button
                              type="button"
                              onClick={() => downloadLocalPhotoDraft(line.photoDraft!)}
                            >
                              Stiahnuť pracovný PNG ({line.photoDraft.width} ×{" "}
                              {line.photoDraft.height} px)
                            </button>
                            {line.photoDraft.area && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const manifest = await localPrintManifest(
                                      line.photoDraft!,
                                      line,
                                    );
                                    if (!manifest) throw Error("manifest");
                                    downloadLocalManifest(manifest);
                                  } catch {
                                    setError(
                                      "Tlačový podklad sa nepodarilo overiť pre tento variant.",
                                    );
                                  }
                                }}
                              >
                                Stiahnuť údaje tlačového návrhu
                              </button>
                            )}
                          </p>
                        )}
                        <p>
                          {line.supplier} · {customerVariant(line.variant)} ·{" "}
                          {formatPreviewPrice(line.cents)} / ks
                        </p>
                        <p>
                          <strong>Meno psa:</strong> {line.dog}
                          {line.owner && (
                            <>
                              {" "}
                              · <strong>Meno majiteľa:</strong> {line.owner}
                            </>
                          )}
                        </p>
                        {!current(line) && (
                          <p className={styles.warning} role="status">
                            Cena alebo variant sa zmenili, prípadne produkt nie je dostupný. Upravte
                            položku alebo ju odstráňte.
                          </p>
                        )}
                      </div>
                    </div>
                    <div
                      className={styles.quantity}
                      role="group"
                      aria-label={"Počet kusov: " + lineName}
                    >
                      <button
                        type="button"
                        aria-label={"Znížiť počet: " + lineName}
                        disabled={(editForLine ? editForLine.draft.quantity : line.quantity) <= 1}
                        onClick={() =>
                          changeQuantity(
                            line,
                            (editForLine ? editForLine.draft.quantity : line.quantity) - 1,
                          )
                        }
                      >
                        −
                      </button>
                      <output aria-live="polite">
                        {editForLine ? editForLine.draft.quantity : line.quantity}
                      </output>
                      <button
                        type="button"
                        aria-label={"Zvýšiť počet: " + lineName}
                        disabled={
                          (editForLine ? editForLine.draft.quantity : line.quantity) >=
                          SHOP_CART_MAX_QUANTITY
                        }
                        onClick={() =>
                          changeQuantity(
                            line,
                            (editForLine ? editForLine.draft.quantity : line.quantity) + 1,
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                    <strong className={styles.amount}>
                      {formatPreviewPrice(cartLineSubtotal(line))}
                    </strong>
                    <div className={styles.itemActions}>
                      {!editForLine && (
                        <button
                          type="button"
                          disabled={Boolean(editing) || (Boolean(products) && !product)}
                          className={styles.light}
                          aria-label={"Upraviť položku: " + lineName}
                          onClick={() => beginEdit(line)}
                        >
                          Upraviť
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.light}
                        aria-label={"Odstrániť položku: " + lineName}
                        onClick={() => remove(line.id)}
                      >
                        Odstrániť
                      </button>
                    </div>
                    {editForLine && (
                      <form
                        className={styles.edit}
                        onSubmit={(event) => {
                          event.preventDefault();
                          saveEdit(line);
                        }}
                      >
                        {line.photo && (
                          <p>
                            Meno je súčasťou fotomotívu. Pre zmenu ho vytvorte znova v detaile
                            produktu.
                          </p>
                        )}
                        <label>
                          Meno majiteľa (nepovinné)
                          <input
                            maxLength={SHOP_CART_MAX_NAME}
                            readOnly={!!line.photo}
                            value={editForLine.draft.owner}
                            onChange={(e) => updateDraft({ owner: e.target.value })}
                          />
                        </label>
                        <label>
                          Meno psa
                          <input
                            maxLength={SHOP_CART_MAX_NAME}
                            required
                            readOnly={!!line.photo}
                            value={editForLine.draft.dog}
                            onChange={(e) => updateDraft({ dog: e.target.value })}
                          />
                        </label>
                        <label>
                          Variant
                          <select
                            aria-label="Variant"
                            disabled={!!line.photo}
                            value={options.some((v) => v.key === selectedKey) ? selectedKey : ""}
                            required
                            onChange={(e) => updateDraft({ variant: e.target.value })}
                          >
                            {!options.some((v) => v.key === selectedKey) && (
                              <option value="">Vyberte dostupný variant</option>
                            )}
                            {options.map((variant) => (
                              <option key={variant.key} value={variant.key}>
                                {customerVariant(variant.label)}
                              </option>
                            ))}
                          </select>
                        </label>
                        {editPrice !== line.cents && (
                          <p className={styles.warning}>
                            Nová cena za kus:{" "}
                            {editPrice !== null
                              ? formatPreviewPrice(editPrice)
                              : "ešte nie je určená"}
                            .
                          </p>
                        )}
                        <p className={styles.editHint}>
                          Zmeny sa do košíka započítajú po uložení úpravy.
                        </p>
                        {error && (
                          <p role="alert" className={styles.warning}>
                            {error}
                          </p>
                        )}
                        <div className={styles.actions}>
                          <button type="submit" className={styles.primary}>
                            Uložiť úpravu
                          </button>
                          <button
                            type="button"
                            className={styles.light}
                            onClick={() => {
                              setEditing(null);
                              setError("");
                            }}
                          >
                            Zrušiť
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <div className={styles.summary}>
            <span>Medzisúčet produktov</span>
            <strong aria-live="polite">{formatPreviewPrice(cartSubtotal(lines))}</strong>
            {appliedCouponCode && couponEvaluation?.ok && (
              <>
                <span>Testovací kupón {couponEvaluation.coupon.code}</span>
                <strong>−{formatPreviewPrice(discountCents)}</strong>
                <span>Produkty po zľave</span>
                <strong>{formatPreviewPrice(discountedSubtotalCents)}</strong>
              </>
            )}
            <p>Dopravu vypočítame podľa krajiny a zvoleného spôsobu v pokladni.</p>
            {lines.length>0 && getShippingMethods(shippingSettings,"SK").map(method=>{
              if(method.freeFromCents===null || !method.priceCents)return null;
              const left=method.freeFromCents-discountedSubtotalCents;
              return <p key={method.id}>SK · {method.title} · {left>0?"Do dopravy zdarma chýba "+formatPreviewPrice(left):"Doprava zdarma"}</p>;
            })}
            {lines.some(line=>line.photo || line.photoDraft) && <details>
              <summary>Kontrola podkladov pre výrobu</summary>
              <button type="button" disabled={checking || !!editing} onClick={checkDrafts}>
                {checking?"Kontrolujem…":"Overiť všetky fotomotívy"}
              </button>
              <p>Lokálna kontrola PNG a tlačovej plochy. Pred výrobou treba overiť bezpečné okraje, miesto výroby a platbu. Nič sa neodosiela.</p>
              {report && report.cart.has(lines) && ready && !editing && report.results.map((result,i)=><p key={i}>{result}</p>)}
              {!ready && <p>Skontrolujte položky košíka.</p>}
            </details>}
          </div>
          {lines.length > 0 &&
            (appliedCouponCode ? (
              <div className={styles.summary}>
                <span>
                  Použitý testovací kupón <strong>{appliedCouponCode}</strong>
                  {couponEvaluation && !couponEvaluation.ok && <> — {couponEvaluation.message}</>}
                </span>
                <button type="button" className={styles.light} onClick={removeCoupon}>
                  Odstrániť kupón
                </button>
              </div>
            ) : (
              <form
                className={styles.summary}
                onSubmit={(event) => {
                  event.preventDefault();
                  applyCoupon();
                }}
              >
                <label>
                  Testovací kupón (len DEMO)
                  <input
                    value={couponInput}
                    maxLength={40}
                    autoComplete="off"
                    placeholder={DEMO_COUPONS.map((coupon) => coupon.code).join(" / ")}
                    onChange={(event) => setCouponInput(event.target.value)}
                  />
                </label>
                <button type="submit" className={styles.light} disabled={!couponInput.trim()}>
                  Použiť kupón
                </button>
                {couponError && (
                  <p role="alert" className={styles.warning}>
                    {couponError}
                  </p>
                )}
              </form>
            ))}
          <div className={styles.actions}>
            <button type="button" className={styles.light} onClick={onContinue}>
              Pokračovať v prehliadaní
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={review}
              disabled={!ready || Boolean(editing)}
            >
              Pokračovať k pokladni
            </button>
          </div>
        </>
      ) : stage === "checkout" ? (
        <>
          {!ready && (
            <p role="alert" className={styles.warning}>
              Niektoré položky už nie sú aktuálne. Vráťte sa do košíka a skontrolujte ich.
            </p>
          )}
          <AdminShopCheckoutForm
            initial={checkoutDetails}
            initialShipping={shippingSelection}
            shippingSettings={shippingSettings}
            subtotalCents={subtotalCents}
            discountCents={discountCents}
            couponCode={couponEvaluation?.ok ? couponEvaluation.coupon.code : null}
            onBack={goCart}
            onSubmit={(details, shipping) => {
              if (ready) {
                setCheckoutDetails(details);
                setShippingSelection(shipping);
                setStage("review");
              }
            }}
          />
        </>
      ) : (
        <>
          <div className={styles.review}>
            <h3 className={styles.heading}>
              {cancelled
                ? "Objednávka zrušená"
                : stage === "complete"
                  ? "Simulácia dokončená"
                  : "Kontrola testovacej objednávky"}
            </h3>
            <p>
              {stage === "complete"
                ? cancelled
                  ? "Storno bolo zaznamenané. Nevznikla platba ani zásielka."
                  : "Test úspešne dokončený. Nič nebolo zaplatené ani odoslané. Záznam nájdete v testovacích objednávkach."
                : "Skontrolujte produkty, počet kusov, varianty a mená pred dokončením skúšobnej objednávky."}
            </p>
            {stage === "complete" && orderId && <p role="status">Číslo testu: {orderId}</p>}
            {stage === "review" && checkoutDetails && (
              <CheckoutDetailsSummary
                details={checkoutDetails}
                onEdit={() => setStage("checkout")}
              />
            )}
            {stage === "review" ? (
              <fieldset
                disabled={submitting}
                style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              >
                <DemoPaymentPicker
                  value={payment}
                  onChange={(value) => {
                    setPayment(value);
                    setDecline(false);
                    setError("");
                  }}
                />
                {payment === "Karta" && (
                  <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44 }}>
                    <input
                      type="checkbox"
                      checked={decline}
                      onChange={(event) => setDecline(event.target.checked)}
                      style={{ width: 20, height: 20, flex: "none" }}
                    />
                    Vyskúšať zamietnutie karty pri ďalšom pokuse
                  </label>
                )}
              </fieldset>
            ) : (
              <p>Spôsob platby · {payment} (simulácia)</p>
            )}
            <ul className={styles.reviewLines}>
              {lines.map((line) => (
                <li key={line.id}>
                  <div>
                    <strong>
                      {line.quantity}× {line.title}
                    </strong>
                    <p>
                      {customerVariant(line.variant)} · Meno psa: {line.dog}
                      {line.owner && " · Meno majiteľa: " + line.owner}
                    </p>
                  </div>
                  <strong>{formatPreviewPrice(cartLineSubtotal(line))}</strong>
                </li>
              ))}
            </ul>
            <div className={styles.summary}>
              <span>Medzisúčet produktov ({itemCount} ks)</span>
              <strong>{formatPreviewPrice(subtotalCents)}</strong>
              {couponEvaluation?.ok && (
                <>
                  <span>Testovací kupón {couponEvaluation.coupon.code}</span>
                  <strong>−{formatPreviewPrice(discountCents)}</strong>
                </>
              )}
              <span>Doprava{selectedMethod ? " · " + selectedMethod.title : ""}</span>
              <strong>
                {currentQuote ? formatPreviewPrice(currentQuote.priceCents) : "Neznáma"}
              </strong>
              <span>Produkty + doprava (test)</span>
              <strong>
                {currentQuote ? formatPreviewPrice(currentQuote.totalCents) : "Zatiaľ neznáme"}
              </strong>
              <p>
                Ide o pracovný súčet produktov a dopravy v EUR. Dane, ďalšie poplatky a platba nie
                sú v tomto teste spracované.
              </p>
            </div>
            {stage === "review" && !shippingReady && (
              <p role="alert" className={styles.warning}>
                Spôsob doručenia už nie je platný. Upravte dodacie údaje a vyberte aktuálny spôsob.
              </p>
            )}
            {!ready && (
              <p role="alert" className={styles.warning}>
                Niektoré položky už nie sú aktuálne. Vráťte sa do košíka a skontrolujte ich.
              </p>
            )}
            {stage === "review" && !demoCapacity && (
              <p role="alert" className={styles.warning}>
                Testovacie úložisko nie je pripravené alebo je plný limit. Skontrolujte správu
                e-shopu.
              </p>
            )}
            {stage === "review" && error && (
              <p role="alert" className={styles.warning}>
                {error}
              </p>
            )}
            <div className={styles.actions}>
              {stage === "review" && (
                <button
                  type="button"
                  className={styles.light}
                  disabled={submitting}
                  onClick={goCart}
                >
                  Späť do košíka
                </button>
              )}
              {stage === "review" ? (
                <button
                  type="button"
                  disabled={
                    submitting || !ready || !checkoutDetails || !shippingReady || !demoCapacity
                  }
                  className={styles.primary}
                  onClick={complete}
                >
                  {submitting ? "Spracúvam…" : "Objednať · bez platby"}
                </button>
              ) : (
                <>
                  {orderId && !cancelled && (
                    <CancelDemo
                      onCancel={async () => {
                        const ok = await onCancel(orderId);
                        if (ok) setCancelled(true);
                        return ok;
                      }}
                    />
                  )}
                  <button type="button" className={styles.light} onClick={onContinue}>
                    Ukončiť ukážku
                  </button>
                  <button type="button" className={styles.primary} onClick={onShowOrders}>
                    Prejsť na testovacie objednávky
                  </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
