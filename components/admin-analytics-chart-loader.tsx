"use client";

import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import type { AdminAnalyticsChartRow, AdminAnalyticsSeries } from "@/lib/admin-analytics-chart-data";
import styles from "./admin-analytics-chart.module.css";

// Keep the authenticated server-rendered chart visible until the interactive
// library is needed. A failing JS chunk/renderer must not hide the report.
const InteractiveChart = lazy(() => import("./admin-analytics-chart"));

class ChartBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function AdminAnalyticsChart({
  rows, series, label, fallback,
}: {
  rows: AdminAnalyticsChartRow[];
  series: AdminAnalyticsSeries[];
  label: string;
  fallback: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    }, { rootMargin: "160px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} className={styles.chartShell} data-admin-analytics-chart>
      <ChartBoundary fallback={fallback}>
        {visible ? (
          <Suspense fallback={fallback}>
            <InteractiveChart rows={rows} series={series} label={label} />
          </Suspense>
        ) : fallback}
      </ChartBoundary>
    </div>
  );
}
