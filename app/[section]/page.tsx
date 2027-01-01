import { settleOptionalRead } from "@/lib/optional-read-recovery";
import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { redirect } from 'next/navigation';
import { parseEventListing, eventTypeSelectionRedirect, eventListingPageHref } from '@/lib/event-listing';
import { getPublishedEventListing, getPublicEventCalendar } from '@/lib/event-store';
import { env } from "cloudflare:workers";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StructuredData } from "@/components/structured-data";
import { EventsPage as EventsListingPage } from "@/components/events-page";
import { PortalHub } from "@/components/portal-hub";
import { NewsHub } from "@/components/news-hub";
import { NEWS_ARCHIVE_INDEX_OPTIONS, newsArchiveHref, newsArchiveReadOptions, newsArchiveSlice, parseNewsArchive } from "@/lib/news-archive";
import { ReviewsHub, normalizeReviewsHubView } from "@/components/reviews-hub";
import { getPublishedArticleSummaries } from "@/lib/article-store";
import { listPublishedEshops } from "@/lib/eshop-ratings";
import { bratislavaDateKey, eventHref, eventMonthFilterFromParam, eventRegionFilterFromParam, eventSearchQueryFromParam, eventTimeFilterFromParam } from "@/lib/events";
import { buildCollectionPageJsonLd, buildListingPageMetadata, coreLandingSeoFallback, resolveListingIndexPolicy } from "@/lib/listing-seo";
import { listLatestPublicProfileReviews, type ProfileReviewReadDatabase } from "@/lib/profile-review-read";
import { portalSections, type ArticlePortalSection } from "@/lib/portal";
import { resolveCalendarMonth } from "@/lib/event-calendar-view";
import { getManagedPortalSection, listManagedPortalSections } from "@/lib/section-store";

export const dynamic = "force-dynamic";

const NOVINKY_DESCRIPTION = "Výber príbehov, zaujímavostí, výskumu a užitočných tém zo sveta psov.";
const REVIEWS_DESCRIPTION = "Redakčné testy produktov a reálne skúsenosti používateľov so službami pre psov na jednom mieste.";

type Props = { params: Promise<{ section: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
type ReviewBindings = { DB?: ProfileReviewReadDatabase };

function publicReviewDatabase() {
  const database = (env as unknown as ReviewBindings).DB;
  return database && typeof database.prepare === "function" ? database : null;
}

function scalar(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
type EventsPageProps = Parameters<typeof EventsListingPage>[0] & { schema: ReturnType<typeof buildCollectionPageJsonLd> | null };

function EventsPage({ schema, ...props }: EventsPageProps) {
  return <>{schema && <StructuredData value={schema} />}<EventsListingPage {...props} /></>;
}

export function generateStaticParams() {
  return portalSections.map((section) => ({ section: section.slug }));
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { section: slug } = await params;
  const section = await getManagedPortalSection(slug);
  if (!section?.visible) return {};
  const rawSearchParams = await searchParams;
  if (slug === "novinky") {
    return buildListingPageMetadata({
      title: "Novinky zo sveta psov",
      description: NOVINKY_DESCRIPTION,
      path: "/novinky",
      searchParams: rawSearchParams,
      ...NEWS_ARCHIVE_INDEX_OPTIONS,
    });
  }
  if (slug === "podujatia") {
    const landingSeo = coreLandingSeoFallback("events");
    return buildListingPageMetadata({
      title: landingSeo.title,
      description: landingSeo.description,
      path: "/podujatia",
      searchParams: rawSearchParams,
      indexPagination: true,
      paginationParam: "strana",
    });
  }
  const description = slug === "recenzie" ? REVIEWS_DESCRIPTION : section.description;
  return buildListingPageMetadata({
    title: section.label,
    description,
    path: `/${section.slug}`,
    searchParams: rawSearchParams,
  });
}

export default async function PortalSectionPage({ params, searchParams }: Props) {
  const { section: slug } = await params;
   const rawSearchParams = await searchParams;
  const typeRedirect = slug === 'podujatia' ? eventTypeSelectionRedirect(rawSearchParams) : null;
  if (typeRedirect) redirect(typeRedirect);
  const newsState = parseNewsArchive(rawSearchParams);
  const calendarMonth = resolveCalendarMonth(parseEventListing(rawSearchParams).day?.slice(0, 7) || eventMonthFilterFromParam(rawSearchParams.kalendar), eventMonthFilterFromParam(rawSearchParams.mesiac), bratislavaDateKey());
  const [section, allSections, articles, events, monthEvents] = await Promise.all([
    getManagedPortalSection(slug),
    listManagedPortalSections(),
    slug === "podujatia" ? Promise.resolve([]) : retryTransientPublicRead(() => slug === "novinky" ? getPublishedArticleSummaries(newsArchiveReadOptions(newsState)) : getPublishedArticleSummaries({ portalSection: slug as ArticlePortalSection, limit: 120 }), { stage: "section_articles" }),
    slug === "podujatia" ? retryTransientPublicRead(() => getPublishedEventListing(parseEventListing(rawSearchParams)), { stage: "events_listing" }) : Promise.resolve(undefined),
    slug === "podujatia" ? settleOptionalRead("events_calendar", retryTransientPublicRead(() => getPublicEventCalendar(parseEventListing(rawSearchParams), calendarMonth, scalar(rawSearchParams.den) ?? ''), { stage: "events_calendar" }), null) : Promise.resolve(undefined),
  ]);
  if (!section?.visible) notFound();
  const eventList = events?.events ?? [];
  const listingPolicy = resolveListingIndexPolicy(`/${section.slug}`, rawSearchParams,
    slug === "podujatia" ? { indexPagination: true, paginationParam: "strana" } : {});
  if (slug === "podujatia" && events && parseEventListing(rawSearchParams).page > events.pages) {
    redirect(eventListingPageHref("/podujatia", rawSearchParams, events.pages));
  }
  const eventSchema = slug !== "podujatia" || listingPolicy.kind === "query" || !eventList.length ? null : buildCollectionPageJsonLd({
    name: section.label,
    description: section.description,
    path: listingPolicy.canonicalPath,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: section.label, path: "/podujatia" },
    ],
    items: eventList.map((event) => ({ name: event.title, path: eventHref(event) })),
  });
  const newsArchive = newsArchiveSlice(articles, newsState);
  if (slug === "novinky" && newsState.page > 1 && !articles.length) redirect(newsArchiveHref("/novinky", 1, newsState.query));
  if (slug === "novinky") return <NewsHub articles={newsArchive.articles} pagination={newsArchive} section={section} landingPath="/novinky" />;
  if (slug === "recenzie") {
    const database = publicReviewDatabase();
    const [profileReviews, eshops] = await Promise.all([
      database
        ? listLatestPublicProfileReviews(database, 8).catch((error) => {
            console.error("Public reviews hub feed read failed", {
              error: error instanceof Error ? error.message : String(error),
            });
            return [];
          })
        : Promise.resolve([]),
      listPublishedEshops().catch((error) => {
        console.error("Public e-shop review hub read failed", {
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      }),
    ]);
    return <ReviewsHub section={section} articles={articles} profileReviews={profileReviews} eshops={eshops ?? []} eshopLoadFailed={eshops === null} eshopQuery={scalar(rawSearchParams.q)?.slice(0, 120)} view={normalizeReviewsHubView(scalar(rawSearchParams.typ))} serviceCategory={scalar(rawSearchParams.kategoria)} serviceQuery={scalar(rawSearchParams.q)?.slice(0, 100)} serviceSort={scalar(rawSearchParams.zoradenie) === "count" ? "count" : scalar(rawSearchParams.zoradenie) === "name" ? "name" : "rating"} servicePage={Number(scalar(rawSearchParams.strana) ?? 1)} serviceOpen={Number(scalar(rawSearchParams.profil) ?? 0)} serviceReviewPage={Number(scalar(rawSearchParams.reviewsPage) ?? 1)} />;
  }
  if (slug === "podujatia") return <EventsPage listing={events} filters={parseEventListing(rawSearchParams)} events={eventList} calendarEvents={monthEvents?.events ?? []} calendarSummaries={monthEvents?.summaries} initialCalendarUnavailable={monthEvents === null} initialCalendarMonth={calendarMonth} initialCalendarExplicit={Boolean(eventMonthFilterFromParam(rawSearchParams.kalendar))} initialDay={scalar(rawSearchParams.den) ?? ""} section={section} schema={eventSchema} initialTime={eventTimeFilterFromParam(rawSearchParams.termin)} initialQuery={eventSearchQueryFromParam(rawSearchParams.q)} initialRegion={eventRegionFilterFromParam(rawSearchParams.region)} initialMonth={eventMonthFilterFromParam(rawSearchParams.mesiac)} />;
  return <PortalHub section={section} allSections={allSections.filter((item) => item.visible)} articles={articles} events={events?.events} />;
}
