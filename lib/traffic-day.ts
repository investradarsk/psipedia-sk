import { zonedMidnightUtc } from "./zoned-midnight.ts";

const timeZone = "Europe/Bratislava";
const hour = 3_600_000;
const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone });
const clock = new Intl.DateTimeFormat("sk-SK", {
  timeZone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function trafficDay(value: unknown, now = new Date()) {
  const today = dateFormat.format(now);
  // Anchor at UTC noon so adjacent dates remain local calendar dates even across DST.
  const valid = typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value)
    && value <= today && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
  const date = valid ? value : today;
  const noon = Date.parse(date + "T12:00:00Z");
  const midnight = (offset: number) => zonedMidnightUtc(new Date(noon + offset * 24 * hour));
  const start = midnight(0);
  const end = Math.min(midnight(1).getTime() - hour, Math.floor(now.getTime() / hour) * hour);
  const hours = (end - start.getTime()) / hour + 1;
  return {
    date,
    today,
    invalid: value !== undefined && !valid,
    start: start.toISOString(),
    end: new Date(end).toISOString(),
    previousStart: midnight(-1).toISOString(),
    hours,
  };
}

export type TrafficDay = ReturnType<typeof trafficDay>;

export function trafficDayPoints(day: TrafficDay) {
  const start = Date.parse(day.start);
  const labels = Array.from({ length: day.hours }, (_, index) => clock.format(start + index * hour));
  return labels.map((label, index) => ({
    key: String(index),
    label: labels.indexOf(label) !== index ? label + " B" : labels.lastIndexOf(label) !== index ? label + " A" : label,
    views: 0,
  }));
}
