import type { SlovakRegion } from "@/lib/events";
import type { ArticleSeo } from "@/lib/content";

export const helpCategories = [
  {
    slug: "adopcia",
    label: "Psy na adopciu",
    singular: "Pes na adopciu",
    icon: "🏠",
    description: "Psy, ktoré hľadajú bezpečný, zodpovedný a trvalý domov.",
  },
  {
    slug: "utulky",
    label: "Útulky a organizácie",
    singular: "Útulok alebo organizácia",
    icon: "🤝",
    description: "Útulky, občianske združenia a informácie o tom, ako im pomôcť.",
  },
  {
    slug: "docasna-opatera",
    label: "Dočasná opatera",
    singular: "Hľadá sa dočasná opatera",
    icon: "🛟",
    description: "Pomoc psovi na obmedzený čas, kým sa nájde trvalé riešenie.",
  },
  {
    slug: "zbierky",
    label: "Zbierky a výzvy",
    singular: "Zbierka alebo výzva",
    icon: "💛",
    description: "Výzvy s uvedeným organizátorom, cieľom a odkazom.",
  },
  {
    slug: "stratene-a-najdene",
    label: "Stratené a nájdené psy",
    singular: "Stratený alebo nájdený pes",
    icon: "🔎",
    description: "Rýchle zdieľanie presnej lokality, času a dôležitých znakov psa.",
  },
  {
    slug: "dobrovolnictvo",
    label: "Ako pomôcť",
    singular: "Dobrovoľnícka výzva",
    icon: "🐾",
    description: "Venčenie, prevoz, materiálna pomoc, fotografovanie a ďalšie možnosti.",
  },
] as const;

const legacyHelpCategories = [
  {
    slug: "urgentne-pripady",
    label: "Urgentné prípady",
    singular: "Urgentný prípad",
    icon: "🚨",
    description: "Prípady, pri ktorých je potrebná rýchla pomoc a pozornosť.",
  },
] as const;

export const allHelpCategories = [...helpCategories, ...legacyHelpCategories] as const;
export type HelpCategorySlug = (typeof allHelpCategories)[number]["slug"];
import type { ImageDisplayConfig } from "./image-display.ts";

export type HelpCaseStatus = "draft" | "published";

export type HelpCase = {
  id: number;
  slug: string;
  title: string;
  category: HelpCategorySlug;
  status: HelpCaseStatus;
  excerpt: string;
  description: string;
  organization: string;
  dogName: string;
  breed: string;
  ageNote: string;
  city: string;
  region: SlovakRegion;
  locationNote: string;
  reportedDate: string | null;
  deadlineDate: string | null;
  actionLabel: string;
  actionUrl: string | null;
  contactNote: string;
  goalAmount: number | null;
  raisedAmount: number | null;
  imageUrl: string | null;
  imageKey: string | null;
  thumbnailImageDisplay?: ImageDisplayConfig | null;
  detailImageDisplay?: ImageDisplayConfig | null;
  verified: boolean;
  urgent: boolean;
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  createdBy: string;
  updatedBy: string;
  seo?: ArticleSeo;
};

/** Only fields rendered or searched in public help-category cards. */
export type PublicHelpCard = Pick<
  HelpCase,
  | "id"
  | "slug"
  | "title"
  | "category"
  | "excerpt"
  | "organization"
  | "dogName"
  | "breed"
  | "ageNote"
  | "city"
  | "region"
  | "reportedDate"
  | "goalAmount"
  | "raisedAmount"
  | "imageUrl"
  | "thumbnailImageDisplay"
  | "urgent"
  | "verified"
  | "resolved"
  | "updatedAt"
>;

/** Editorially approved accusatives. No guessing for names outside this list. */
const fosterAccusatives = new Map([
  ["Enzo", "Enza"],
  ["Gejza", "Gejzu"],
  ["Dino", "Dina"],
  ["Poldi", "Poldiho"],
  ["Markýz", "Markýza"],
  ["Jack", "Jacka"],
  ["Derick", "Dericka"],
  ["Rebeka", "Rebeku"],
  ["Liam", "Liama"],
  ["Erick", "Ericka"],
  ["Rocky", "Rockyho"],
  ["Darnell", "Darnella"],
]);

/** Correct only the known legacy title template. Preserve custom titles and slugs. */
export function helpDisplayTitle(category: string, title: string): string {
  if (category !== "docasna-opatera") return title;
  const match = /^(Dočasná opatera pre )([^–—]+?)(\s+[–—]\s+.*|$)$/u.exec(title);
  if (!match) return title;
  const form = fosterAccusatives.get(match[2].trim());
  return form ? match[1] + form + match[3] : title;
}

/** Describe the actual image, not the duplicated linked title. */
export function helpPhotoAlt(item: Pick<HelpCase, "dogName" | "title" | "category">): string {
  const name = item.dogName?.trim();
  return name ? `Fotografia: ${name}` : helpDisplayTitle(item.category, item.title);
}

export function getHelpCategory(slug: string) {
  return allHelpCategories.find((category) => category.slug === slug) ?? null;
}

export function isHelpCategory(value: string): value is HelpCategorySlug {
  return allHelpCategories.some((category) => category.slug === value);
}

export function helpCategoryHref(category: Pick<(typeof helpCategories)[number], "slug">) {
  return `/pomoc-psom/${category.slug}`;
}

export function helpCaseHref(item: Pick<HelpCase, "category" | "slug">) {
  if (item.category === "utulky") return `/organizacie/${item.slug}`;
  return `/pomoc-psom/${item.category}/${item.slug}`;
}

export function defaultHelpActionLabel(category: HelpCategorySlug) {
  return (
    {
      adopcia: "Mám záujem o adopciu",
      utulky: "Pomôcť organizácii",
      "stratene-a-najdene": "Mám informáciu",
      "urgentne-pripady": "Ako môžem pomôcť",
      zbierky: "Otvoriť zbierku alebo výzvu",
      "docasna-opatera": "Ponúknuť dočasnú opateru",
      dobrovolnictvo: "Chcem pomôcť",
    } satisfies Record<HelpCategorySlug, string>
  )[category];
}

/** Financial presentation is only meaningful for an actual monetary fundraiser. */
export function helpFinancials(item: Pick<HelpCase, "category" | "goalAmount" | "raisedAmount">) {
  if (item.category !== "zbierky") return null;
  const goalAmount =
    typeof item.goalAmount === "number" && Number.isFinite(item.goalAmount) && item.goalAmount > 0
      ? item.goalAmount
      : null;
  const raisedAmount =
    typeof item.raisedAmount === "number" &&
    Number.isFinite(item.raisedAmount) &&
    item.raisedAmount >= 0
      ? item.raisedAmount
      : null;
  // Legacy import defaults 0/0 do not identify a monetary campaign.
  if (goalAmount === null && (raisedAmount === null || raisedAmount === 0)) return null;
  return { goalAmount, raisedAmount };
}

export function helpProgress(item: Pick<HelpCase, "goalAmount" | "raisedAmount">) {
  if (
    item.goalAmount === null ||
    item.goalAmount <= 0 ||
    item.raisedAmount === null ||
    item.raisedAmount < 0
  )
    return null;
  return Math.min(100, Math.max(0, Math.round((item.raisedAmount / item.goalAmount) * 100)));
}

export function formatHelpAmount(value: number | null) {
  if (value === null) return null;
  return new Intl.NumberFormat("sk-SK", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatHelpDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

export function formatHelpUpdatedDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("sk-SK", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "Europe/Bratislava",
  }).format(date);
}
