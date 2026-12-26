import {
  SHOP_ANALYTICS_EVENTS,
  SHOP_ANALYTICS_FORBIDDEN_FIELDS,
  SHOP_ANALYTICS_SAMPLE,
  formatSamplePercent,
  funnelStepPercent,
} from "@/lib/shop-analytics-plan";
import styles from "./admin-shop-analytics.module.css";

// Návrh analytiky obchodu: udalosti bez osobných údajov, nič sa neodosiela
// tretím stranám a meranie nie je zapnuté. Čísla sú len ukážka.
export function AdminShopAnalytics() {
  return (
    <section className={styles.panel}>
      <h2>Analytika obchodu (návrh, meranie nie je zapnuté)</h2>
      <p>
        Pripravené udalosti nesú len údaje o produkte a dni — žiadne meno, e-mail, adresa, IP ani
        meno psa z personalizácie. Hodnoty prechádzajú prísnou kontrolou (slug, deň, krajina SK/CZ,
        dodávateľ, číselné rozsahy) a udalosť vznikne len so súhlasom s analytikou; nákup až po
        spustení predaja. Nič sa neodosiela tretím stranám.
      </p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Ukážkové čísla (nie skutočné dáta)</h3>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Krok</th>
                  <th scope="col">Počet</th>
                  <th scope="col">Z predchádzajúceho</th>
                </tr>
              </thead>
              <tbody>
                {SHOP_ANALYTICS_SAMPLE.map((row, index) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td>{row.count}</td>
                    <td>
                      {index === 0
                        ? "—"
                        : formatSamplePercent(
                            funnelStepPercent(row.count, SHOP_ANALYTICS_SAMPLE[index - 1].count),
                          )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article className={styles.card}>
          <h3>Udalosti pripravené na zapnutie</h3>
          <ul className={styles.events}>
            {SHOP_ANALYTICS_EVENTS.map((event) => (
              <li key={event.id}>
                <strong>{event.title}</strong> ({event.id}) — {event.when}. Polia:{" "}
                {event.fields.join(", ")}. Stav: {event.status}.
              </li>
            ))}
          </ul>
          <p className={styles.forbidden}>
            Nikdy sa nemeria: {SHOP_ANALYTICS_FORBIDDEN_FIELDS.join(", ")}.
          </p>
        </article>
      </div>
    </section>
  );
}
