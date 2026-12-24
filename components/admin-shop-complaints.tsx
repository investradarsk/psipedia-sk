import {
  COMPLAINT_RULES,
  SAMPLE_COMPLAINTS,
  SHOP_ORDER_STATUSES,
  summarizeComplaints,
} from "@/lib/shop-order-tracking";
import styles from "./admin-shop-vouchers.module.css";

// Sledovanie zásielok a reklamácie — návrh evidencie a pravidiel. Žiadne
// skutočné objednávky ani reklamácie zatiaľ neexistujú; ukážky sú UKAZKA.
export function AdminShopComplaints() {
  const summary = summarizeComplaints(SAMPLE_COMPLAINTS);
  return (
    <section className={styles.panel}>
      <h2>Sledovanie zásielok a reklamácie (návrh)</h2>
      <p>
        Verejná stránka /obchod/sledovanie-zasielky je za gate a formulár nič neodosiela. Evidencia
        reklamácií nižšie je len ukážka; skutočná vznikne až po spustení predaja so serverovým
        úložiskom a právnou kontrolou.
      </p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Reklamácie (ukážka)</h3>
          <ul className={styles.list}>
            {SAMPLE_COMPLAINTS.map((complaint) => (
              <li key={complaint.id}>
                {complaint.id} k objednávke {complaint.orderNumber}: {complaint.reason} — stav{" "}
                {complaint.status}
              </li>
            ))}
          </ul>
          <p className={styles.note}>
            Spolu {summary.total}, otvorených {summary.open}. Po spustení sa reklamácia páruje s
            objednávkou a výrobcom (Printify/Printful), zákazník dostáva informáciu o výsledku.
          </p>
        </article>
        <article className={styles.card}>
          <h3>Pravidlá reklamácií</h3>
          <ul className={styles.list}>
            {COMPLAINT_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
        <article className={styles.card}>
          <h3>Stavy objednávky pre zákazníka</h3>
          <ul className={styles.list}>
            {SHOP_ORDER_STATUSES.map((item) => (
              <li key={item.status}>{item.label}</li>
            ))}
          </ul>
          <p className={styles.note}>
            Stavy sa budú plniť z údajov Printify/Printful a dopravcov až po napojení skutočných
            objednávok; termíny sa zákazníkovi nesľubujú bez potvrdenia výrobcu.
          </p>
        </article>
      </div>
    </section>
  );
}
