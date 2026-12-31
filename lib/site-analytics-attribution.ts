import type { TrafficDay } from "./traffic-day.ts";
import { env } from "cloudflare:workers";
import { articleReadHourBucket } from "@/lib/article-popularity";
import { contentAnalyticsWindowStart, type ContentAnalyticsWindow } from "@/lib/content-analytics";
import { isSiteEntryChannel, siteEntryChannels, type SiteEntryChannel } from "@/lib/site-analytics-channel";
import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";

type Bindings = { DB?: D1Database; SITE_ANALYTICS_ENABLED?: string; SITE_ANALYTICS_ATTRIBUTION_ENABLED?: string };
type Row = { channel: string; entry_views: number };

export type SiteEntryChannelReport = {
  available: boolean;
  counts: Array<{ channel: SiteEntryChannel; entryViews: number }>;
};

/** Best effort supplemental measurement. Never roll back the established counters. */
export async function recordSiteEntryChannel(input: {
  path: string;
  channel: SiteEntryChannel;
  database: D1Database;
  now: Date;
}): Promise<boolean> {
  if (!isSafeSiteAnalyticsPath(input.path) || !isSiteEntryChannel(input.channel)) return false;
  try {
    await input.database.prepare(`
      INSERT INTO site_analytics_entry_channels_hourly(bucket_hour, path, channel, entry_views)
      VALUES (?1, ?2, ?3, 1)
      ON CONFLICT(bucket_hour, path, channel) DO UPDATE SET
        entry_views = site_analytics_entry_channels_hourly.entry_views + 1
    `).bind(articleReadHourBucket(input.now), input.path, input.channel).run();
    return true;
  } catch {
    // Deployed code can precede the protected migration. Leave base counters intact.
    return false;
  }
}

/** Admin-only reader. Historical or internal pageviews are NOT inferred as direct traffic. */
export async function loadSiteEntryChannelReport(input: {
  window: ContentAnalyticsWindow;
  path?: string;
  now?: Date;
  day?: TrafficDay;
  database?: D1Database | null;
}): Promise<SiteEntryChannelReport | null> {
  const bindings = env as unknown as Bindings;
  if (input.database === undefined && (bindings.SITE_ANALYTICS_ENABLED !== "true"
    || bindings.SITE_ANALYTICS_ATTRIBUTION_ENABLED !== "true")) return null;

  const unavailable: SiteEntryChannelReport = { available: false, counts: [] };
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
      SELECT channel, SUM(entry_views) AS entry_views
      FROM site_analytics_entry_channels_hourly
      WHERE ${conditions.join(" AND ")}
      GROUP BY channel
    `).bind(...args).all<Row>();
    const aggregate = new Map((data.results ?? []).map((row) => [row.channel, Number(row.entry_views)]));
    return {
      available: true,
      counts: siteEntryChannels.map((channel) => ({ channel, entryViews: aggregate.get(channel) ?? 0 }))
        .sort((a, b) => b.entryViews - a.entryViews),
    };
  } catch {
    return unavailable;
  }
}
