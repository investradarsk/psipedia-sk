"use client";

import { useEffect } from "react";
import { classifySiteActionClick } from "@/lib/site-analytics-action";

export function SiteActionAnalyticsTracker({ enabled = false }: { enabled?: boolean }) {
  useEffect(() => {
    if (!enabled) return;
    const record = (event: MouseEvent) => {
      // Only real primary or middle clicks (keyboard-activated links dispatch click).
      if (!event.isTrusted || (event.type === "auxclick" ? event.button !== 1 : event.button !== 0)) return;
      if (navigator.webdriver === true || document.querySelector("[data-psipedia-not-found]")) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download")) return;
      const path = location.pathname;
      const action = classifySiteActionClick({
        path,
        ownOrigin: location.origin,
        href: link.href,
        marker: link.getAttribute("data-analytics-action"),
        isInsideRelated: Boolean(link.closest("[data-analytics-related-content]")),
        sponsored: link.relList.contains("sponsored"),
      });
      if (!action) return;
      void fetch("/api/analytics/action", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path, action }),
      }).catch(() => {
        // Never delay navigation or interrupt the reader.
      });
    };
    document.addEventListener("click", record, true);
    document.addEventListener("auxclick", record, true);
    return () => {
      document.removeEventListener("click", record, true);
      document.removeEventListener("auxclick", record, true);
    };
  }, [enabled]);
  return null;
}
