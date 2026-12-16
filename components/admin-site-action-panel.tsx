import type { SiteActionReport } from "@/lib/site-analytics-action-report";
import type { SiteAnalyticsAction } from "@/lib/site-analytics-action";
import styles from "./admin-site-traffic-panel.module.css";

const format = new Intl.NumberFormat("sk-SK");
const labels: Record<SiteAnalyticsAction, string> = {
  "event-registration": "Klik na registráciu podujatia",
  "related-content": "Klik na súvisiaci obsah",
  affiliate: "Klik na partnerský odkaz",
};

export function AdminSiteActionPanel({ report, perPage = false }: {
  report: SiteActionReport;
  perPage?: boolean;
}) {
  const title = perPage ? "Kliky z tejto stránky" : "Kliky na vybrané odkazy";
  return (
    <section className={styles.panel} aria-labelledby={perPage ? "page-action-title" : "site-action-title"}>
      <h3 id={perPage ? "page-action-title" : "site-action-title"}>{title}</h3>
      {!report.available ? (
        <p className={styles.empty}>Prehľad kliknutí sa nepodarilo načítať. Počítadlo zobrazení je samostatné.</p>
      ) : (
        <>
          <ul className={styles.rankings}>
            {report.counts.map(({ action, clicks }) => (
              <li key={action}><span>{labels[action]}</span><strong>{format.format(clicks)}×</strong></li>
            ))}
          </ul>
          <p className={styles.footnote}>
            Počítame zaznamenané kliknutia, nie dokončené registrácie, nákupy ani jednotlivých ľudí.
          </p>
        </>
      )}
    </section>
  );
}
