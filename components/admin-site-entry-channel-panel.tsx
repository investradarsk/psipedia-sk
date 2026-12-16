import type { SiteEntryChannelReport } from "@/lib/site-analytics-attribution";
import type { SiteEntryChannel } from "@/lib/site-analytics-channel";
import styles from "./admin-site-traffic-panel.module.css";

const format = new Intl.NumberFormat("sk-SK");
const labels: Record<SiteEntryChannel, string> = {
  google: "Google",
  facebook: "Facebook (podľa odkazujúceho webu)",
  "facebook-tagged": "Facebook (označené odkazy Psipedie)",
  other: "Iné weby",
  "direct-unknown": "Priamy alebo neznámy zdroj",
};

export function AdminSiteEntryChannelPanel({ report, perPage = false }: {
  report: SiteEntryChannelReport;
  perPage?: boolean;
}) {
  const title = perPage ? "Zdroje vstupov na túto stránku" : "Zdroje vstupov na web";
  const nonzero = report.counts.filter((row) => row.entryViews > 0);
  return (
    <section className={styles.panel} aria-labelledby={perPage ? "page-entry-channels" : "site-entry-channels"}>
      <h3 id={perPage ? "page-entry-channels" : "site-entry-channels"}>{title}</h3>
      {!report.available ? (
        <p className={styles.empty}>Zdroje návštevnosti sa nepodarilo načítať. Počítadlo zobrazení je samostatné.</p>
      ) : (
        <>
          {nonzero.length > 0 ? (
            <ul className={styles.rankings}>
              {nonzero.map(({ channel, entryViews }) => (
                <li key={channel}><span>{labels[channel]}</span><strong>{format.format(entryViews)}×</strong></li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>Za toto obdobie nemáme zaznamenané žiadne vstupy so zdrojom.</p>
          )}
          <p className={styles.footnote}>
            Iba nové vstupné otvorenia, nie ďalšie prekliky v rámci webu ani počet ľudí.
            Pri starších zobrazeniach nebol zdroj zaznamenaný; nepočítame ich ako priame.
          </p>
        </>
      )}
    </section>
  );
}
