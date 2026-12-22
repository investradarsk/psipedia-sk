import Link from "next/link";
import type { SiteTrafficReport } from "@/lib/site-analytics-report";
import type { SitePageTrafficReport } from "@/lib/site-analytics-page-report";
import type { SiteEntryChannelReport } from "@/lib/site-analytics-attribution";
import { AdminSiteEntryChannelPanel } from "./admin-site-entry-channel-panel";
import { AdminSiteActionPanel } from "./admin-site-action-panel";
import type { SiteActionReport } from "@/lib/site-analytics-action-report";
import { AdminAnalyticsChart } from "./admin-analytics-chart-loader";
import { siteTrafficRows } from "@/lib/admin-analytics-chart-data";
import styles from "./admin-site-traffic-panel.module.css";

const numberFormat = new Intl.NumberFormat("sk-SK");

function SiteViewsChart({ report, id }: {
  report: Pick<SiteTrafficReport, "points" | "window">;
  id: string;
}) {
  const max = Math.max(1, ...report.points.map((point) => point.pageviews));
  const showLabel = (index: number) =>
    report.points.length <= 12 || index === 0 || index === report.points.length - 1
      || index % (report.points.length === 24 ? 4 : 5) === 0;

  return (
    <section className={styles.panel} aria-labelledby={id}>
      <div className={styles.chartHeader}>
        <div>
          <h3 id={id}>Vývoj zobrazení</h3>
          <p>{report.window === "all"
            ? "Graf za posledných 12 mesiacov; súčet zahŕňa aj staršie otvorenia."
            : "Hodinové alebo denné súčty (UTC)."}</p>
        </div>
      </div>
      <AdminAnalyticsChart
        rows={siteTrafficRows(report.points)}
        series={["pageviews"]}
        label="Graf počtu zobrazení stránok. Presné hodnoty sú v tabuľke."
        fallback={
          <div
            className={styles.chart}
            role="img"
            aria-label="Graf počtu zobrazení stránok. Presné hodnoty sú v tabuľke."
            style={{ gridTemplateColumns: `repeat(${report.points.length}, minmax(0, 1fr))` }}
          >
            {report.points.map((point, index) => (
              <div className={styles.column} key={point.key}>
                <div className={styles.bars} title={`${point.label}: ${point.pageviews} zobrazení`}>
                  <i className={styles.viewColor} style={{
                    height: `${point.pageviews ? Math.max(2, (point.pageviews / max) * 100) : 0}%`,
                  }} />
                </div>
                <span>{showLabel(index) ? point.label : ""}</span>
              </div>
            ))}
          </div>
        }
      />
      <details className={styles.exactTable}>
        <summary>Presné počty podľa obdobia</summary>
        <div className={styles.scroll}>
          <table>
            <thead>
              <tr><th scope="col">Obdobie</th><th scope="col">Zobrazenia</th></tr>
            </thead>
            <tbody>
              {report.points.map((point) => (
                <tr key={point.key}>
                  <th scope="row">{point.label}</th>
                  <td>{numberFormat.format(point.pageviews)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function SitePageDetail({ report, channels, actions }: {
  report: SitePageTrafficReport;
  channels?: SiteEntryChannelReport | null;
  actions?: SiteActionReport | null;
}) {
  const title = report.path === "/" ? "Úvodná stránka" : report.path;
  const previous = report.previousTotal;
  const difference = report.total === null || previous === null ? null : report.total - previous;
  return (
    <section id="detail-stranky" className={styles.detail} aria-labelledby="site-page-detail-title">
      <div className={styles.chartHeader}>
        <div>
          <h3 id="site-page-detail-title">Štatistiky stránky</h3>
          <Link className={styles.detailPath} href={report.path} target="_blank" rel="noopener noreferrer">{title}</Link>
        </div>
        <Link href={`/admin/nastavenia/statistiky?obdobie=${report.window}`} prefetch={false}>
          Zavrieť detail
        </Link>
      </div>
      {report.total === null ? (
        <p className={styles.empty}>Štatistiky tejto stránky sa nepodarilo načítať.</p>
      ) : (
        <>
          <div className={styles.grid}>
            <div className={styles.metric}>
              <span>Zobrazenia stránky za vybrané obdobie</span>
              <strong>{numberFormat.format(report.total)}</strong>
            </div>
            {previous !== null && difference !== null && (
              <div className={styles.metric}>
                <span>Predchádzajúce obdobie</span>
                <strong>{numberFormat.format(previous)}</strong>
                <small>
                  Zmena: {difference > 0 ? "+" : ""}{numberFormat.format(difference)} zobrazení
                </small>
              </div>
            )}
          </div>
          {previous !== null && (
            <p className={styles.footnote}>
              Porovnávame s predchádzajúcim rovnako dlhým blokom. Aktuálna hodina nemusí byť úplná.
            </p>
          )}
          <SiteViewsChart report={report} id="site-page-chart" />
          {channels && <AdminSiteEntryChannelPanel report={channels} perPage />}
          {actions && <AdminSiteActionPanel report={actions} perPage />}
        </>
      )}
    </section>
  );
}

export function AdminSiteTrafficPanel({ report, pageReport, channels, pageChannels, actions, pageActions }: {
  report: SiteTrafficReport;
  pageReport?: SitePageTrafficReport | null;
  channels?: SiteEntryChannelReport | null;
  pageChannels?: SiteEntryChannelReport | null;
  actions?: SiteActionReport | null;
  pageActions?: SiteActionReport | null;
}) {
  if (!report.available) {
    return (
      <section className={styles.panel} data-admin-sitewide-analytics>
        <h2>Zobrazenia stránok</h2>
        <p className={styles.empty}>
          Počítadlo nie je aktívne. Vyžaduje pripravenú migráciu D1 č. 0168
          a zapnutie vlastného merania.
        </p>
      </section>
    );
  }

  return (
    <section className={styles.root} data-admin-sitewide-analytics>
      <div className={styles.header}>
        <h2>Zobrazenia stránok</h2>
        <p>
          Vlastné súhrnné počítadlo Psipedie. Bez cookies, identifikátorov
          návštevníkov a Google Analytics.
        </p>
      </div>

      <div className={styles.metrics}>
        <div className={styles.metric}>
          <span>Zobrazenia za vybrané obdobie</span>
          <strong data-site-pageview-total>
            {report.pageviews === null ? "—" : numberFormat.format(report.pageviews)}
          </strong>
          <small>Počet zaznamenaných otvorení verejných stránok</small>
        </div>
      </div>

      <SiteViewsChart report={report} id="site-views-chart" />

      {channels && <AdminSiteEntryChannelPanel report={channels} />}

      {actions && <AdminSiteActionPanel report={actions} />}

      {pageReport && <SitePageDetail report={pageReport} channels={pageChannels} actions={pageActions} />}

      <section className={styles.panel}>
        <h3>Najnavštevovanejšie stránky</h3>
        {report.topPages.length === 0 ? (
          <p className={styles.empty}>Zatiaľ žiadne zobrazenia.</p>
        ) : (
          <ol className={styles.rankings}>
            {report.topPages.map((row) => (
              <li key={row.path}>
                <div className={styles.rankTarget}>
                  <Link href={`/admin/nastavenia/statistiky?obdobie=${report.window}&stranka=${encodeURIComponent(row.path)}#detail-stranky`} prefetch={false}>
                    {row.path === "/" ? "Úvodná stránka" : row.path}
                  </Link>
                  <Link className={styles.publicPageLink} href={row.path} target="_blank" rel="noopener noreferrer"
                    aria-label={`Otvoriť verejnú stránku ${row.path}`}>
                    Verejná stránka ↗
                  </Link>
                </div>
                <strong>{numberFormat.format(row.pageviews)}×</strong>
              </li>
            ))}
          </ol>
        )}
      </section>

      <p className={styles.footnote}>
        Počítame otvorenia verejných stránok, nie počet ľudí.
        Bez údajov o konkrétnych návštevníkoch sa opakované otvorenia
        započítavajú a automatizované požiadavky môžu ovplyvniť výsledky.
      </p>
    </section>
  );
}
