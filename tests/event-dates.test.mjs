import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  calendarMonthDays,
  moveCalendarMonth,
  eventsForCalendarDay,
} from "../lib/event-calendar-view.ts";
import {
  bratislavaDateKey,
  eventDateStatus,
  eventDateTimeIso,
  eventIsActive,
  eventIsPast,
  eventPortalCategory,
  eventTimeFilterFromParam,
  eventTimeFilterHref,
  formatEventDate,
  normalizeEventTime,
} from "../lib/events.ts";

const today = "2026-09-07";

test("event date status consistently separates yesterday, today and tomorrow", () => {
  assert.equal(eventDateStatus({ startDate: "2026-09-06", endDate: null }, today), "past");
  assert.equal(eventIsPast({ startDate: "2026-09-06", endDate: null }, today), true);
  assert.equal(eventDateStatus({ startDate: today, endDate: null }, today), "current");
  assert.equal(eventDateStatus({ startDate: "2026-09-08", endDate: null }, today), "upcoming");
  assert.equal(eventIsActive({ startDate: "2026-09-08", endDate: null }, today), true);
});

test("a multi-day event stays current through its end date", () => {
  const event = { startDate: "2026-09-05", endDate: "2026-09-07" };
  assert.equal(eventDateStatus(event, today), "current");
  assert.equal(eventIsActive(event, today), true);
  assert.equal(eventDateStatus(event, "2026-09-08"), "past");
  const formatted = formatEventDate(event);
  assert.match(formatted, /5\./);
  assert.match(formatted, /7\./);
  assert.match(formatted, /2026/);
});

test("Bratislava date key does not cross a day at UTC midnight", () => {
  assert.equal(bratislavaDateKey(new Date("2026-01-01T23:30:00.000Z")), "2026-01-02");
  assert.equal(bratislavaDateKey(new Date("2026-07-01T22:30:00.000Z")), "2026-07-02");
});

test("structured event times use the Bratislava DST offset for their date", () => {
  assert.equal(eventDateTimeIso("2026-01-15", "09:30"), "2026-01-15T09:30:00+01:00");
  assert.equal(eventDateTimeIso("2026-07-15", "09:30"), "2026-07-15T09:30:00+02:00");
  assert.equal(eventDateTimeIso("2026-07-15", ""), "2026-07-15");
});

test("legacy one-digit hours work in native time inputs and structured timestamps", () => {
  assert.equal(normalizeEventTime("6:00"), "06:00");
  assert.equal(normalizeEventTime(" 7:30 "), "07:30");
  assert.equal(normalizeEventTime("00:00"), "00:00");
  assert.equal(normalizeEventTime("23:59"), "23:59");
  assert.equal(eventDateTimeIso("2026-12-18", "6:00"), "2026-12-18T06:00:00+01:00");
  assert.equal(eventDateTimeIso("2026-07-18", "7:30"), "2026-07-18T07:30:00+02:00");
  for (const invalid of [undefined, null, "", "24:00", "6:60", "6", "06:00abc"]) {
    assert.equal(normalizeEventTime(invalid), "");
    assert.equal(eventDateTimeIso("2026-12-18", invalid), "2026-12-18");
  }
});

test("event editor normalizes start and end times before setting native time inputs", () => {
  const editor = readFileSync(new URL("../components/admin-event-editor.tsx", import.meta.url), "utf8");
  assert.match(editor, /useState\(normalizeEventTime\(event\?\.startTime\)\)/);
  assert.match(editor, /useState\(normalizeEventTime\(event\?\.endTime\)\)/);
  assert.match(editor, /setStartTime\(normalizeEventTime\(text\)\)/);
  assert.match(editor, /setEndTime\(normalizeEventTime\(text\)\)/);
});

test("every event type links to a dedicated crawlable calendar category", () => {
  assert.deepEqual(eventPortalCategory("Výstava"), {
    href: "/podujatia/vystavy",
    label: "Výstavy",
  });
  assert.deepEqual(eventPortalCategory("Tréning"), {
    href: "/podujatia/treningy",
    label: "Tréningy",
  });
  assert.deepEqual(eventPortalCategory("Stretnutie"), {
    href: "/podujatia/stretnutia",
    label: "Stretnutia",
  });
  assert.deepEqual(eventPortalCategory("Iné"), {
    href: "/podujatia/dalsie",
    label: "Ostatné podujatia",
  });
});

test("event time filters keep stable shareable URLs for crawlable archive anchors", () => {
  assert.equal(eventTimeFilterFromParam("prebiehajuce"), "current");
  assert.equal(eventTimeFilterFromParam("ukoncene"), "past");
  assert.equal(eventTimeFilterFromParam(["vsetky"]), "all");
  assert.equal(eventTimeFilterFromParam("invalid"), "upcoming");
  assert.equal(eventTimeFilterHref("past"), "/podujatia?termin=ukoncene");
  assert.equal(
    eventTimeFilterHref("past", "/podujatia/vystavy"),
    "/podujatia/vystavy?termin=ukoncene",
  );
  assert.equal(eventTimeFilterHref("upcoming", "/podujatia/vystavy"), "/podujatia/vystavy");
});

test("event type navigation and time filters stay crawlable with the intended transition model", () => {
  const calendar = readFileSync(
    new URL("../components/event-calendar.tsx", import.meta.url),
    "utf8",
  );
  const eventsPage = readFileSync(
    new URL("../components/events-page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(eventsPage, /eventTypePortalHref\(type\)/);
  // Events now reuse the canonical crawlable category navigator while
  // preserving the canonical type links from eventTypePortalHref.
  assert.match(eventsPage, /<PublicSubcategoryNavigator/);
  assert.match(eventsPage, /items=\{eventTypes\.map\(\(type\) => \(\{/);
  assert.match(eventsPage, /href: eventTypePortalHref\(type\) \?\? "\/podujatia"/);
  assert.match(eventsPage, /current: initialType === type/);
  assert.match(eventsPage, /shortcuts=\{\[\]\}/);
  assert.match(eventsPage, /eventTypePortalHref\(type\)/);
  assert.match(calendar, /data-events-legend/);
  assert.match(calendar, /role="list"\s+aria-label="Typy podujatí v kalendári"/);
  // Period links are now rendered through the shared compact navigator.
  // It still emits crawlable anchors and delegates ordinary clicks to the
  // in-place calendar navigation (preserving browser back/forward).
  assert.match(calendar, /<PublicSubcategoryNavigator/);
  assert.match(calendar, /items=\{timeOptions\.map\(\(\[value, label\]\) => \(\{/);
  assert.match(calendar, /href: timeHref\(value\)/);
  assert.match(calendar, /clickNavigate\(event, timeHref\(value\), \{ \.\.\.view, time: value \}\)/);
  const sharedNavigator = readFileSync(
    new URL("../components/public-visual-system/public-subcategory-navigator.tsx", import.meta.url),
    "utf8",
  );
  assert.match(sharedNavigator, /href=\{item\.href\}/);
  assert.match(sharedNavigator, /onClick=\{onSelect\}/);
  assert.match(calendar, /function timeHref\(value: EventTimeFilter\)/);
  assert.match(calendar, /if \(query\) params\.set\("q", query\)/);
  assert.match(calendar, /if \(region\) params\.set\("region", region\)/);
  assert.match(calendar, /if \(month\) params\.set\("mesiac", month\)/);
  assert.match(calendar, /if \(timeParam\) params\.set\("termin", timeParam\)/);
  // These are crawlable, shareable links with fast in-place navigation.
  assert.match(
    calendar,
    /window\.history\.pushState\(\s*window\.history\.state,\s*"",\s*href\s*\)/,
  );
  assert.match(calendar, /window\.addEventListener\(\s*"popstate",\s*restore\s*\)/);
  assert.ok(calendar.includes("event.preventDefault()"));
  assert.match(calendar, /fetch\(\s*endpoint\.toString\(\),\s*\{\s*signal:\s*controller\.signal/);
  assert.match(
    calendar,
    /new URL\(\s*"\/api\/public\/events\/calendar",\s*window\.location\.origin\s*\)/,
  );
  assert.ok(calendar.includes("href={calendarHref(moveCalendarMonth(visibleMonth, 1))}"));
  assert.ok(calendar.includes("href={calendarHref(moveCalendarMonth(visibleMonth, -1))}"));
});

test("homepage and event listing reuse the central event date implementation", () => {
  const homepage = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const portal = readFileSync(new URL("../app/[section]/page.tsx", import.meta.url), "utf8");
  const calendar = readFileSync(
    new URL("../components/event-calendar.tsx", import.meta.url),
    "utf8",
  );
  const eventsPage = readFileSync(
    new URL("../components/events-page.tsx", import.meta.url),
    "utf8",
  );
  const card = readFileSync(new URL("../components/event-card.tsx", import.meta.url), "utf8");
  assert.match(homepage, /getHomepageUpcomingEventsWithImages\(8\)/);
  assert.match(portal, /getPublishedEventListing\(parseEventListing/);
  assert.match(portal, /slug === "podujatia"\) return <EventsPage/);
  assert.match(card, /eventDateStatus\(event, today\)/);
  const filters = readFileSync(new URL("../lib/event-listing.ts", import.meta.url), "utf8");
  assert.match(filters, /f\.time === 'current'/);
  assert.match(eventsPage, /bratislavaDateKey\(\)/);
  assert.match(card, /eventDateStatus\(event, today\)/);
  assert.doesNotMatch(
    `${calendar}\n${eventsPage}\n${card}`,
    /new Date\(\).*startDate|toISOString\(\)\.slice\(0, 10\)/s,
  );
});

test("EVENTS-CALENDAR-V1 uses Monday-first month cells and year-safe navigation", () => {
  const days = calendarMonthDays("2026-10");
  assert.equal(days[0].date, "2026-09-28");
  assert.equal(days.at(-1).date, "2026-11-01");
  assert.equal(days.filter((day) => day.inMonth).length, 31);
  assert.equal(moveCalendarMonth("2026-12", 1), "2027-01");
  assert.equal(moveCalendarMonth("2026-01", -1), "2025-12");
});

test("EVENTS-CALENDAR-V1 reuses inclusive local dates for multi-day event selection", () => {
  const events = [{ id: 9, startDate: "2026-10-31", endDate: "2026-11-02" }];
  assert.deepEqual(
    eventsForCalendarDay(events, "2026-11-01").map((event) => event.id),
    [9],
  );
  assert.deepEqual(
    eventsForCalendarDay(events, "2026-11-02").map((event) => event.id),
    [9],
  );
  assert.deepEqual(eventsForCalendarDay(events, "2026-11-03"), []);
});
