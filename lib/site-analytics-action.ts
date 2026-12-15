import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";

export const siteAnalyticsActions = ["event-registration", "related-content", "affiliate"] as const;
export type SiteAnalyticsAction = (typeof siteAnalyticsActions)[number];

export function isSiteAnalyticsAction(value: unknown): value is SiteAnalyticsAction {
  return typeof value === "string" && (siteAnalyticsActions as readonly string[]).includes(value);
}

export function acceptsSiteAnalyticsAction(path: unknown, action: unknown): path is string {
  return isSafeSiteAnalyticsPath(path) && isSiteAnalyticsAction(action)
    && (action !== "event-registration" || /^\/podujatia\/[a-z0-9][a-z0-9-]*\/?$/.test(path));
}

/** The destination is inspected locally only; it is never sent with a click. */
export function classifySiteActionClick(input: {
  path: string;
  ownOrigin: string;
  href: string;
  marker: string | null;
  isInsideRelated: boolean;
  sponsored: boolean;
}): SiteAnalyticsAction | null {
  if (!isSafeSiteAnalyticsPath(input.path)) return null;

  let destination: URL;
  try {
    destination = new URL(input.href, input.ownOrigin);
  } catch {
    return null;
  }
  if (destination.protocol !== "http:" && destination.protocol !== "https:") return null;
  const isSameSite = destination.origin === input.ownOrigin
    || destination.hostname === "psipedia.sk" || destination.hostname === "www.psipedia.sk";
  if (isSameSite && destination.pathname === input.path) return null;
  if (input.marker === "event-registration") {
    return acceptsSiteAnalyticsAction(input.path, input.marker) ? input.marker : null;
  }
  if (!isSameSite && input.sponsored) return "affiliate";
  if (isSameSite && (input.marker === "related-content" || input.isInsideRelated)
    && isSafeSiteAnalyticsPath(destination.pathname)) return "related-content";
  return null;
}
