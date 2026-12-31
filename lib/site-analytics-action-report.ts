import type { TrafficDay } from "./traffic-day.ts";
import { env } from "cloudflare:workers";
import { articleReadHourBucket } from "@/lib/article-popularity";
import { contentAnalyticsWindowStart, type ContentAnalyticsWindow } from "@/lib/content-analytics";
import { acceptsSiteAnalyticsAction, siteAnalyticsActions, type SiteAnalyticsAction } from "@/lib/site-analytics-action";
import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";

type Bindings = { DB?: D1Database; SITE_ANALYTICS_ENABLED?: string; SITE_ANALYTICS_ACTIONS_ENABLED?: string };
type Row = { action: string; clicks: number };

export type SiteActionReport = {
  available: boolean;
  counts: Array<{ action: SiteAnalyticsAction; clicks: number }>;
};

export async function recordSiteAction(input: {
  path: string;
  action: SiteAnalyticsAction;
  database: D1Database;
  now?: Date;
}): Promise<boolean> {
  if (!acceptsSiteAnalyticsAction(input.path, input.action)) return false;
  try {
    await input.database.prepare(`
      INSERT INTO site_analytics_actions_hourly(bucket_hour, path, action, clicks)
      VALUES (?1, ?2, ?3, 1)
      ON CONFLICT(bucket_hour, path, action) DO UPDATE SET
        clicks = site_analytics_actions_hourly.clicks + 1
    `).bind(articleReadHourBucket(input.now ?? new Date()), input.path, input.action).run();
    return true;
  } catch {
    return false;
  }
}

/** Read-only, Admin-only: the response contains fixed action kinds and sums only. */
export async function loadSiteActionReport(input: {
  window: ContentAnalyticsWindow;
  path?: string;
  now?: Date;
  day?: TrafficDay;
  database?: D1Database | null;
}): Promise<SiteActionReport | null> {
  const bindings = env as unknown as Bindings;
  if (input.database === undefined && (bindings.SITE_ANALYTICS_ENABLED !== "true"
    || bindings.SITE_ANALYTICS_ACTIONS_ENABLED !== "true")) return null;

  const unavailable: SiteActionReport = { available: false, counts: [] };
  const db = input.database === undefined ? bindings.DB : input.database;
  if (!db || typeof db.prepare !== "function") return unavailable;
  if (input.path !== undefined && !isSafeSiteAnalyticsPath(input.path)) return unavailable;

  const now = input.now ?? new Date();
  const start = input.day?.start ?? contentAnalyticsWindowStart(input.window, now);
  const conditions = ["bucket_hour <= ?"];
  const args = [input.day?.end ?? articleReadHourBucket(now)];
  if (start !== null) {
    conditions.push("bucket_hour >= ?");
    args.push(start);
  }
  if (input.path !== undefined) {
    conditions.push("path = ?");
    args.push(input.path);
  }
  try {
    const data = await db.prepare(`
      SELECT action, SUM(clicks) AS clicks
      FROM site_analytics_actions_hourly
      WHERE ${conditions.join(" AND ")}
      GROUP BY action
    `).bind(...args).all<Row>();
    const aggregate = new Map((data.results ?? []).map((row) => [row.action, Number(row.clicks)]));
    return {
      available: true,
      counts: siteAnalyticsActions.map((action) => ({ action, clicks: aggregate.get(action) ?? 0 })),
    };
  } catch {
    return unavailable;
  }
}
