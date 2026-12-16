/** Public telemetry must come from this site and not from embedded cross-site requests. */
export function hasSiteAnalyticsOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  return request.headers.get("origin") === new URL(request.url).origin
    && (!fetchSite || fetchSite === "same-origin");
}
