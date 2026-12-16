"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { isSafeSiteAnalyticsPath } from "@/lib/site-analytics-public";
import { classifySiteEntryChannel } from "@/lib/site-analytics-channel";

/**
 * First-party pageviews contain a public pathname and optionally one fixed entry channel.
 * No visitor IDs, local/session storage, raw referrers or device metadata are sent.
 * Same-origin browser cookies are sent only so the server can ignore a browser
 * marked as internal traffic; no cookie values enter analytics storage.
 * Consent choice does not affect this anonymous page counter.
 */
export function SiteAnalyticsTracker({ enabled = false, attributionEnabled = false }: {
  enabled?: boolean;
  attributionEnabled?: boolean;
}) {
  const pathname = usePathname();
  const lastRecordedPath = useRef<string | null>(null);
  const entryPath = useRef(pathname);
  const mayRecordEntry = useRef(true);

  useEffect(() => {
    if (pathname !== entryPath.current) mayRecordEntry.current = false;
    if (!enabled || !isSafeSiteAnalyticsPath(pathname)) return;

    const countVisiblePage = () => {
      // E2E browsers and rendered not-found pages are not readership.
      // The 404 marker is emitted by the shared public not-found component.
      if (navigator.webdriver === true || document.querySelector("[data-psipedia-not-found]")) return;
      if (document.visibilityState !== "visible" || lastRecordedPath.current === pathname) {
        return;
      }
      lastRecordedPath.current = pathname;
      const entryChannel = attributionEnabled && mayRecordEntry.current
        ? classifySiteEntryChannel({
          referrer: document.referrer, ownOrigin: location.origin, search: location.search,
        })
        : null;
      mayRecordEntry.current = false;
      void fetch("/api/analytics/pageview", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: entryChannel
          ? JSON.stringify({ path: pathname, entryChannel })
          : JSON.stringify({ path: pathname }),
      }).catch(() => {
        // Statistics must never interrupt normal browsing.
      });
    };

    countVisiblePage();
    document.addEventListener("visibilitychange", countVisiblePage);
    return () => {
      document.removeEventListener("visibilitychange", countVisiblePage);
    };
  }, [attributionEnabled, enabled, pathname]);

  return null;
}
