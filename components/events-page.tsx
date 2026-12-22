import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import type { ReactElement } from "react";
import { CalendarDays, Flag, BookOpen, Dumbbell, UsersRound, LayoutGrid } from "lucide-react";
import type { EventListingFilters } from "@/lib/event-listing";
import Link from "next/link";
import { AffiliateRotatingBanner } from "@/components/affiliate-rotating-banner";
import { ArticlePopularitySidebar } from "@/components/article-popularity-sidebar";
import { getArticleDiscoveryData } from "@/lib/article-discovery";
import { HomePortalSearch } from "@/components/home-portal-search";
import homeStyles from "@/app/home-v2.module.css";
import { calendarMonthDays, resolveCalendarMonth } from "@/lib/event-calendar-view";
import { EventCalendar } from "@/components/event-calendar";
import { RememberEventsListing } from "@/components/events-return-link";
import { Breadcrumbs } from "@/components/page-system";
import {
  PublicContentShell,
  PublicCategorySection,
  PublicActionLink,
  PublicSubcategoryNavigator,
  PublicFoundation,
  UnifiedSectionHero,
  UnifiedSectionHeroShell,
} from "@/components/public-visual-system";
import { eventTypePresentation } from "@/lib/event-type-presentation";
import {
  bratislavaDateKey,
  eventTypeListingSeo,
  eventTypePortalHref,
  eventTimeFilterParam,
  eventTypes,
  type PublicEventDayPreview,
  type PublicEventCard,
  type EventTimeFilter,
  type EventType,
  type SlovakRegion,
} from "@/lib/events";
import type { PortalSection } from "@/lib/portal";
import { getSectionHeroVisual } from "@/lib/section-visual-store";
import { PublicPhotoCallout } from "@/components/public-visual-system/public-photo-callout";
import { PublicMagazineBanner } from "@/components/public-visual-system/public-magazine-banner";
import { publicSectionPhotoPromos } from "@/lib/public-section-photo-promos";
import { SHOW_DIARY_HREF } from "@/lib/dog-show-diary";
import styles from "./events-public.module.css";

/** Presentation-only icons; category routes and calendar colors stay unchanged. */
const eventCategoryIcons = {
  "Výstava": <CalendarDays size={18} />,
  "Preteky": <Flag size={18} />,
  "Seminár": <BookOpen size={18} />,
  "Tréning": <Dumbbell size={18} />,
  "Stretnutie": <UsersRound size={18} />,
  "Iné": <LayoutGrid size={18} />,
} satisfies Record<EventType, ReactElement>;

export async function EventsPage({
  events,
  filters,
  listing,
  calendarEvents = [],
  calendarSummaries,
  initialCalendarUnavailable = false,
  initialCalendarMonth = "",
  initialDay = "",
  initialType = "Všetky",
  initialTime = "upcoming",
  initialQuery = "",
  initialRegion = "",
  initialMonth = "",
}: {
  events: PublicEventCard[];
  filters?: EventListingFilters;
  listing?: { total: number; page: number; pages: number };
  calendarEvents?: PublicEventDayPreview[];
  calendarSummaries?: { date: string; count: number; types: EventType[] }[];
  initialCalendarUnavailable?: boolean;
  initialCalendarMonth?: string;
  initialDay?: string;
  initialType?: EventType | "Všetky";
  initialTime?: EventTimeFilter;
  initialQuery?: string;
  initialRegion?: "" | SlovakRegion;
  initialMonth?: string;
  section?: PortalSection;
}) {
  const isMainListing = initialType === "Všetky";
  const copy = isMainListing
    ? {
        title: "Podujatia",
        description:
          "Výstavy, preteky, semináre, tréningy a stretnutia pre psí svet na jednom mieste.",
      }
    : eventTypeListingSeo(initialType);
  const title = isMainListing ? "Podujatia" : copy.title;
  const description = isMainListing
    ? "Objav výstavy psov, preteky, tréningy, semináre a stretnutia po celom Slovensku. Vyber si termín a miesto, ktoré ti vyhovuje."
    : copy.description;
  const categoryHref = isMainListing ? null : eventTypePortalHref(initialType);
  const categorySlug = categoryHref?.split("/").filter(Boolean).at(-1) ?? "";
  const [heroVisual, discovery] = await Promise.all([
    getSectionHeroVisual(isMainListing || !categorySlug ? "section.podujatia" : `events.${categorySlug}`),
    getArticleDiscoveryData({ slug: "events-listing", portalSection: "novinky" }),
  ]);
  const heroVisualForPage = {
    ...heroVisual,
    heroContent: {
      ...(heroVisual.heroContent ?? {}),
      // Approved landing copy; retain the managed image, crops and category copy.
      ...(isMainListing ? { title, eyebrow: "KALENDÁR PSÍCH PODUJATÍ", intro: description } : {}),
      config: {
        ...(heroVisual.heroContent?.config ?? {}),
        ctaEnabled: false,
        quickLinks: [],
        ...(isMainListing ? { metaLabel: "" } : {}),
      },
    },
  };
  const today = bratislavaDateKey();
  // A new server-side listing/filter response must reset client calendar state;
  // calendar month/day/type interactions remain in-place while this key is stable.
  const listingIdentity = [
    initialCalendarMonth,
    initialCalendarUnavailable,
    initialDay,
    initialType,
    initialTime,
    initialQuery,
    initialRegion,
    initialMonth,
    filters?.from,
    filters?.to,
    filters?.city,
    filters?.sort,
    listing?.page,
  ].join("|");
  const visibleMonth = resolveCalendarMonth(initialCalendarMonth, initialMonth, today);
  const selectedDay = calendarMonthDays(visibleMonth).some(
    (day) => day.inMonth && day.date === initialDay,
  )
    ? initialDay
    : "";
  const searchHidden = [
    { name: "termin", value: eventTimeFilterParam(initialTime) },
    { name: "region", value: initialRegion },
    { name: "mesiac", value: initialMonth },
    {
      name: "kalendar",
      value: visibleMonth !== (initialMonth || today.slice(0, 7)) ? visibleMonth : "",
    },
    { name: "den", value: selectedDay },
    ...Object.entries({
      od: filters?.from,
      do: filters?.to,
      mesto: filters?.city,
      zoradenie: filters?.sort,
    }).map(([name, value]) => ({ name, value: value ?? "" })),
  ].filter((field) => Boolean(field.value));
  return (
    <main id="obsah">
      <RememberEventsListing key={listingIdentity} />
      <PublicFoundation className={styles.foundation}>
        <div className={homeStyles.homeV2}>
          <UnifiedSectionHeroShell
            className={isMainListing ? styles.homeHeroShell : styles.heroShell}
          >
            <UnifiedSectionHero
              contentSource="route"
              breadcrumbs={
                <Breadcrumbs className={styles.breadcrumbs}>
                  <Link href="/">Domov</Link>
                  <span>/</span>
                  {isMainListing ? (
                    <span>Podujatia</span>
                  ) : (
                    <>
                      <Link href="/podujatia">Podujatia</Link>
                      <span>/</span>
                      <span>{copy.title}</span>
                    </>
                  )}
                </Breadcrumbs>
              }
              variant="homepage-style"
              eyebrow={isMainListing ? "KALENDÁR PSÍCH PODUJATÍ" : "Kalendár a databáza"}
              title={title}
              intro={description}
              visual={heroVisualForPage}
              portalSearchSlot={
                <HomePortalSearch
                  action={categoryHref ?? "/podujatia"}
                  id="events-search"
                  label="Hľadať podujatia"
                  panelLabel="Vyhľadávanie podujatí"
                  eyebrow="ČO HĽADÁŠ?"
                  title="Nájdi podujatie pre seba a svojho psa."
                  placeholder="Názov podujatia, mesto, miesto alebo organizátor..."
                  buttonLabel="Hľadať"
                  defaultValue={initialQuery}
                  allowEmpty
                  hidden={searchHidden}
                  shortcuts={[]}
                  searchScope="events"
                />
              }
            />
          </UnifiedSectionHeroShell>
        </div>

        {isMainListing && events.length > 0 ? <PublicPageAffiliateBanner /> : null}

        <section className={styles.calendarSection} aria-label="Kalendár podujatí">
          <PublicContentShell variant="listing">
            <div className={styles.eventCategoryNavigator} data-event-category-navigation>
              <PublicCategorySection
                eyebrow="Kategórie podujatí"
                title="Vyberte, čo vás zaujíma"
                id="events-categories-heading"
              >
                {!isMainListing ? (
                  <div className={styles.eventAllLink}>
                    <PublicActionLink href="/podujatia" variant="tertiary">
                      Všetky podujatia
                    </PublicActionLink>
                  </div>
                ) : null}
                <PublicSubcategoryNavigator
                  mode="compact"
                  mobileLayout="grid"
                  columns={6}
                  label="Kategórie podujatí"
                  items={eventTypes.map((type) => ({
                    href: eventTypePortalHref(type) ?? "/podujatia",
                    title: eventTypePresentation[type].label,
                    icon: eventCategoryIcons[type],
                    current: initialType === type,
                  }))}
                />
              </PublicCategorySection>
            </div>
            {(isMainListing || initialType === "Výstava") && <PublicMagazineBanner
              compact visual="dark" size="medium" testId="show-diary-link"
              eyebrow="Výstavy psov · Praktický nástroj"
              title="Výstavný denník a cesta za šampiónom"
              description="Eviduj výsledky a čakateľstvá svojho psa a sleduj podmienky slovenského šampionátu."
              label="Otvoriť výstavný denník" href={SHOW_DIARY_HREF}/>}
            <PublicMagazineBanner
              compact
              size="large"
              photoTone="volunteer"
              testId="events-organizer-cta"
              eyebrow="Organizuješ podujatie?"
              title="Pridaj svoju akciu do kalendára Psipedie."
              description=""
              label="Pridať podujatie"
              href="/podujatia/pridat-podujatie"
            />
            <div data-affiliate-stacked-fallback>
              <AffiliateRotatingBanner placement="horizontal" />
            </div>
            <EventCalendar
              key={listingIdentity}
              filters={filters}
              listing={listing}
              events={events}
              calendarEvents={calendarEvents}
              calendarSummaries={calendarSummaries}
              initialCalendarUnavailable={initialCalendarUnavailable}
              initialCalendarMonth={initialCalendarMonth}
              initialDay={initialDay}
              today={today}
              initialType={initialType}
              initialTime={initialTime}
              initialQuery={initialQuery}
              initialRegion={initialRegion}
              initialMonth={initialMonth}
              sidebar={<ArticlePopularitySidebar popularity={discovery.popularity} initialWindow={discovery.initialWindow} />}
            />
          </PublicContentShell>
        </section>
        {isMainListing ? (
          <PublicPhotoCallout
            promo={publicSectionPhotoPromos.events}
            bannerId="section-events"
          />
        ) : null}
      </PublicFoundation>
    </main>
  );
}
