import {
  PROMOTION_RULES,
  SAMPLE_VOUCHERS,
  VOUCHER_RULES,
  formatVoucherEur,
  summarizeVouchers,
  voucherStateAt,
} from "@/lib/shop-gift-vouchers";
import styles from "./admin-shop-vouchers.module.css";

// Darčekové poukazy a akcie — návrh evidencie a pravidiel. Žiadne skutočné
// kódy sa negenerujú ani nepredávajú; ukážky sú označené UKAZKA.
export function AdminShopVouchers() {
  const today = new Date().toISOString().slice(0, 10);
  const summary = summarizeVouchers(SAMPLE_VOUCHERS, today);
  return (
    <section className={styles.panel}>
      <h2>Darčekové poukazy a akcie (návrh)</h2>
      <p>
        Evidencia poukazov a pravidlá akcií sú pripravené ako návrh. Kým predaj nie je spustený,
        žiadne kódy sa negenerujú, nepredávajú ani neposielajú zákazníkom — záznamy nižšie sú len
        ukážka evidencie.
      </p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Evidencia poukazov (ukážka)</h3>
          <ul className={styles.list}>
            {SAMPLE_VOUCHERS.map((voucher) => (
              <li key={voucher.id}>
                {voucher.id}: hodnota {formatVoucherEur(voucher.valueCents)}, zostáva{" "}
                {formatVoucherEur(voucher.remainingCents)}, platnosť {voucher.validFrom} –{" "}
                {voucher.validUntil}, stav {voucherStateAt(voucher, today)}
              </li>
            ))}
          </ul>
          <p className={styles.note}>
            Platných poukazov: {summary.counts.platný}, nevyčerpaná hodnota platných:{" "}
            {formatVoucherEur(summary.outstandingCents)}. Skutočná evidencia vznikne až po spustení
            predaja a platieb, s maskovanými kódmi a serverovým úložiskom.
          </p>
        </article>
        <article className={styles.card}>
          <h3>Pravidlá poukazov</h3>
          <ul className={styles.list}>
            {VOUCHER_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
        <article className={styles.card}>
          <h3>Pravidlá akcií</h3>
          <ul className={styles.list}>
            {PROMOTION_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
}
