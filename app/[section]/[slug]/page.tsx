import { getPublicProfileArticleLinks } from "@/lib/profile-articles";
import { settleOptionalRead } from "@/lib/optional-read-recovery";
import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { parseEventListing, eventTypeSelectionRedirect, eventListingPageHref } from '@/lib/event-listing';
import { getPublishedEventListing, getPublicEventCalendar } from '@/lib/event-store';
import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { listPriorityEditorialLinks } from "@/lib/priority-editorial-links";
import { ArticleDetail } from "@/components/article-detail";
import { ArticleShopBlock } from "@/components/public-shop-content-block";
import { NewsHub } from "@/components/news-hub";
import { NEWS_ARCHIVE_INDEX_OPTIONS, newsArchiveHref, newsArchiveReadOptions, newsArchiveSlice, parseNewsArchive } from "@/lib/news-archive";
import { publicSubpageMetaDescription } from "@/lib/subpage-seo-copy";
import { EventDetail } from "@/components/event-detail";
import { EventsPage } from "@/components/events-page";
import { PortalTopic } from "@/components/portal-topic";
import { PuppyEquipmentPage } from "@/components/puppy-equipment-page";
import { DogHealthCalendarPage } from "@/components/dog-health-calendar-page";
import { DogCalculatorsPage } from "@/components/dog-calculators-page";
import { getPublishedArticle, getPublishedArticleAuthorProfile, getPublishedArticleSummaries } from "@/lib/article-store";
import { getArticleMagazineData } from "@/lib/article-magazine";
import { getArticleDiscoveryData } from "@/lib/article-discovery";
import { getQualifiedContentViewCount } from "@/lib/content-analytics";
import { buildArticleMetadata } from "@/lib/article-seo";
import { sanitizePublicArticleContent } from "@/lib/article-content-remediation";
import { getPublishedEvent, getUpcomingEventCards } from "@/lib/event-store";
import { bratislavaDateKey, buildPublicEventPresentation, eventHref, eventMonthFilterFromParam, eventRegionFilterFromParam, eventSearchQueryFromParam, eventTimeFilterFromParam, eventTypeFromPortalSlug, eventTypeListingSeo, selectRelatedEvents } from "@/lib/events";
import { buildEventJsonLd } from "@/lib/event-schema";
import { resolveCalendarMonth } from "@/lib/event-calendar-view";
import { articleHref, portalSections, type ArticlePortalSection } from "@/lib/portal";
import { getNewsCategory } from "@/lib/news";
import { getPublishedReviewSummaries, portalSubpageHasEditorialValue } from "@/lib/reviews";
import { getManagedPortalSection, getManagedPortalSubpage } from "@/lib/section-store";
import { buildListingPageMetadata, buildCollectionPageJsonLd, resolveListingIndexPolicy } from "@/lib/listing-seo";
import { StructuredData } from "@/components/structured-data";
import { buildContentMetadata, eventSeoFallback, resolvedCanonical } from "@/lib/content-seo";

import { legacyArticleRedirectPath } from "@/lib/legacy-public-redirects";
import { getPublicMapItemsForEntity } from "@/lib/map-query";
import { getPublicMapRuntime } from "@/lib/public-map-runtime";
import { listRelatedBreedsForArticle } from "@/lib/content-relations";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ section: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

function scalar(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export function generateStaticParams() {
  return portalSections.flatMap((section) => section.subpages
    .filter((subpage) => !subpage.href)
    .map((subpage) => ({ section: section.slug, slug: subpage.slug })));
}

function isPaginatedEditorialTopic(section: string, slug: string) {
  return ["steniatka", "starostlivost", "aktivity"].includes(section) &&
    !(section === "steniatka" && slug === "vybava") &&
    !(section === "starostlivost" && ["kalkulacky", "zdravotny-kalendar"].includes(slug));
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { section, slug } = await params;
  const rawSearchParams = await searchParams;
  if (section === "podujatia" && slug === "kalendar") {
    return {
      title: "Podujatia",
      description: "Kalendár výstav, pretekov, seminárov, tréningov a stretnutí.",
      alternates: { canonical: "/podujatia" },
      robots: { index: false, follow: true },
    };
  }
  const eventType = section === "podujatia" ? eventTypeFromPortalSlug(slug) : null;
  if (eventType) {
    const copy = eventTypeListingSeo(eventType);
    return buildListingPageMetadata({
      title: copy.title,
      description: copy.description,
      path: `/podujatia/${slug}`,
      searchParams: rawSearchParams,
      indexPagination: true,
      paginationParam: "strana",
    });
  }
  const portalTopic = await getManagedPortalSubpage(section, slug);
  if (!portalTopic && ((section === "steniatka" && slug === "vybava") || (section === "starostlivost" && ["zdravotny-kalendar", "kalkulacky"].includes(slug)))) return {};
  if (portalTopic) {
    const metadata = buildListingPageMetadata({
      title: portalTopic.subpage.seoTitle || `${portalTopic.subpage.label} – ${portalTopic.section.label}`,
      description: publicSubpageMetaDescription(`/${portalTopic.section.slug}/${portalTopic.subpage.slug}`, portalTopic.subpage),
      path: `/${portalTopic.section.slug}/${portalTopic.subpage.slug}`,
      searchParams: rawSearchParams,
      ...((section === "novinky" && getNewsCategory(slug)) || isPaginatedEditorialTopic(section, slug) ? NEWS_ARCHIVE_INDEX_OPTIONS : {}),
    });
    if (section === "recenzie" && !portalSubpageHasEditorialValue(portalTopic.subpage)) {
      const reviews = await getPublishedReviewSummaries(slug, 1);
      if (!reviews.length) {
        return { ...metadata, robots: { index: false, follow: true } };
      }
    }
    return metadata;
  }

  if (!(await getManagedPortalSection(section))?.visible) return {};
  if (section === "podujatia") {
    const storedEvent = await getPublishedEvent(slug);
    if (storedEvent) {
      const event = buildPublicEventPresentation(storedEvent);
      const fallback = eventSeoFallback(event.title, event.eventType, event.city);
      return buildContentMetadata({ seo: event.seo, fallbackTitle: fallback.title,
        fallbackDescription: fallback.description,
        path: eventHref(event),
        image: event.imageUrl || null,
        imageAlt: event.title,
      });
    }
  }
  const storedArticle = await getPublishedArticle(slug);
  if (!storedArticle) return {};
  const article = sanitizePublicArticleContent(storedArticle);
  return buildArticleMetadata(article);
}

export default async function PortalContentPage({ params, searchParams }: Props) {
  const { section, slug } = await params;
  const legacyRedirect = legacyArticleRedirectPath(slug);
  if (legacyRedirect) permanentRedirect(legacyRedirect);
  if (section === "recenzie" && slug === "vybava") redirect("/recenzie/postroje-a-vodidla");
  const eventType = section === "podujatia" ? eventTypeFromPortalSlug(slug) : null;
  if (eventType) {
    const rawSearchParams = await searchParams;
    const typeRedirect = eventTypeSelectionRedirect(rawSearchParams);
    if (typeRedirect) redirect(typeRedirect);
    const calendarMonth = resolveCalendarMonth(parseEventListing(rawSearchParams).day?.slice(0, 7) || eventMonthFilterFromParam(rawSearchParams.kalendar), eventMonthFilterFromParam(rawSearchParams.mesiac), bratislavaDateKey());
    const [managedSection, events, calendarEvents] = await Promise.all([
      getManagedPortalSection(section),
      retryTransientPublicRead(() => getPublishedEventListing(parseEventListing(rawSearchParams, eventType)), { stage: "events_listing" }),
      settleOptionalRead("events_calendar", retryTransientPublicRead(() => getPublicEventCalendar(parseEventListing(rawSearchParams, eventType ?? 'Všetky'), calendarMonth, scalar(rawSearchParams.den) ?? ''), { stage: "events_calendar" }), null),
    ]);
    if (!managedSection?.visible) notFound();
    const path = `/podujatia/${slug}`;
    if (parseEventListing(rawSearchParams, eventType).page > events.pages) {
      redirect(eventListingPageHref(path, rawSearchParams, events.pages));
    }
    const policy = resolveListingIndexPolicy(path, rawSearchParams, { indexPagination: true, paginationParam: "strana" });
    const copy = eventTypeListingSeo(eventType);
    const schema = policy.index && events.events.length ? buildCollectionPageJsonLd({
      name: copy.title,
      description: copy.description,
      path: policy.canonicalPath,
      breadcrumbs: [
        { name: "Domov", path: "/" },
        { name: "Podujatia", path: "/podujatia" },
        { name: copy.title, path: policy.canonicalPath },
      ],
      items: events.events
        .filter((event) => event.eventType === eventType)
        .map((event) => ({ name: event.title, path: eventHref(event) })),
    }) : null;
    return <>{schema && <StructuredData value={schema} />}<EventsPage listing={events} filters={parseEventListing(rawSearchParams, eventType)} events={events.events} calendarEvents={calendarEvents?.events} calendarSummaries={calendarEvents?.summaries} initialCalendarUnavailable={calendarEvents === null} initialCalendarMonth={calendarMonth} initialCalendarExplicit={Boolean(eventMonthFilterFromParam(rawSearchParams.kalendar))} initialDay={scalar(rawSearchParams.den) ?? ""} initialType={eventType} initialTime={eventTimeFilterFromParam(rawSearchParams.termin)} initialQuery={eventSearchQueryFromParam(rawSearchParams.q)} initialRegion={eventRegionFilterFromParam(rawSearchParams.region)} initialMonth={eventMonthFilterFromParam(rawSearchParams.mesiac)} /></>;
  }
  const managedSection = await getManagedPortalSection(section);
  if (!managedSection?.visible) notFound();
  if (section === "podujatia" && slug === "kalendar") {
    const rawSearchParams = await searchParams;
    const typeRedirect = eventTypeSelectionRedirect(rawSearchParams);
    if (typeRedirect) redirect(typeRedirect);
    const calendarMonth = resolveCalendarMonth(parseEventListing(rawSearchParams).day?.slice(0, 7) || eventMonthFilterFromParam(rawSearchParams.kalendar), eventMonthFilterFromParam(rawSearchParams.mesiac), bratislavaDateKey());
    const [events, calendarEvents] = await Promise.all([retryTransientPublicRead(() => getPublishedEventListing(parseEventListing(rawSearchParams)), { stage: "events_listing" }), settleOptionalRead("events_calendar", retryTransientPublicRead(() => getPublicEventCalendar(parseEventListing(rawSearchParams, eventType ?? 'Všetky'), calendarMonth, scalar(rawSearchParams.den) ?? ''), { stage: "events_calendar" }), null)]);
    return <EventsPage listing={events} filters={parseEventListing(rawSearchParams)} events={events.events} calendarEvents={calendarEvents?.events} calendarSummaries={calendarEvents?.summaries} initialCalendarUnavailable={calendarEvents === null} initialCalendarMonth={calendarMonth} initialCalendarExplicit={Boolean(eventMonthFilterFromParam(rawSearchParams.kalendar))} initialDay={scalar(rawSearchParams.den) ?? ""} initialTime={eventTimeFilterFromParam(rawSearchParams.termin)} initialQuery={eventSearchQueryFromParam(rawSearchParams.q)} initialRegion={eventRegionFilterFromParam(rawSearchParams.region)} initialMonth={eventMonthFilterFromParam(rawSearchParams.mesiac)} />;
  }
  const portalTopic = await getManagedPortalSubpage(section, slug);
  if (portalTopic && section === "steniatka" && slug === "vybava") {
    return <PuppyEquipmentPage section={portalTopic.section} subpage={portalTopic.subpage} />;
  }
  if (section === "steniatka" && slug === "vybava") notFound();
  if (section === "starostlivost" && slug === "kalkulacky") {
    if (!portalTopic) notFound();
    return <DogCalculatorsPage section={portalTopic.section} subpage={portalTopic.subpage} />;
  }
  if (section === "starostlivost" && slug === "zdravotny-kalendar") {
    if (!portalTopic) notFound();
    return <DogHealthCalendarPage section={portalTopic.section} subpage={portalTopic.subpage} />;
  }
  if (portalTopic && section === "novinky") {
    const newsCategory = getNewsCategory(slug);
    if (newsCategory) {
      const state = parseNewsArchive(await searchParams);
      const rows = await retryTransientPublicRead(() => getPublishedArticleSummaries(newsArchiveReadOptions(state, newsCategory.slug)), { stage: "section_articles" });
      if (state.page > 1 && !rows.length) redirect(newsArchiveHref(`/novinky/${newsCategory.slug}`, 1, state.query));
      const archive = newsArchiveSlice(rows, state);
      return <NewsHub articles={archive.articles} pagination={archive} section={portalTopic.section} activeCategory={newsCategory.slug} landingPath="/novinky" />;
    }
  }
  if (portalTopic && section === "recenzie") {
    return <PortalTopic {...portalTopic} articles={await getPublishedReviewSummaries(slug, 120)} />;
  }
  if (portalTopic) {
    const isEditorialSubsection = isPaginatedEditorialTopic(section, slug);
    if (isEditorialSubsection) {
      const params = await searchParams;
      const rawPage = (scalar(params.strana) ?? "").trim();
      const requestedPage = /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : 1;
      const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
        ? Math.min(requestedPage, 10000) : 1;
      const pageSize = 12;
      // Filter in D1 BEFORE LIMIT/OFFSET; older articles must remain reachable.
      const results = await getPublishedArticleSummaries({
        portalSection: portalTopic.section.slug as ArticlePortalSection,
        portalSubpage: portalTopic.subpage.slug,
        limit: pageSize + 1,
        offset: (page - 1) * pageSize,
      });
      const path = `/${portalTopic.section.slug}/${portalTopic.subpage.slug}`;
      if (page > 1 && !results.length) redirect(path);
      if (requestedPage > 10000) redirect(path);
      const policy = resolveListingIndexPolicy(path, params, NEWS_ARCHIVE_INDEX_OPTIONS);
      return <PortalTopic {...portalTopic} articles={results.slice(0, pageSize)}
        pagination={{ page, hasNext: results.length > pageSize }} listingSchemaPath={policy.index ? policy.canonicalPath : null} />;
    }
    return <PortalTopic {...portalTopic} articles={await getPublishedArticleSummaries({
      portalSection: portalTopic.section.slug as ArticlePortalSection, limit: 120,
    })} />;
  }

  if (section === "podujatia") {
    const storedEvent = await getPublishedEvent(slug);
    if (storedEvent) {
      const event = buildPublicEventPresentation(storedEvent);
      const canonical = resolvedCanonical(event.seo, eventHref(event));
      const schema = buildEventJsonLd(event, canonical);
      const [articleLinks, related, publicMap] = await Promise.all([
        getPublicProfileArticleLinks({ kind: "event", title: event.title, eventType: event.eventType, profileHrefs: [eventHref(event)] }),
        settleOptionalRead("related_events", getUpcomingEventCards(8).then((events) => selectRelatedEvents(event, events)), []),
        getPublicMapItemsForEntity({ entityType: "MANAGED_EVENT", entityId: event.id })
          .catch((error) => {
            console.error("Public event map read failed", {
              eventId: event.id,
              error: error instanceof Error ? error.message : String(error),
            });
            return { items: [] };
          }),
      ]);
      const publicMapPresentation = { ...publicMap, ...getPublicMapRuntime() };
      return <><StructuredData value={schema} /><EventDetail event={event} related={related} publicMap={publicMapPresentation} articleLinks={articleLinks} /></>;
    }
  }

  const storedArticle = await getPublishedArticle(slug);
  if (!storedArticle) notFound();
  const article = sanitizePublicArticleContent(storedArticle);
  const canonical = articleHref(article);
  if (canonical !== `/${section}/${slug}`) permanentRedirect(canonical);

  const [magazine, discovery, authorProfile, relatedBreeds, qualifiedReads, priorityLinks] = await Promise.all([
    getArticleMagazineData(article),
    getArticleDiscoveryData(storedArticle),
    settleOptionalRead("article_author_profile", getPublishedArticleAuthorProfile(article), null),
    listRelatedBreedsForArticle(article.slug).catch((error) => {
      console.error("Public article breed relations read failed", {
        articleSlug: article.slug,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }),
    "id" in storedArticle && typeof storedArticle.id === "number"
      ? getQualifiedContentViewCount({
          entityType: "ARTICLE",
          entityId: storedArticle.id,
          window: "all",
        })
      : Promise.resolve(null),
    listPriorityEditorialLinks(canonical),
  ]);
  return <><ArticleDetail article={article} magazine={magazine} discovery={discovery} qualifiedReads={qualifiedReads} authorProfile={authorProfile} relatedBreeds={relatedBreeds} priorityLinks={priorityLinks} portalSection={managedSection} /><div className="shell"><ArticleShopBlock section={section} /></div></>;
}
