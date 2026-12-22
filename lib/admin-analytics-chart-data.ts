import type { TrafficSeries } from "./admin-traffic-analytics";
import type { SiteTrafficChartPoint } from "./site-analytics-report";

/** Display-only projection of the authenticated D1 reports. Null is unavailable, not zero. */
export type AdminAnalyticsSeries = "pageviews" | "articles" | "profiles";
export type AdminAnalyticsChartRow = {
  key: string;
  label: string;
} & Partial<Record<AdminAnalyticsSeries, number | null>>;

export function qualifiedTrafficRows(articles: TrafficSeries, profiles: TrafficSeries): AdminAnalyticsChartRow[] {
  const timeline = articles.points.length ? articles.points : profiles.points;
  const articleViews = new Map(articles.points.map((point) => [point.key, point.views]));
  const profileViews = new Map(profiles.points.map((point) => [point.key, point.views]));
  return timeline.map(({ key, label }) => ({
    key,
    label,
    articles: articles.available ? articleViews.get(key) ?? null : null,
    profiles: profiles.available ? profileViews.get(key) ?? null : null,
  }));
}

export function siteTrafficRows(points: SiteTrafficChartPoint[]): AdminAnalyticsChartRow[] {
  return points.map(({ key, label, pageviews }) => ({ key, label, pageviews }));
}
