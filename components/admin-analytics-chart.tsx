"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AdminAnalyticsChartRow, AdminAnalyticsSeries } from "@/lib/admin-analytics-chart-data";
import styles from "./admin-analytics-chart.module.css";

const format = new Intl.NumberFormat("sk-SK");
const compact = new Intl.NumberFormat("sk-SK", { notation: "compact", maximumFractionDigits: 1 });
const seriesStyle: Record<AdminAnalyticsSeries, { name: string; color: string }> = {
  pageviews: { name: "Zobrazenia stránok", color: "#276746" },
  articles: { name: "Články", color: "#276746" },
  profiles: { name: "Profily", color: "#bd715d" },
};

export default function InteractiveChart({
  rows, series, label,
}: {
  rows: AdminAnalyticsChartRow[];
  series: AdminAnalyticsSeries[];
  label: string;
}) {
  return (
    <div className={styles.interactive} data-admin-analytics-chart-ready role="group" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={rows} accessibilityLayer margin={{ top: 8, right: 4, bottom: 8, left: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="#e4ebe6" strokeDasharray="3 3" />
          <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={18} tickMargin={7}
            tick={{ fontSize: 11, fill: "#466253" }} tickLine={false} axisLine={{ stroke: "#d3dfd7" }} />
          <YAxis allowDecimals={false} domain={[0, "auto"]} width={46} tickMargin={5}
            tick={{ fontSize: 11, fill: "#466253" }} tickFormatter={(value: number) => compact.format(value)}
            tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: "#eff5f0" }}
            formatter={(value, name) => [typeof value === "number" ? format.format(value) : "—", String(name ?? "")]}
            contentStyle={{ background: "#fff", border: "1px solid #d3dfd7", borderRadius: 8, boxShadow: "0 2px 8px #17352b18" }}
            labelStyle={{ color: "#17352b", fontWeight: 700 }}
            itemStyle={{ fontSize: "0.81rem" }}
            isAnimationActive={false}
          />
          {series.map((key) => (
            <Bar key={key} dataKey={key} name={seriesStyle[key].name} fill={seriesStyle[key].color}
              maxBarSize={38} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
