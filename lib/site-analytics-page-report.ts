import type { TrafficDay } from "./traffic-day.ts";
import { env } from "cloudflare:workers";
import { articleReadHourBucket } from "@/lib/article-popularity";
import { trafficChartTimeline } from "@/lib/admin-traffic-analytics";
import { contentAnalyticsWindowStart } from "@/lib/content-analytics";
import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";
import type { SiteTrafficChartPoint, SiteTrafficWindow } from "@/lib/site-analytics-report";

type Bindings = { DB?: D1Database; SITE_ANALYTICS_ENABLED?: string };
type Row = { slot: string; pageviews: number };

export type SitePageTrafficReport = {
  path: string;
  window: SiteTrafficWindow;
  total: number | null;
  previousTotal: number | null;
  points: SiteTrafficChartPoint[];
};

const HOUR_MS = 60 * 60 * 1000;

export function parseSiteTrafficPage(value: unknown): string | null {
  return isSafeSiteAnalyticsPath(value) ? value : null;
}

/** Read-only drill-down. Call after the Admin route has authorized access. */
export async function loadSitePageTrafficReport(input: {
  path: string;
  window: SiteTrafficWindow;
  now?: Date;
  day?: TrafficDay;
  database?: D1Database | null;
}): Promise<SitePageTrafficReport> {
  const { path, window } = input;
  const now = input.now ?? new Date();
  const timeline = trafficChartTimeline(window, now, input.day).map(({ key, label }) => ({ key, label, pageviews: 0 }));
  const unavailable: SitePageTrafficReport = { path, window, total: null, previousTotal: null, points: timeline };
  if (!parseSiteTrafficPage(path)) return unavailable;

  const bindings = env as unknown as Bindings;
  if (input.database === undefined && bindings.SITE_ANALYTICS_ENABLED !== "true") return unavailable;
  const db = input.database === undefined ? bindings.DB : input.database;
  if (!db || typeof db.prepare !== "function") return unavailable;

  const end = input.day?.end ?? articleReadHourBucket(now);
  const start = input.day?.start ?? contentAnalyticsWindowStart(window, now);
  try {
    let rows: Row[];
    if (start) {
      // Include the current (possibly partial) hour and an equally sized preceding block.
      const windowMs = Date.parse(end) - Date.parse(start) + HOUR_MS;
      const previousStart = input.day?.previousStart ?? new Date(Date.parse(start) - windowMs).toISOString();
      const secondsPerSlot = window === "24h" ? 3600 : 86400;
      const data = await db.prepare(`
        SELECT CASE WHEN bucket_hour < ?1 THEN 'previous'
          ELSE CAST(CAST((unixepoch(bucket_hour) - unixepoch(?1)) / ?2 AS INTEGER) AS TEXT)
          END AS slot, SUM(pageviews) AS pageviews
        FROM site_analytics_pages_hourly
        WHERE path = ?3 AND bucket_hour >= ?4 AND bucket_hour <= ?5
        GROUP BY slot
      `).bind(start, secondsPerSlot, path, previousStart, end).all<Row>();
      rows = data.results ?? [];
    } else {
      const oldestVisibleMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
      const data = await db.prepare(`
        SELECT CASE WHEN bucket_hour < ?1 THEN 'history'
          ELSE substr(bucket_hour, 1, 7) END AS slot, SUM(pageviews) AS pageviews
        FROM site_analytics_pages_hourly
        WHERE path = ?2 AND bucket_hour <= ?3
        GROUP BY slot
      `).bind(oldestVisibleMonth.toISOString(), path, end).all<Row>();
      rows = data.results ?? [];
    }

    const counts = new Map(rows.map(({ slot, pageviews }) => [String(slot), Number(pageviews)]));
    const points = timeline.map((point) => ({ ...point, pageviews: counts.get(point.key) ?? 0 }));
    const total = points.reduce((sum, point) => sum + point.pageviews, counts.get("history") ?? 0);
    return { path, window, total, previousTotal: start ? counts.get("previous") ?? 0 : null, points };
  } catch {
    // A detail-query failure is confined to this panel, never mistaken for zero.
    return unavailable;
  }
}
