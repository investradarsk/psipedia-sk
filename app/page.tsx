import { TrainerBanner } from "@/components/trainer/banner";
import { publicDirectoryImageSrc } from "@/lib/directory-public-image";
import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { observePendingRead, settleOptionalRead } from "@/lib/optional-read-recovery";
import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { breedProfileHref } from "@/lib/breed-canonical";
import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";
import { HOME_PROFILE_BANNER_ANCHOR } from "@/lib/visual-library-anchors";
import { getPublishedDesktopBannerColorsBatch } from "@/lib/visual-library-edit-store";
import { PublicHelpPhotoBanner } from "@/components/public-visual-system/public-help-banner";
import { lostFoundSubmitPromo, helpOverviewPromos } from "@/lib/help-banner-presets";
import { BreedPhoto } from "@/components/breed-photo";
import {
  HomeEditorialSection,
  HomeLatestArticles,
  HomeMagazineBanner,
  HomeMagazineSidebar,
  HomePracticalTools,
  type HomePracticalTool,
  HomeSidebarRow,
} from "@/components/home-editorial";
import { HomePortalSearch } from "@/components/home-portal-search";
import { ZverolinkaBanner } from "@/components/zverolinka-banner";
import { UnifiedSectionHero, UnifiedSectionHeroShell } from "@/components/public-visual-system";
import { PawMark, SparkIcon } from "@/components/icons";
import { LazyDogAgeCalculator } from "@/components/lazy-dog-age-calculator";
import { AdSlot } from "@/components/ad-slot";
import { HomeShopBlock } from "@/components/public-shop-content-block";
import { AffiliateRotatingBanner } from "@/components/affiliate-rotating-banner";
import { getPublishedArticleSummaries } from "@/lib/article-store";
import { listHomepageFeaturedBreeds } from "@/lib/breed-store";
import { directoryProfileHref } from "@/lib/directory";
import { getHomepageDirectoryProfilesByCategoriesWithImages } from "@/lib/directory-store";
import { getHomepageUpcomingEventsWithImages } from "@/lib/event-store";
import { eventHref, formatEventDate } from "@/lib/events";
import { publicLocationValue } from "@/lib/public-location";
import { getHomepageHighlightedHelpCasesWithImages } from "@/lib/help-store";
import { getHelpCategory, helpCaseHref } from "@/lib/help";
import { selectHomepageArticles } from "@/lib/homepage-content";
import { getSectionHeroVisual } from "@/lib/section-visual-store";
import { listManagedPortalSections } from "@/lib/section-store";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import {
  publicHeroImageSrc,
  publicHeroImageSrcSet,
  HERO_IMAGE_SIZES,
} from "@/lib/public-hero-image";
import { ImageDisplay } from "@/components/image-display";
import { PublicMediaFallback } from "@/components/public-visual-system/public-media-fallback";
import { EventImage } from "@/components/event-image";
import { AD_PLACEMENTS } from "@/lib/monetization";
import { buildPageMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
import Link from "next/link";
import styles from "./home-v2.module.css";
import ageStyles from "@/components/dog-age-section.module.css";

// Site-level positioning: the homepage is a portal, not the landing for individual services.
const homepageSearchDescription =
  "Psipedia.sk je slovenský portál o psoch: rady o zdraví a výcviku, atlas plemien, veterinári, psie salóny, podujatia a pomoc psom.";

export const metadata: Metadata = {
  ...buildPageMetadata({
    title: "Psipedia.sk – rozumej svojmu psovi",
    description: homepageSearchDescription,
    path: "/",
    image: "/images/hero-labrador.webp",
    imageAlt: "Čierny labrador na lúke",
  }),
  title: { absolute: "Psipedia.sk – rozumej svojmu psovi" },
};

// Fetch the visual independently from below-the-fold editorial collections.
// The hero can stream as soon as its own D1 read finishes, without waiting for
// articles, events, directory cards and rotating breed previews to complete.
function loadHomepageContent() {
  return Promise.all([
    retryTransientPublicRead(() => getPublishedArticleSummaries({ limit: 120 }), { stage: "home_articles" }),
    settleOptionalRead("home_events", retryTransientPublicRead(() => getHomepageUpcomingEventsWithImages(8), { stage: "home_events" }), []),
    settleOptionalRead("home_help", retryTransientPublicRead(() => getHomepageHighlightedHelpCasesWithImages(3), { stage: "home_help" }), []),
    settleOptionalRead("home_directory", retryTransientPublicRead(() =>
      getHomepageDirectoryProfilesByCategoriesWithImages(["veterinari", "treneri"], 8),
    ), null),
    listHomepageFeaturedBreeds(8).catch((error) => {
      console.error("homepage_featured_breeds_unavailable", error);
      return [];
    }),
    retryTransientPublicRead(() =>
      getPublishedDesktopBannerColorsBatch(["homepage:profil", "help:lost-found"]),
    ),
    settleOptionalRead("home_tool_sections", listManagedPortalSections(), []),
  ]);
}

async function HomeBelowHero({
  contentPromise,
}: {
  contentPromise: ReturnType<typeof loadHomepageContent>;
}) {
  const [
    publishedArticles,
    nextEvents,
    activeHelpCases,
    directoryGroups,
    featuredBreeds,
    publishedBannerColors,
    toolSections,
  ] = await contentPromise;
  const toolVisible = (sectionSlug: string, slug: string) => toolSections.some(section => section.slug === sectionSlug && section.visible && section.subpages.some(subpage => subpage.slug === slug && subpage.visible !== false));
  const puppyTools: HomePracticalTool[] = [
    ...(toolVisible("steniatka", "vybava") ? [{ href: "/steniatka/vybava", title: "Výbava pre šteniatko", description: "Odškrtni, čo už máš pripravené.", icon: "checklist" as const }] : []),
    { href: "/porovnat-plemena", title: "Porovnávač plemien", description: "Porovnaj povahu a potreby dvoch plemien.", icon: "comparison" },
  ];
  const careTools: HomePracticalTool[] = [
    ...(toolVisible("starostlivost", "zdravotny-kalendar") ? [{ href: "/starostlivost/zdravotny-kalendar", title: "Zdravotný kalendár psa", description: "Očkovanie, odčervenie a návštevy veterinára.", icon: "health" as const }] : []),
    ...(toolVisible("starostlivost", "kalkulacky") ? [{ href: "/starostlivost/kalkulacky", title: "Psie kalkulačky", description: "Dávka krmiva, kalórie, náklady a vek psa.", icon: "calculator" as const }] : []),
  ];
  const veterinarians = directoryGroups?.veterinari ?? [];
  const trainers = directoryGroups?.treneri ?? [];
  const homeProfileBannerColors = publishedBannerColors["homepage:profil"];
  const lostFoundBannerColors = publishedBannerColors["help:lost-found"];
  const articleSelection = selectHomepageArticles(publishedArticles, {
    latestLimit: 6,
    sectionLimit: 6,
    backfillSectionsFromLatest: true,
  });
  const featuredBreedCards = featuredBreeds
    .filter((breed) => Boolean(breed.image?.trim()))
    .filter((breed, index, all) => all.findIndex((item) => item.slug === breed.slug) === index)
    .slice(0, 8);

  return (
    <>
      <HomeLatestArticles
        articles={articleSelection.latest}
        sidebar={
          <>
            <HomeMagazineSidebar
              title="Najbližšie podujatia"
              href="/podujatia"
              actionLabel="Celý kalendár"
            >
              {nextEvents.length ? (
                <div className="home-event-list home-side-list" data-home-events>
                  {nextEvents.map((event) => (
                    <article className="home-event-item" key={event.id} data-home-event>
                      <HomeSidebarRow
                        href={eventHref(event)}
                        media={
                          <EventImage
                            imageUrl={event.imageUrl}
                            eventId={event.id}
                            eventType={event.eventType}
                            mode={event.imageDisplay}
                            config={event.thumbnailImageDisplay}
                            alt={`Obrázok k podujatiu ${event.title}`}
                            sizes="76px"
                            loading="lazy"
                            decoding="async"
                          />
                        }
                        eyebrow={<time dateTime={event.startDate}>{formatEventDate(event)}</time>}
                        title={event.title}
                        description={publicLocationValue(event.city, "city")}
                      />
                    </article>
                  ))}
                </div>
              ) : (
                <PublicEmptyState
                  variant="context"
                  className="home-editorial-empty"
                  data-home-events-empty
                >
                  <strong>Pozri si kalendár podujatí</strong>
                  <p>Aktuálne termíny a všetky kategórie nájdeš v kalendári.</p>
                </PublicEmptyState>
              )}
            </HomeMagazineSidebar>
            <AffiliateRotatingBanner placement="sidebar" />
          </>
        }
        betweenLatestCards={articleSelection.latest.length >= 5 ? <PublicPageAffiliateBanner rotationSlot={3} /> : null}
      />
      <TrainerBanner />
      <div data-affiliate-stacked-fallback>
        <AffiliateRotatingBanner placement="horizontal" />
      </div>
      <div className="home-desktop-interlude">
        <PublicHelpPhotoBanner
          promo={lostFoundSubmitPromo}
          desktopColors={lostFoundBannerColors}
          desktopCopy={lostFoundBannerColors}
        />
      </div>

      <HomeEditorialSection
        eyebrow="Od prvých dní"
        title="Šteniatka"
        description="Prvé mesiace, socializácia, rast a dobré základy spoločného života."
        articles={articleSelection.bySection.steniatka}
        href="/steniatka"
        actionLabel="Všetko o šteniatkach"
        testId="steniatka"
        sidebar={
          <>
          <HomeMagazineSidebar title="Objav plemená" href="/plemena" actionLabel="Všetky plemená">
            <div className="home-side-breed-list" data-home-featured-breeds>
              {featuredBreedCards.map((breed) => (
                <HomeSidebarRow
                  key={breed.slug}
                  href={breedProfileHref(breed.slug, breed.fciGroup)}
                  media={
                    <BreedPhoto
                      src={breed.image!}
                      alt={breed.name}
                      sizes="76px"
                      loading="lazy"
                      decoding="async"
                    />
                  }
                  title={breed.name}
                  description={breed.intro?.trim() || undefined}
                />
              ))}
            </div>
          </HomeMagazineSidebar>
            <HomePracticalTools tools={puppyTools} />
          </>
        }
      />

      <HomeMagazineBanner
        anchorId={HOME_PROFILE_BANNER_ANCHOR}
        desktopColors={homeProfileBannerColors}
        desktopCopy={homeProfileBannerColors}
        testId="profil"
        eyebrow="Prevádzkuješ službu pre psov?"
        title="Nech ťa majitelia nájdu v adresári."
        description=""
        label="Pridať profil"
        href="/partner/profily/novy"
      />

      {articleSelection.bySection.steniatka.length >= 2 ? <PublicPageAffiliateBanner rotationSlot={4} /> : null}

      <HomeEditorialSection
        eyebrow="Poradňa"
        title="Zdravie a starostlivosť"
        description="Prevencia, výživa a starostlivosť o psa s praktickými odporúčaniami."
        articles={articleSelection.bySection.starostlivost}
        href="/starostlivost"
        actionLabel="Všetko o zdraví"
        testId="starostlivost"
        sidebar={
          <>
          <HomeMagazineSidebar
            title="Veterinári"
            href="/adresar/veterinari"
            actionLabel="Nájsť veterinára"
          >
            {veterinarians.length ? (
              <div className="home-vet-list" data-home-veterinarians>
                {veterinarians.map((profile) => (
                  <article className="home-vet-item" key={profile.id}>
                    <HomeSidebarRow
                      href={directoryProfileHref(profile)}
                      media={
                        profile.imageUrl ? (
                          <ImageDisplay
                            fallbackOnError
                            roleHint="generic"
                            context="thumbnail"
                            config={profile.thumbnailImageDisplay}
                            src={publicDirectoryImageSrc(profile.id, profile.imageUrl)}
                            srcSet={responsiveMediaSrcSet(publicDirectoryImageSrc(profile.id, profile.imageUrl), [160, 320])}
                            sizes="76px"
                            alt={`Obrázok profilu ${profile.name}`}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <PublicMediaFallback />
                        )
                      }
                      title={profile.name}
                      description={[
                        profile.city,
                        profile.district && profile.district !== profile.city
                          ? profile.district
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <PublicEmptyState
                variant="context"
                className="home-editorial-empty"
                data-home-veterinarians-empty
              >
                <strong>Veterinárov nájdeš v adresári</strong>
                <p>Vyhľadaj ambulanciu podľa mesta alebo kraja.</p>
              </PublicEmptyState>
            )}
          </HomeMagazineSidebar>
            <HomePracticalTools tools={careTools} />
          </>
        }
      />

      <div className="home-desktop-interlude">
        <PublicHelpPhotoBanner promo={helpOverviewPromos[4]!} />
      </div>

      {articleSelection.bySection.starostlivost.length >= 2 ? <PublicPageAffiliateBanner rotationSlot={5} /> : null}

      <div data-home-help>
        <HomeEditorialSection
          eyebrow="Záleží na každom psovi"
          title="Pomoc psom"
          description="Aktuálne prípady, adopcie a organizácie, ktoré potrebujú podporu."
          articles={[]}
          feature={
            activeHelpCases.length ? (
              <div className="home-help-grid" data-home-help-items>
                {activeHelpCases.map((item) => (
                  <article
                    className="home-help-item"
                    key={item.id}
                    data-home-help-item
                    data-home-help-status={item.status}
                    data-home-help-resolved={String(item.resolved)}
                  >
                    <Link href={helpCaseHref(item)}>
                      <span className="home-help-media">
                        {item.imageUrl ? (
                          <ImageDisplay
                            fallbackOnError
                            roleHint="generic"
                            context="thumbnail"
                            config={item.thumbnailImageDisplay}
                            src={item.imageUrl}
                            srcSet={responsiveMediaSrcSet(item.imageUrl, [320, 480, 640, 768, 960])}
                            sizes="(max-width: 900px) 100vw, 65vw"
                            alt={`Obrázok k výzve ${item.title}`}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <PublicMediaFallback />
                        )}
                      </span>
                      <span className="home-help-copy">
                        <span className="home-help-meta">
                          <span>{getHelpCategory(item.category)?.singular ?? "Pomoc psom"}</span>
                          {item.urgent ? <b>Urgentné</b> : null}
                        </span>
                        <strong>{item.title}</strong>
                        {publicLocationValue(item.city, "city") ? (
                          <small>{publicLocationValue(item.city, "city")}</small>
                        ) : null}
                      </span>
                    </Link>
                  </article>
                ))}
              </div>
            ) : (
              <PublicEmptyState
                variant="context"
                className="home-editorial-empty"
                data-home-help-empty
              >
                <strong>Objav možnosti pomoci psom</strong>
                <p>Ďalšie prípady a organizácie nájdeš v kompletnom prehľade.</p>
              </PublicEmptyState>
            )
          }
          href="/pomoc-psom"
          actionLabel="Všetky možnosti pomoci"
          testId="help"
        />
      </div>

      {activeHelpCases.length >= 2 ? <PublicPageAffiliateBanner rotationSlot={6} /> : null}

      <HomeEditorialSection
        eyebrow="Spoločné zážitky"
        title="Výcvik a aktivity"
        description="Tréning, šport a aktivity pre spokojný spoločný život."
        articles={articleSelection.bySection.aktivity}
        href="/aktivity"
        actionLabel="Výcvik a aktivity"
        testId="aktivity"
        sidebar={
          <HomeMagazineSidebar
            title="Tréneri a psie školy"
            href="/adresar/treneri"
            actionLabel="Všetci tréneri"
          >
            {trainers.length ? (
              <div className="home-vet-list" data-home-trainers>
                {trainers.map((profile) => (
                  <article className="home-vet-item" key={profile.id}>
                    <HomeSidebarRow
                      href={directoryProfileHref(profile)}
                      media={
                        profile.imageUrl ? (
                          <ImageDisplay
                            fallbackOnError
                            roleHint="generic"
                            context="thumbnail"
                            config={profile.thumbnailImageDisplay}
                            src={publicDirectoryImageSrc(profile.id, profile.imageUrl)}
                            srcSet={responsiveMediaSrcSet(publicDirectoryImageSrc(profile.id, profile.imageUrl), [160, 320])}
                            sizes="76px"
                            alt={`Fotografia profilu ${profile.name}`}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <PublicMediaFallback />
                        )
                      }
                      title={profile.name}
                      description={profile.city}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <p className="home-side-muted">
                Trénerov a psie školy nájdeš v adresári podľa lokality.
              </p>
            )}
          </HomeMagazineSidebar>
        }
      />

      {/* Sidebar (or its narrow equivalent) and footer already take two of the ten slots. */}
      {articleSelection.bySection.aktivity.length >= 2 ? <PublicPageAffiliateBanner rotationSlot={7} /> : null}

      {([
        { key: "novinky", affiliateSlot: 9, eyebrow: "Čo sa deje", title: "Novinky zo sveta psov", description: "Výskum, súťaže a príbehy z domova aj zo sveta.", actionLabel: "Viac noviniek" },
        { key: "recenzie", affiliateSlot: 8, eyebrow: "Výbava a krmivo", title: "Recenzie a testy", description: "Skúsenosti s výbavou a praktické návody, ako si vybrať.", actionLabel: "Viac recenzií a testov" },
        { key: "clanky", affiliateSlot: 1, eyebrow: "Z redakcie", title: "Ďalšie články", description: "Rozhovory, príbehy a rady pre život so psom.", actionLabel: "Všetky články" },
      ] as const).map(({ key, affiliateSlot, ...section }) => {
        const articles = articleSelection.bySection[key].slice(0, 3);
        return articles.length ? (
          <Fragment key={key}>
            <HomeEditorialSection {...section} articles={articles} href={`/${key}`} testId={key} />
            {articles.length >= 2 ? (
              <PublicPageAffiliateBanner rotationSlot={affiliateSlot} />
            ) : null}
          </Fragment>
        ) : null;
      })}

      <section className="section shell home-utility-section" data-home-calculator>
        <div className={`calculator-section ${ageStyles.frame}`}>
          <div className="calculator-intro">
            <span className="eyebrow eyebrow--light">Psí vek bez násobilky</span>
            <h2>Koľko „ľudských rokov“ má tvoj pes?</h2>
            <p>
              Prvý a druhý rok života psa bežia rýchlejšie. Potom záleží najmä na jeho veľkosti.
            </p>
            <span className="calculator-paw">
              <PawMark size={120} />
            </span>
          </div>
          <LazyDogAgeCalculator />
        </div>
      </section>

      <HomeShopBlock />

      <AdSlot placementId={AD_PLACEMENTS.HOME_BOTTOM.id} />
    </>
  );
}

export default async function Home() {
  // Launch the hero first, but overlap it with the six slower content reads.
  const heroPromise = retryTransientPublicRead(() => getSectionHeroVisual("home.hero"));
  const contentPromise = loadHomepageContent();
  observePendingRead(contentPromise);
  const homeHero = await heroPromise;

  return (
    <main id="obsah" className={styles.homeV2}>
      {/* The resolved D1 hero is the actual LCP image: preload that exact URL,
          never a guessed static default that might double-download. React
          hoists image preloads into the document head during SSR. */}
      <link
        rel="preload"
        as="image"
        href={publicHeroImageSrc(homeHero.imageUrl)}
        imageSrcSet={publicHeroImageSrcSet(homeHero.imageUrl)}
        imageSizes={HERO_IMAGE_SIZES}
        fetchPriority="high"
      />
      <UnifiedSectionHeroShell className="hero-section" data-home-hero>
        <UnifiedSectionHero
          variant="homepage-style"
          eyebrow={
            <>
              <SparkIcon size={17} /> Slovenský portál pre psí život
            </>
          }
          title={
            <>
              Všetko dôležité
              <br />
              pre život so psom.
            </>
          }
          intro="Psipedia.sk je slovenský portál o psoch – rady, služby, podujatia a pomoc na jednom mieste."
          visual={homeHero}
          portalSearchSlot={
            <HomePortalSearch
              shortcuts={[
                { href: "/adresar", label: "Služby" },
                { href: "/adresar/veterinari", label: "Veterinár" },
                { href: "/plemena", label: "Plemená" },
                { href: "/podujatia", label: "Podujatia" },
                { href: "/pomoc-psom", label: "Pomoc psom" },
              ]}
            />
          }
          afterPortalSearchSlot={<ZverolinkaBanner placement="home" />}
        />
      </UnifiedSectionHeroShell>

      <Suspense
        fallback={
          <div className={styles.homeStreamFallback} aria-hidden="true" data-home-stream-fallback>
            <div className={styles.homeStreamHeading} />
            <div className={styles.homeStreamGrid}>
              <div className={styles.homeStreamCard} />
              <div className={styles.homeStreamCard} />
              <div className={styles.homeStreamCard} />
            </div>
            <div className={styles.homeStreamHeading} />
            <div className={styles.homeStreamGrid}>
              <div className={styles.homeStreamCard} />
              <div className={styles.homeStreamCard} />
              <div className={styles.homeStreamCard} />
            </div>
          </div>
        }
      >
        <HomeBelowHero contentPromise={contentPromise} />
      </Suspense>
    </main>
  );
}
