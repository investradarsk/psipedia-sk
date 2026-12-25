import {
  FULFILLMENT_STATUS_LABELS,
  FULFILLMENT_TRANSITIONS,
  ORDER_LIFECYCLE_RULES,
  ORDER_STATUS_LABELS,
  ORDER_TRANSITIONS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_TRANSITIONS,
  SAMPLE_DUPLICATE_EVENT,
  SAMPLE_ORDER_LIFECYCLE,
  applyProviderEvent,
} from "@/lib/shop-order-lifecycle";
import styles from "./admin-shop-order-lifecycle.module.css";

// Životný cyklus objednávky — návrh stavového modelu. Nič sa neodosiela
// ani neukladá; ukážková objednávka je označená UKAZKA a skutočné
// objednávky, platby ani webhooky dodávateľov zatiaľ neexistujú.
export function AdminShopOrderLifecycle() {
  const duplicate = applyProviderEvent(SAMPLE_ORDER_LIFECYCLE, SAMPLE_DUPLICATE_EVENT);
  const providerLabels = { printify: "Printify", printful: "Printful" } as const;
  return (
    <section className={styles.panel}>
      <h2>Životný cyklus objednávky (návrh)</h2>
      <p>
        Stavový model objednávky a idempotentné spracovanie udalostí dodávateľov Printify a Printful
        sú pripravené ako návrh. Kým predaj nie je spustený, nič sa neodosiela dodávateľom, neukladá
        ani neplatí — ukážka nižšie je len vysvetlenie modelu.
      </p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Tri oddelené stavy</h3>
          <ul className={styles.list}>
            <li>
              Platba:{" "}
              {Object.entries(PAYMENT_TRANSITIONS)
                .map(
                  ([from, targets]) =>
                    `${PAYMENT_STATUS_LABELS[from as keyof typeof PAYMENT_STATUS_LABELS]} → ${
                      targets.length
                        ? targets.map((target) => PAYMENT_STATUS_LABELS[target]).join(" / ")
                        : "koniec"
                    }`,
                )
                .join("; ")}
              .
            </li>
            <li>
              Objednávka:{" "}
              {Object.entries(ORDER_TRANSITIONS)
                .map(
                  ([from, targets]) =>
                    `${ORDER_STATUS_LABELS[from as keyof typeof ORDER_STATUS_LABELS]} → ${
                      targets.length
                        ? targets.map((target) => ORDER_STATUS_LABELS[target]).join(" / ")
                        : "koniec"
                    }`,
                )
                .join("; ")}
              .
            </li>
            <li>
              Výroba a doručenie zásielky:{" "}
              {Object.entries(FULFILLMENT_TRANSITIONS)
                .map(
                  ([from, targets]) =>
                    `${
                      FULFILLMENT_STATUS_LABELS[from as keyof typeof FULFILLMENT_STATUS_LABELS]
                    } → ${
                      targets.length
                        ? targets.map((target) => FULFILLMENT_STATUS_LABELS[target]).join(" / ")
                        : "koniec"
                    }`,
                )
                .join("; ")}
              .
            </li>
          </ul>
          <p className={styles.note}>
            Platba, objednávka a výroba sú oddelené stavy: každá zásielka má vlastný stav výroby,
            takže časť objednávky od Printify môže byť ešte vo výrobe, kým časť od Printful už
            cestuje k zákazníkovi.
          </p>
        </article>
        <article className={styles.card}>
          <h3>Ukážková objednávka {SAMPLE_ORDER_LIFECYCLE.orderId}</h3>
          <ul className={styles.list}>
            <li>Platba: {PAYMENT_STATUS_LABELS[SAMPLE_ORDER_LIFECYCLE.payment]}</li>
            <li>Objednávka: {ORDER_STATUS_LABELS[SAMPLE_ORDER_LIFECYCLE.order]}</li>
            {SAMPLE_ORDER_LIFECYCLE.shipments.map((shipment) => (
              <li key={shipment.id}>
                Zásielka {shipment.id} ({providerLabels[shipment.provider]}):{" "}
                {FULFILLMENT_STATUS_LABELS[shipment.status]}
              </li>
            ))}
          </ul>
          <p className={styles.note}>
            Udalosť Printful {SAMPLE_DUPLICATE_EVENT.providerEventId} už bola spracovaná. Jej
            opakované spracovanie vráti „{duplicate.result}“ a nič nezmení — duplicitná udalosť
            dodávateľa je bezpečná a stav zásielky sa neposunie ani nevráti späť.
          </p>
        </article>
        <article className={styles.card}>
          <h3>Pravidlá prechodov a udalostí</h3>
          <ul className={styles.list}>
            {ORDER_LIFECYCLE_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <p className={styles.note}>
            Skutočné spracovanie vznikne až po spustení predaja, napojení tokenov Printify a
            Printful a serverovom úložisku; dovtedy je toto len návrh bez akýchkoľvek volaní API.
          </p>
          <a className={styles.link} href="#eshop-reklamacie">
            Sledovanie zásielok a reklamácie
          </a>
        </article>
      </div>
    </section>
  );
}
