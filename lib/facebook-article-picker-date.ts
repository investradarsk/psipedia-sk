import { isIsoDay } from "./article-publication-dates.ts";
import { facebookScheduleInstant } from "./facebook-image-post.ts";

/** Visible date fields use inclusive Slovak calendar days, not UTC calendar days. */
export function facebookArticlePublishedRange(from: string, to: string) {
  if ((from && !isIsoDay(from)) || (to && (!isIsoDay(to) || to === "9999-12-31"))) {
    throw new Error("Zadaj platný dátum zverejnenia.");
  }
  if (from && to && from > to) throw new Error("Začiatok musí byť najneskôr v deň konca rozsahu.");
  const dayAfterTo = to ? new Date(Date.parse(to) + 86_400_000).toISOString().slice(0, 10) : "";
  return {
    publishedFrom: from ? facebookScheduleInstant(from, "00:00") : undefined,
    publishedBefore: dayAfterTo ? facebookScheduleInstant(dayAfterTo, "00:00") : undefined,
  };
}
