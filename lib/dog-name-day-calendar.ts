import {
  calendarMonthDays,
  calendarMonthLabel,
  calendarWeekdays,
  moveCalendarMonth,
  resolveCalendarMonth,
} from "@/lib/event-calendar-view";
import {
  DOG_NAME_DAY_TIME_ZONE,
  normalizeDogNameDayName,
  isValidDogNameDayDate,
  type DogNameDayResolverRecord,
} from "@/lib/dog-name-days";

export { calendarMonthDays, calendarMonthLabel, calendarWeekdays, moveCalendarMonth };

/** YYYY-MM-DD is computed at the Slovak local date boundary, not via UTC day slicing. */
export function todayInBratislava(now: Date = new Date()) {
  if (Number.isNaN(now.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DOG_NAME_DAY_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

export function resolveDogNameDayCalendar(requestedMonth: string, requestedDay: string, today: string) {
  const month = resolveCalendarMonth(requestedMonth, "", today);
  const days = calendarMonthDays(month);
  const validSelection = days.some((day) => day.inMonth && day.date === requestedDay);
  const selectedDay = validSelection ? requestedDay : !requestedDay && month === today.slice(0, 7) ? today : "";
  return { month, days, selectedDay };
}

/** Record projection remains sourced from the canonical D1 table, including publication state. */
export function publishedNamesForCalendarDate(date: string, records: readonly DogNameDayResolverRecord[]) {
  if (!/^20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(date)) return [] as string[];
  const month = date.slice(0, 7);
  if (!calendarMonthDays(month).some((day) => day.date === date && day.inMonth)) return [] as string[];
  const monthNumber = Number(date.slice(5, 7));
  const dayNumber = Number(date.slice(8, 10));
  const seen = new Set<string>();
  const names: string[] = [];
  for (const record of records) {
    if (record.status !== "published" || record.month !== monthNumber || record.day !== dayNumber) continue;
    const name = String(record.name).trim().replace(/\s+/g, " ");
    const normalized = normalizeDogNameDayName(name);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    names.push(name);
  }
  return names;
}

export function slovakNameDayDateLabel(date: string) {
  return new Intl.DateTimeFormat("sk-SK", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
}

/** A recurring name-day is valid on 29 Feb but the current calendar year may
 * have no such day. Prefer the selected year or its next valid occurrence;
 * stay within the calendar's supported 2000–2099 years. */
export function dogNameDaySearchDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2099 || !isValidDogNameDayDate(month, day)) return null;
  const dateFor = (candidate: number) => {
    const date = new Date(Date.UTC(candidate, month - 1, day, 12));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
      ? date.toISOString().slice(0, 10)
      : null;
  };
  for (let candidate = year; candidate <= 2099; candidate++) {
    const valid = dateFor(candidate);
    if (valid) return valid;
  }
  for (let candidate = year - 1; candidate >= 2000; candidate--) {
    const valid = dateFor(candidate);
    if (valid) return valid;
  }
  return null;
}

/** Never replace a valid calendar with an unrecognizable or untrusted payload. */
export function isDogNameDayMonthRecords(value: unknown, month: number): value is DogNameDayResolverRecord[] {
  return Array.isArray(value) && value.every((record) =>
    record && typeof record === "object" &&
    record.month === month && isValidDogNameDayDate(record.month, record.day) &&
    typeof record.name === "string" && Boolean(record.name.trim()) && record.status === "published",
  );
}
