import type { ArticleSeo } from "@/lib/content";

export const eventTypes = [
  "Výstava",
  "Preteky",
  "Seminár",
  "Tréning",
  "Stretnutie",
  "Iné",
] as const;
export type EventType = (typeof eventTypes)[number];

export const slovakRegions = [
  "Bratislavský kraj",
  "Trnavský kraj",
  "Trenčiansky kraj",
  "Nitriansky kraj",
  "Žilinský kraj",
  "Banskobystrický kraj",
  "Prešovský kraj",
  "Košický kraj",
  "Online",
] as const;
export type SlovakRegion = (typeof slovakRegions)[number];

export type EventStatus = "draft" | "published";
import type { SmartImageMode } from "./smart-image";
import type { ImageDisplayConfig } from "./image-display";

export type DogEvent = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  eventType: EventType;
  status: EventStatus;
  startDate: string;
  startTime: string;
  endDate: string | null;
  endTime: string | null;
  venue: string;
  city: string;
  region: SlovakRegion | "";
  address: string;
  organizer: string;
  description: string;
  practicalInfo: string;
  /** Optional public organizer contact and admission information. */
  contactPhone?: string | null;
  contactEmail?: string | null;
  admissionFee?: string;
  websiteUrl: string | null;
  registrationUrl: string | null;
  imageUrl: string | null;
  imageAlt?: string;
  imageKey: string | null;
  imageDisplay?: SmartImageMode;
  thumbnailImageDisplay?: ImageDisplayConfig | null;
  detailImageDisplay?: ImageDisplayConfig | null;
  cancelled: boolean;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  createdBy: string;
  updatedBy: string;
  seo?: ArticleSeo;
};

/** Data needed by public event listing cards; long descriptions and SEO remain on detail routes. */
export type PublicEventCard = Pick<
  DogEvent,
  | "id"
  | "slug"
  | "title"
  | "eventType"
  | "startDate"
  | "startTime"
  | "endDate"
  | "endTime"
  | "venue"
  | "city"
  | "region"
  | "cancelled"
  | "imageUrl"
  | "imageDisplay"
  | "thumbnailImageDisplay"
>;

/** Minimal D1 response for the 12 linked events shown after selecting a calendar day. */
export type PublicEventDayPreview = Pick<
  DogEvent,
  | "id"
  | "slug"
  | "title"
  | "eventType"
  | "startDate"
  | "startTime"
  | "endDate"
  | "venue"
  | "city"
  | "cancelled"
  | "imageUrl"
>;

export const eventTypeFilters = [
  { value: "Všetky", label: "Všetky" },
  ...eventTypes.map((value) => ({ value, label: value })),
];

export const EVENT_TIME_ZONE = "Europe/Bratislava";
export type EventDateStatus = "current" | "upcoming" | "past";
export type EventTimeFilter = "upcoming" | "current" | "past" | "all";

function validEventDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function bratislavaDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function eventDateStatus(
  event: Pick<DogEvent, "startDate" | "endDate">,
  today = bratislavaDateKey(),
): EventDateStatus {
  const startDate = validEventDate(event.startDate) ? event.startDate : today;
  const lastDate = event.endDate && validEventDate(event.endDate) ? event.endDate : startDate;
  if (lastDate < today) return "past";
  if (startDate > today) return "upcoming";
  return "current";
}

export function eventIsActive(
  event: Pick<DogEvent, "startDate" | "endDate">,
  today = bratislavaDateKey(),
) {
  return eventDateStatus(event, today) !== "past";
}

export function normalizeEventTime(time?: string | null): string {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time?.trim() ?? "");
  if (!match || Number(match[1]) > 23) return "";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export function eventDateTimeIso(date: string, time?: string | null): string {
  const normalized = normalizeEventTime(time);
  if (!normalized) return date;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = normalized.split(":").map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(utcGuess));
  const zoned = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const representedAsUtc = Date.UTC(
    Number(zoned.year),
    Number(zoned.month) - 1,
    Number(zoned.day),
    Number(zoned.hour),
    Number(zoned.minute),
  );
  const offsetMinutes = Math.round((representedAsUtc - utcGuess) / 60_000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(offsetMinutes);
  const offset = `${sign}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
  return `${date}T${normalized}:00${offset}`;
}

export function eventHref(event: Pick<DogEvent, "slug">) {
  return `/podujatia/${event.slug}`;
}

function eventPresentationComparisonText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_*#>`\[\]()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isInternalEventPresentationLine(value: string) {
  const normalized = eventPresentationComparisonText(value)
    .replace(/^(?:[-*]|\d+\.)\s+/, "")
    .replace(/[_-]+/g, " ");

  if (/^nezistene(?:\b|\s*[–—-])/.test(normalized)) return true;
  if (/^[^:]{1,80}:\s*nezistene\b/.test(normalized)) return true;
  if (
    /^(?:zdroje?|source(?: url)?|url zdroja|zdrojova url|importovane z)\s*:\s*https?:\/\//.test(
      normalized,
    )
  )
    return true;
  if (
    /^(?:source (?:id|url|key)|external (?:id|key)|import (?:id|key|source|url)|raw (?:source|payload|url)|zdrojove id|interne id)\s*:/.test(
      normalized,
    )
  )
    return true;
  return false;
}

export function sanitizePublicEventText(value: string) {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !isInternalEventPresentationLine(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildPublicEventPresentation(event: DogEvent): DogEvent {
  const excerpt = sanitizePublicEventText(event.excerpt);
  let description = sanitizePublicEventText(event.description);
  let practicalInfo = sanitizePublicEventText(event.practicalInfo);

  const excerptComparable = eventPresentationComparisonText(excerpt);
  if (
    description &&
    excerptComparable &&
    eventPresentationComparisonText(description) === excerptComparable
  ) {
    description = "";
  }

  const visibleDescriptionComparable = eventPresentationComparisonText(description);
  const practicalComparable = eventPresentationComparisonText(practicalInfo);
  if (
    practicalInfo &&
    practicalComparable &&
    (practicalComparable === excerptComparable ||
      practicalComparable === visibleDescriptionComparable)
  ) {
    practicalInfo = "";
  }

  return { ...event, excerpt, description, practicalInfo };
}

export function formatEventUpdatedAt(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: EVENT_TIME_ZONE,
  }).format(date);
}

export function formatEventDate(event: Pick<DogEvent, "startDate" | "endDate">) {
  const formatter = new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: EVENT_TIME_ZONE,
  });
  const start = new Date(`${event.startDate}T12:00:00Z`);
  if (!event.endDate || event.endDate === event.startDate) return formatter.format(start);
  const end = new Date(`${event.endDate}T12:00:00Z`);
  return formatter.formatRange(start, end);
}

export function eventIsPast(
  event: Pick<DogEvent, "endDate" | "startDate">,
  today: Date | string = new Date(),
) {
  return (
    eventDateStatus(event, typeof today === "string" ? today : bratislavaDateKey(today)) === "past"
  );
}

const eventTypePortalSlugs: Record<EventType, string> = {
  Výstava: "vystavy",
  Preteky: "preteky",
  Seminár: "seminare",
  Tréning: "treningy",
  Stretnutie: "stretnutia",
  Iné: "dalsie",
};

export function eventTypeFromPortalSlug(slug: string): EventType | null {
  return (
    (Object.entries(eventTypePortalSlugs).find(([, value]) => value === slug)?.[0] as
      | EventType
      | undefined) ?? null
  );
}

export function eventTypePortalHref(eventType: EventType) {
  const slug = eventTypePortalSlugs[eventType];
  return slug ? `/podujatia/${slug}` : null;
}

const EVENT_TYPE_LISTING_SEO: Record<EventType, { title: string; description: string }> = {
  Výstava: {
    title: "Výstavy psov",
    description:
      "Národné, medzinárodné a klubové výstavy psov na Slovensku s termínmi, miestom konania a praktickými informáciami pre vystavovateľov aj návštevníkov.",
  },
  Preteky: {
    title: "Preteky a skúšky psov",
    description:
      "Preteky, pracovné skúšky a športové súťaže so psami na Slovensku s termínmi, lokalitou, organizátorom a praktickými informáciami.",
  },
  Seminár: {
    title: "Semináre so psami",
    description:
      "Semináre a workshopy pre majiteľov, chovateľov a kynológov s termínmi, miestom a informáciami o organizátorovi.",
  },
  Tréning: {
    title: "Tréningy so psami",
    description:
      "Verejné tréningy a praktické kynologické aktivity so psami s termínmi, miestom konania, organizátorom a ďalšími informáciami.",
  },
  Stretnutie: {
    title: "Stretnutia pre psí svet",
    description:
      "Stretnutia majiteľov psov, klubové a komunitné akcie s termínmi, lokalitou, organizátorom a praktickými informáciami pre návštevníkov.",
  },
  Iné: {
    title: "Ostatné podujatia",
    description:
      "Ostatné verejné podujatia zo sveta psov s termínmi, miestom konania, organizátorom a praktickými informáciami na jednom mieste.",
  },
};

export function eventTypeListingSeo(eventType: EventType) {
  return EVENT_TYPE_LISTING_SEO[eventType];
}

export function selectRelatedEvents<T extends PublicEventCard>(
  event: DogEvent,
  candidates: T[],
  limit = 3,
  today = bratislavaDateKey(),
) {
  const active = candidates
    .filter(
      (candidate) =>
        candidate.slug !== event.slug &&
        !candidate.cancelled &&
        eventDateStatus(candidate, today) !== "past",
    )
    .sort(
      (left, right) =>
        left.startDate.localeCompare(right.startDate) ||
        left.startTime.localeCompare(right.startTime) ||
        left.id - right.id,
    );

  if (eventDateStatus(event, today) === "past") return active.slice(0, limit);

  const sameType = active.filter((candidate) => candidate.eventType === event.eventType);
  const otherTypes = active.filter((candidate) => candidate.eventType !== event.eventType);
  return [...sameType, ...otherTypes].slice(0, limit);
}

export function eventPortalCategory(eventType: EventType) {
  return (
    {
      Výstava: { href: "/podujatia/vystavy", label: "Výstavy" },
      Preteky: { href: "/podujatia/preteky", label: "Preteky" },
      Seminár: { href: "/podujatia/seminare", label: "Semináre" },
      Tréning: { href: "/podujatia/treningy", label: "Tréningy" },
      Stretnutie: { href: "/podujatia/stretnutia", label: "Stretnutia" },
      Iné: { href: "/podujatia/dalsie", label: "Ostatné podujatia" },
    } satisfies Record<EventType, { href: string; label: string }>
  )[eventType];
}

export function eventSearchQueryFromParam(value: string | string[] | undefined) {
  const parameter = Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  return parameter.trim().slice(0, 120);
}

export function eventRegionFilterFromParam(
  value: string | string[] | undefined,
): "" | SlovakRegion {
  const parameter = (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();
  return (slovakRegions as readonly string[]).includes(parameter)
    ? (parameter as SlovakRegion)
    : "";
}

export function eventMonthFilterFromParam(value: string | string[] | undefined) {
  const parameter = (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();
  return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(parameter) ? parameter : "";
}

export function eventTimeFilterParam(value: EventTimeFilter) {
  if (value === "upcoming") return "";
  return value === "current" ? "prebiehajuce" : value === "past" ? "ukoncene" : "vsetky";
}

export function eventTimeFilterFromParam(value: string | string[] | undefined): EventTimeFilter {
  const parameter = Array.isArray(value) ? value[0] : value;
  return (
    (
      { prebiehajuce: "current", ukoncene: "past", vsetky: "all" } as Partial<
        Record<string, EventTimeFilter>
      >
    )[parameter ?? ""] ?? "upcoming"
  );
}

export function eventTimeFilterHref(value: EventTimeFilter, pathname = "/podujatia") {
  const parameter = eventTimeFilterParam(value);
  return parameter ? `${pathname}?termin=${parameter}` : pathname;
}
