"use client";

import { useState } from "react";
import {
  demoOrderPhase,
  demoOrderSummary,
  demoNextStates,
  type DemoDispatch,
  DEMO_ORDER_LABELS,
  DEMO_ORDER_STATES,
  demoOrderGroups,
  MAX_DEMO_ORDERS,
  type DemoOrder,
  type DemoOrderState,
} from "@/lib/shop-private-orders";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { DemoShipmentTracker } from "./shop-demo-shipment-tracker";
import styles from "./admin-shop-demo-orders.module.css";

type Filter = ReturnType<typeof demoOrderPhase> | "all";
type Props = {
  orders: readonly DemoOrder[];
  persistent?: boolean;
  disabled?: boolean;
  onShipment: (
    id: string,
    supplier: DemoDispatch["supplier"],
    status: DemoDispatch["status"],
  ) => void;
  onStatus: (id: string, state: DemoOrderState) => void;
  onRemove: (id: string) => void;
};
const dateFormatter = new Intl.DateTimeFormat("sk-SK", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Bratislava",
});
const price = (cents: number | null) => (cents === null ? "Neznáma" : formatPreviewPrice(cents));

export function AdminShopDemoOrders({
  orders,
  onStatus,
  onShipment,
  onRemove,
  persistent = false,
  disabled = false,
}: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const query = search.trim().toLocaleLowerCase("sk");
  const visible = orders.filter(
    (order) =>
      (filter === "all" || demoOrderPhase(order) === filter) &&
      (!query ||
        [
          order.id,
          ...order.lines.flatMap((line) => [line.title, line.supplier, line.dog, line.owner]),
        ].some((value) => value.toLocaleLowerCase("sk").includes(query))),
  );
  return (
    <details className={styles.panel}>
      <summary>Testovacie objednávky ({orders.length})</summary>
      <p className={styles.notice}>
        DEMO ·{" "}
        {persistent
          ? "Testovacie objednávky zostanú uložené aj po obnovení stránky. Používaj iba vymyslené mená."
          : "Objednávky sú iba v pamäti tejto stránky. Obnovením zmiznú."}{" "}
        Neobsahujú adresu, e-mail ani telefón. Nič sa neplatí ani neposiela dodávateľom.
      </p>
      <div className={styles.metrics}>
        <div>
          <span>Objednávky</span>
          <strong>{orders.length}</strong>
        </div>
        <div>
          <span>Na kontrolu grafiky</span>
          <strong>
            {orders.filter((order) => order.state === "new" || order.state === "artwork").length}
          </strong>
        </div>
        <div>
          <span>Pripravené na test výroby</span>
          <strong>{orders.filter((order) => demoOrderPhase(order) === "ready").length}</strong>
        </div>
      </div>
      <div className={styles.tools}>
        <label>
          Hľadať objednávky
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Číslo, produkt, dodávateľ, meno psa"
          />
        </label>
        <label>
          Stav objednávky
          <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
            <option value="all">Všetky</option>
            <option value="processing">Vo výrobe alebo na ceste</option>
            <option value="issue">Problém so zásielkou</option>
            <option value="delivered">Doručené</option>
            {DEMO_ORDER_STATES.map((state) => (
              <option key={state} value={state}>
                {DEMO_ORDER_LABELS[state]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {orders.length >= MAX_DEMO_ORDERS && (
        <p role="status">
          Dosiahnutý limit {MAX_DEMO_ORDERS} testovacích objednávok. Odstráň niektoré testy.
        </p>
      )}
      {!visible.length && (
        <p className={styles.empty}>
          {orders.length
            ? "Žiadna objednávka nezodpovedá filtru."
            : "Zatiaľ nemáš testovaciu objednávku. Vyskúšaj nákup v košíku nižšie."}
        </p>
      )}
      <ul className={styles.orders}>
        {visible.map((order) => (
          <li key={order.id}>
            <div className={styles.row}>
              <div>
                <h3>{order.id}</h3>
                <span>
                  {dateFormatter.format(new Date(order.createdAt))} ·{" "}
                  {order.country === "SK" ? "Slovensko" : "Česko"}
                </span>
              </div>
              <strong className={styles.status}>{demoOrderSummary(order)}</strong>
            </div>
            <div className={styles.amounts}>
              <span>
                Produkty: <b>{price(order.subtotalCents)}</b>
              </span>
              {order.discountCents > 0 && (
                <span>
                  Kupón {order.couponCode}: <b>−{price(order.discountCents)}</b>
                </span>
              )}
              <span>
                Doprava: <b>{price(order.shippingCents)}</b>
                {order.shippingName && <> · {order.shippingName}</>}
              </span>
              <span>
                Spolu (test): <b>{price(order.totalCents)}</b>
              </span>
            </div>
            <details className={styles.detail}>
              <summary>Príprava podľa dodávateľa</summary>
              {demoOrderGroups(order).map((group) => (
                <section key={group.supplier} className={styles.group}>
                  <h4>
                    {group.supplier} · {group.quantity} ks
                  </h4>
                  <ul>
                    {group.lines.map((line) => (
                      <li key={line.id}>
                        <strong>
                          {line.quantity}× {line.title}
                        </strong>
                        <span>
                          {line.variant} · {price(line.cents)} / ks
                        </span>
                        <span>
                          Produkt {line.productId} · variant {line.variantKey}
                        </span>
                        <span>
                          Personalizácia: {[line.owner, line.dog].filter(Boolean).join(" & ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p>
                Nejde o hotové tlačové podklady. Pred skutočným odoslaním bude potrebná kontrola
                grafiky, cien a dostupnosti.
              </p>
            </details>
            <DemoShipmentTracker order={order} disabled={disabled} onShipment={onShipment} />
            <div className={styles.actions}>
              {demoNextStates(order).length > 0 && (
                <label>
                  Zmeniť stav
                  <select
                    disabled={disabled}
                    aria-label={`Zmeniť stav ${order.id}`}
                    value={order.state}
                    onChange={(event) => onStatus(order.id, event.target.value as DemoOrderState)}
                  >
                    {[order.state, ...demoNextStates(order)].map((state) => (
                      <option key={state} value={state}>
                        {DEMO_ORDER_LABELS[state]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {confirmId === order.id ? (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    className={styles.remove}
                    onClick={() => {
                      onRemove(order.id);
                      setConfirmId(null);
                    }}
                  >
                    Potvrdiť odstránenie
                  </button>
                  <button type="button" onClick={() => setConfirmId(null)}>
                    Ponechať test
                  </button>
                </>
              ) : (
                <button type="button" disabled={disabled} onClick={() => setConfirmId(order.id)}>
                  Odstrániť test
                </button>
              )}
            </div>
            <small>Platba: {order.payment ?? "–"} · neprebehla · Dodávateľ: neodoslané</small>
          </li>
        ))}
      </ul>
    </details>
  );
}
