import { trafficDay } from "@/lib/traffic-day";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { AdminTrafficDashboard } from "@/components/admin-traffic-dashboard";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { loadAdminTrafficReport, parseTrafficWindow } from "@/lib/admin-traffic-analytics";
import { loadSiteTrafficReport } from "@/lib/site-analytics-report";
import { loadSiteCategoryReport } from "@/lib/admin-site-category-report";
import { loadSiteEntryChannelReport } from "@/lib/site-analytics-attribution";
import { loadSiteActionReport } from "@/lib/site-analytics-action-report";
import { loadSitePageTrafficReport, parseSiteTrafficPage } from "@/lib/site-analytics-page-report";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AdminTrafficStatisticsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // Authentication must happen before any aggregated traffic query.
  const user = await requireAdminPageUser("/admin/nastavenia/statistiky");
  const query = await searchParams;
  const selected = query.den !== undefined || !query.obdobie ? "24h" : parseTrafficWindow(query.obdobie);
  const selectedPath = parseSiteTrafficPage(query.stranka);
  const now = new Date();
  const calendar = trafficDay(query.den, now);
  const day = selected === "24h" ? calendar : undefined;
  const [report, siteReport, categoryReport, pageReport, channels, pageChannels, actions, pageActions] = await Promise.all([
    loadAdminTrafficReport({ window: selected, now, day }),
    loadSiteTrafficReport({ window: selected, now, day }),
    loadSiteCategoryReport({ window: selected, now, day }),
    selectedPath !== null ? loadSitePageTrafficReport({ path: selectedPath, window: selected, now, day }) : null,
    loadSiteEntryChannelReport({ window: selected, now, day }),
    selectedPath !== null ? loadSiteEntryChannelReport({ path: selectedPath, window: selected, now, day }) : null,
    loadSiteActionReport({ window: selected, now, day }),
    selectedPath !== null ? loadSiteActionReport({ path: selectedPath, window: selected, now, day }) : null,
  ]);

  return (
    <AdminShell
      user={user}
      eyebrow="Nastavenia / Štatistiky"
      title="Štatistiky návštevnosti"
      description="Súhrnné počty zobrazení verejných stránok, ich vývoj a najnavštevovanejší obsah. Bez Google Analytics."
      actions={<Link href="/admin/nastavenia">Späť na nastavenia</Link>}
    >
      <AdminTrafficDashboard report={report} calendar={calendar} siteReport={siteReport} categoryReport={categoryReport}
        pageReport={pageReport} channels={channels} pageChannels={pageChannels}
        actions={actions} pageActions={pageActions} />
    </AdminShell>
  );
}
