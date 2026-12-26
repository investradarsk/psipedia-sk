import { FULFILLMENT_STATUS_LABELS, type FulfillmentStatus } from "@/lib/shop-order-lifecycle";
import { demoShipments, type DemoOrder, type DemoDispatch } from "@/lib/shop-private-orders";
import styles from "./shop-demo-shipment-tracker.module.css";

const date = new Intl.DateTimeFormat("sk-SK", {
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Bratislava",
});
const action: Record<FulfillmentStatus, string> = {
  not_sent: "Čaká na prípravu",
  sent_to_provider: "Odovzdať do výroby",
  in_production: "Začať výrobu",
  shipped: "Odovzdať kuriérovi",
  delivered: "Potvrdiť doručenie",
  problem: "Nahlásiť problém",
};

type Props = {
  order: DemoOrder;
  disabled?: boolean;
  onShipment?: (id: string, supplier: DemoDispatch["supplier"], status: FulfillmentStatus) => void;
};
export function DemoShipmentTracker({ order, disabled, onShipment }: Props) {
  if (order.state !== "ready") return null;
  const shipments = demoShipments(order);
  return (
    <div className={styles.tracker} aria-live="polite">
      <strong>
        Skúšobné zásielky · {shipments.filter((s) => s.status === "delivered").length} z{" "}
        {shipments.length} doručených
      </strong>
      {shipments.map(({ supplier, quantity, lines, status, events, next }) => (
        <section key={supplier} className={styles.parcel} aria-label={"Zásielka " + supplier}>
          <div className={styles.heading}>
            <strong>
              {supplier} · {quantity} ks
            </strong>
            <span data-state={status}>{FULFILLMENT_STATUS_LABELS[status]}</span>
          </div>
          <p>{lines.map((line) => line.title).join(" · ")}</p>
          {events.length > 0 && (
            <details>
              <summary>Priebeh zásielky ({events.length})</summary>
              {events.map((event, i) => (
                <div className={styles.event} key={i}>
                  <time dateTime={event.at}>{date.format(new Date(event.at))}</time>
                  {FULFILLMENT_STATUS_LABELS[event.status]}
                </div>
              ))}
            </details>
          )}
          {onShipment && next.length > 0 && (
            <div className={styles.buttons}>
              {next.map((target) => (
                <button
                  type="button"
                  disabled={disabled}
                  key={target}
                  onClick={() => onShipment(order.id, supplier, target)}
                >
                  {status === "problem" ? "Vyriešiť problém" : action[target]}
                </button>
              ))}
            </div>
          )}
        </section>
      ))}
      <small>Ide o simuláciu. Výroba ani doručenie sa nespustia.</small>
    </div>
  );
}
