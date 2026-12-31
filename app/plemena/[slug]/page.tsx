import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { ProfileArticlesPanel } from "@/components/profile-articles-banner";
import { getPublicProfileArticleLinks } from "@/lib/profile-articles";
import { PublicHeading } from "@/components/public-heading";
import type { Metadata } from "next";
import Link from "next/link";
import { RelatedEntityLinks } from "@/components/related-entity-links";
import { listPriorityEditorialLinks } from "@/lib/priority-editorial-links";
import { ArticlePromo } from "@/components/article-promo";
import { PublicMagazineBanner } from "@/components/public-visual-system/public-magazine-banner";
import { notFound, permanentRedirect } from "next/navigation";
import { BreedPhoto } from "@/components/breed-photo";
import { BreedMeasurementFact } from "@/components/breed-measurement-fact";
import { PublicMediaFallback } from "@/components/public-visual-system";
import { PublicPhotoGallery, PublicPhotoLightboxLink } from "@/components/public-visual-system/public-photo-gallery";
import { DetailHero, DetailFactsCard } from "@/components/detail-primitives/detail-primitives";
import { PublicHelpProfileDetailLayout } from "@/components/public-visual-system/public-help-profile-detail-layout";
import { ArrowIcon, PawMark } from "@/components/icons";
import {
  PublicActionLink,
  PublicDataCard,
  PublicFoundation,
} from "@/components/public-visual-system";
import { breedAtlasHref } from "@/lib/breed-atlas";
import { publicBreedRatings } from "@/lib/breed-public-ratings";
import { breedCategorySlug, breedGroupHref, breedProfileHref, breedFciStandardHref } from "@/lib/breed-canonical";
import {
  publicBreedMeasurement,
  publicBreedMeasurementWithSource,
  publicFciSectionName,
  type FciStandard,
} from "@/lib/breed-fci";
import { normalizeBreedSports, textParagraphs } from "@/lib/breed-profile";
import { isInternalBreedSportNote } from "@/lib/public-editorial-guard";
import { readPublicBreedControlledValues } from "@/lib/breed-public-controlled";
import { resolvePublicBreedFacts } from "@/lib/breed-public-facts.mjs";
import {
  getBreedDetailRelations,
  getPublishedBreed,
  type BreedEditorial,
  type ManagedBreed,
} from "@/lib/breed-store";
import { breeds, getFciGroup } from "@/lib/content";
import { breedSeoFallback, buildContentMetadata, resolvedCanonical } from "@/lib/content-seo";
import {
  absoluteUrl,
  articleAuthorJsonLd,
  buildGenericMainEntityJsonLd,
  buildWebPageJsonLd,
  ORGANIZATION_ID,
  serializeJsonLd,
  SITE_URL,
} from "@/lib/seo";
import { getPublicArticleListMeta } from "@/lib/public-article-list";
import { BreedProfileAccordion } from "./breed-profile-accordion";
import styles from "./breed-profile.module.css";
import { breedGroupLanding } from "@/lib/breed-group-landings";
import { BreedGroupLanding, breedGroupMetadata } from "./breed-group-landing";
import type { ListingSearchParams } from "@/lib/listing-seo";

type Props = { params: Promise<{ slug: string; category?: string }>; searchParams?: Promise<ListingSearchParams> };

type AccordionItem = {
  key: string;
  title: string;
  paragraphs: string[];
  tip?: string;
  risks?: string[];
  extraSections?: Array<{ title: string; paragraphs: string[] }>;
};

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return breeds.map((breed) => ({ slug: breed.slug }));
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, category } = await params;
  const group = !category ? breedGroupLanding(slug) : null;
  if (group) return breedGroupMetadata(group, (await searchParams) ?? {});
  const breed = await getPublishedBreed(slug);
  if (!breed || category !== breedCategorySlug(breed.fciGroup)) return {};
  const fallback = breedSeoFallback(breed.name);
  const seo = { ...breed.seo, canonicalUrl: breedProfileHref(breed.slug, breed.fciGroup) };
  return breed && fallback
    ? buildContentMetadata({
        seo,
        fallbackTitle: fallback.title,
        fallbackDescription: fallback.description,
        path: breedProfileHref(breed.slug, breed.fciGroup),
        image: breed.image,
        imageAlt: `${breed.name} – profil plemena`,
        type: "article",
        publishedTime:
          "publishedAt" in breed && typeof breed.publishedAt === "string"
            ? breed.publishedAt
            : undefined,
        modifiedTime:
          "updatedAt" in breed && typeof breed.updatedAt === "string" ? breed.updatedAt : undefined,
        section: "Plemená psov",
        tags: [breed.name, `FCI skupina ${breed.fciGroup}`, breed.origin],
      })
    : {};
}

function cleanList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  return values.flatMap((value) => {
    if (typeof value !== "string") return [];
    const text = value.trim();
    const key = text.toLocaleLowerCase("sk");
    if (!text || seen.has(key)) return [];
    seen.add(key);
    return [text];
  });
}

function ReadingText({ paragraphs }: { paragraphs: string[] }) {
  return (
    <>
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </>
  );
}

export default async function BreedDetailPage({ params, searchParams }: Props) {
  const { slug, category } = await params;
  const group = !category ? breedGroupLanding(slug) : null;
  if (group) return <BreedGroupLanding group={group} searchParams={(await searchParams) ?? {}} />;
  const breed = await getPublishedBreed(slug);
  if (!breed) notFound();
  if (category !== breedCategorySlug(breed.fciGroup)) {
    permanentRedirect(breedProfileHref(breed.slug, breed.fciGroup));
  }

  const managedBreed =
    "id" in breed && typeof breed.id === "number" ? (breed as ManagedBreed) : null;
  const [controlledFacts, priorityLinks] = await Promise.all([
    managedBreed ? readPublicBreedControlledValues(managedBreed.id) : Promise.resolve(null),
    listPriorityEditorialLinks(breedProfileHref(breed.slug, breed.fciGroup)),
  ]);
  const editorial: BreedEditorial = managedBreed?.editorial ?? {};
  const fci: FciStandard = managedBreed?.fciStandard ?? {};
  const sports = normalizeBreedSports(managedBreed?.sports ?? []);
  const healthRisks = cleanList(breed.healthRisks);
  const goodFor = cleanList(breed.goodFor);
  const consider = cleanList(breed.consider);
  const gallery = breed.gallery ?? [];
  const sources = breed.sources ?? [];
  const relations = managedBreed
    ? await getBreedDetailRelations(managedBreed).catch((error) => {
        console.error("Public breed relations read failed", {
          breedId: managedBreed.id,
          breedSlug: managedBreed.slug,
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          articles: [],
          breedingStations: [],
          breedingStationLanding: null,
          breedClubs: [],
          similarBreeds: [],
        };
      })
    : {
        articles: [],
        breedingStations: [],
        breedingStationLanding: null,
        breedClubs: [],
        similarBreeds: [],
      };

  const stationLinks = new Set(relations.breedingStations.slice(0, 3).map(profile => profile.href));
  const additionalPriorityLinks = priorityLinks.filter(link => !stationLinks.has(link.href));

  const relatedArticleMeta = await getPublicArticleListMeta(
    relations.articles.map((article) => article.slug),
  ).catch((error) => {
    console.error("Public breed related article metadata read failed", {
      breedSlug: breed.slug,
      error: error instanceof Error ? error.message : String(error),
    });
    return new Map();
  });
  const relatedArticles = relations.articles.flatMap((article) => {
    const meta = relatedArticleMeta.get(article.slug);
    return meta ? [{ ...article, ...meta }] : [];
  });
  const articleLinks = relatedArticles.length
    ? relatedArticles.map(({ href, title, image, topic, date, dateIso }) => ({
        href,
        title,
        image: image || undefined,
        topic,
        date,
        dateTime: dateIso,
      }))
    : await getPublicProfileArticleLinks({ kind: "breed" });
  const relatedArticleCard = (placement: "desktop" | "mobile") => (
    <ProfileArticlesPanel
      id={`suvisiaci-obsah-${placement}`}
      className={styles.anchorSection}
      articles={articleLinks}
    />
  );

  const canonical = resolvedCanonical(
    { ...breed.seo, canonicalUrl: breedProfileHref(breed.slug, breed.fciGroup) },
    breedProfileHref(breed.slug, breed.fciGroup),
  );
  const publishedAt =
    "publishedAt" in breed && typeof breed.publishedAt === "string" ? breed.publishedAt : undefined;
  const updatedAt =
    "updatedAt" in breed && typeof breed.updatedAt === "string" ? breed.updatedAt : undefined;
  const breedEntity = buildGenericMainEntityJsonLd({
    canonical,
    name: breed.name,
    description: breed.intro || fci.povaha_temperament || managedBreed?.officialFciName,
    image: breed.image,
    idSuffix: "breed",
  });
  const breedEntityId = breedEntity["@id"];
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${canonical}#article`,
        url: canonical,
        mainEntityOfPage: { "@id": canonical },
        headline: `${breed.name} – povaha, potreby a profil plemena`,
        description: breed.intro || fci.povaha_temperament || managedBreed?.officialFciName,
        image: [
          breed.image ? absoluteUrl(breed.image) : null,
          ...gallery.map((item) => absoluteUrl(item.imageUrl)),
        ].filter(Boolean),
        datePublished: publishedAt,
        dateModified: updatedAt,
        inLanguage: "sk-SK",
        isAccessibleForFree: true,
        articleSection: "Plemená psov",
        keywords: [breed.name, `FCI skupina ${breed.fciGroup}`, breed.origin, "plemená psov"],
        author: articleAuthorJsonLd("Redakcia Psipedia"),
        publisher: { "@id": ORGANIZATION_ID },
        about: { "@id": breedEntityId },
      },
      breedEntity,
      buildWebPageJsonLd({
        canonical,
        name: breed.name,
        description: breed.intro || fci.povaha_temperament || managedBreed?.officialFciName,
        mainEntityId: breedEntityId,
        breadcrumbId: `${canonical}#breadcrumb`,
        datePublished: publishedAt,
        dateModified: updatedAt,
      }),
      {
        "@type": "BreadcrumbList",
        "@id": `${canonical}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Domov", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Plemená", item: `${SITE_URL}/plemena` },
          {
            "@type": "ListItem",
            position: 3,
            name: getFciGroup(breed.fciGroup)?.label ?? "FCI",
            item: `${SITE_URL}${breedGroupHref(breed.fciGroup)}`,
          },
          { "@type": "ListItem", position: 4, name: breed.name, item: canonical },
        ],
      },
    ],
  };

  const height = publicBreedMeasurementWithSource(breed.height, "height", [
    fci.vyska_pes_cm,
    fci.vyska_suka_cm,
  ]).value;
  const weight = publicBreedMeasurementWithSource(breed.weight, "weight", [
    fci.hmotnost_pes_kg,
    fci.hmotnost_suka_kg,
  ]).value;
  const lifespan = publicBreedMeasurement(breed.lifespan, "lifespan");

  // New Admin values take precedence only when present and valid; old prose
  // remains a safe read-only fallback until the Notion cutover is complete.
  const displayFacts = resolvePublicBreedFacts(
    {
      origin: breed.origin?.trim() ?? "",
      size: breed.size?.trim() ?? "",
      height,
      weight,
      lifespan,
      fciGroup: breed.fciGroup,
      fciSection: breed.fciSection,
    },
    controlledFacts,
  );
  const quickFacts = [
    { label: "Pôvod", value: displayFacts.origin },
    { label: "Veľkosť", value: displayFacts.size },
    { label: "Typ srsti", value: displayFacts.coatTypes },
    {
      label: "Výška",
      value: displayFacts.height ? (
        <BreedMeasurementFact kind="height" value={displayFacts.height} />
      ) : (
        ""
      ),
    },
    {
      label: "Hmotnosť",
      value: displayFacts.weight ? (
        <BreedMeasurementFact kind="weight" value={displayFacts.weight} />
      ) : (
        ""
      ),
    },
    {
      label: "Dĺžka života",
      value: displayFacts.lifespan ? (
        <BreedMeasurementFact kind="lifespan" value={displayFacts.lifespan} />
      ) : (
        ""
      ),
    },
    { label: "Využitie", value: displayFacts.useTypes },
    { label: "FCI skupina", value: displayFacts.fciGroup },
  ];
  // One care section owns this description; no duplicate "Srsť" card under the hero.
  const coatParagraphs = textParagraphs(editorial.coatCare);
  const coatContent = coatParagraphs.length ? coatParagraphs : textParagraphs(breed.coat);

  const overviewParagraphs = textParagraphs(editorial.overview);
  const characterParagraphs = textParagraphs(breed.character);
  const historyParagraphs = textParagraphs(breed.history);
  const healthParagraphs = textParagraphs(breed.health);
  const needsParagraphs = textParagraphs(breed.needs);
  const hasCharacteristics =
    overviewParagraphs.length > 0 || characterParagraphs.length > 0 || historyParagraphs.length > 0;
  const ratings = publicBreedRatings(breed);
  const accordions: AccordionItem[] = [
    {
      key: "needs",
      title: "Potreby plemena",
      paragraphs: needsParagraphs,
    },
    {
      key: "movement",
      title: "Pohyb a aktivita",
      paragraphs: textParagraphs(breed.exercise),
    },
    {
      key: "training",
      title: "Výcvik",
      paragraphs: textParagraphs(breed.training),
      extraSections: [
        {
          title: "Časté chyby majiteľov",
          paragraphs: textParagraphs(editorial.commonOwnerMistakes),
        },
      ],
    },
    {
      key: "family",
      title: "Rodina a deti",
      paragraphs: textParagraphs(editorial.familyLife),
    },
    {
      key: "dogs",
      title: "Vzťah k iným psom",
      paragraphs: textParagraphs(editorial.otherDogsLife),
    },
    {
      key: "coat",
      title: "Starostlivosť o srsť",
      paragraphs: coatContent,
    },
  ].filter(
    (item) =>
      item.paragraphs.length > 0 ||
      Boolean(item.risks?.length) ||
      Boolean(item.extraSections?.some((section) => section.paragraphs.length > 0)),
  );

  const displayFciGroup = Number(displayFacts.fciGroup) || breed.fciGroup;
  const fciGroupName = getFciGroup(displayFciGroup)?.label || "";
  const fciGroupHref = breedGroupHref(displayFciGroup);
  // The section NUMBER remains an internal navigation key for the atlas.
  // It is not a separate input or visible field in the compact Notion editor.
  const sectionNumber =
    typeof controlledFacts?.fciSectionSelect === "string" && controlledFacts.fciSectionSelect
      ? controlledFacts.fciSectionSelect
      : (managedBreed?.fciSectionNumber?.trim() ?? "");
  const fciSectionHref = sectionNumber
    ? breedAtlasHref({
        query: "",
        fciGroup: String(displayFciGroup),
        fciSection: sectionNumber,
        origin: "",
      })
    : undefined;
  // Only FCI identity fields present in the 60-column Notion workcopy.
  const fciFacts = [
    { label: "FCI číslo", value: managedBreed?.fciNumber ? String(managedBreed.fciNumber) : "" },
    {
      label: "FCI skupina",
      value: fciGroupName ? `${displayFciGroup}. ${fciGroupName}` : String(displayFciGroup),
      href: fciGroupHref,
    },
    {
      label: "FCI sekcia",
      // A new FCI section selection owns the display; the old translated
      // label must not silently override a newer Admin choice.
      value: sectionNumber
        ? publicFciSectionName(displayFciGroup, sectionNumber, breed.fciSection)
        : breed.fciSection?.trim() || displayFacts.fciSection,
      href: fciSectionHref,
    },
  ].filter((item) => Boolean(item.value));
  const hasFciReference = Boolean(
    managedBreed?.fciNumber ||
      Object.values(fci).some((value) => typeof value === "string" && value.trim()),
  );
  const officialFciName = managedBreed?.officialFciName?.trim();
  const normalizeHeroName = (name: string) => name.trim().replace(/\s+/gu, " ").toLowerCase();
  const showOfficialFciName = officialFciName && normalizeHeroName(officialFciName) !== normalizeHeroName(breed.name);

  // Shared facts appear at the top of the desktop sidebar or first in mobile reading order.
  const factsCard = quickFacts.length ? (
    <DetailFactsCard title="Plemeno v skratke" facts={quickFacts} />
  ) : null;

  return (
    <main id="obsah" className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
      />
      <PublicFoundation>
        <div data-testid="breed-hero">
          <DetailHero
            kind="breed"
            breadcrumbs={
              <nav className={styles.breadcrumbs} aria-label="Navigácia">
                <Link href="/">Domov</Link>
                <span>/</span>
                <Link href="/plemena">Plemená</Link>
                <span>/</span>
                <Link
                  href={breedGroupHref(breed.fciGroup)}
                >
                  {getFciGroup(breed.fciGroup)?.label ?? "FCI skupina"}
                </Link>
                <span>/</span>
                <span>{breed.name}</span>
              </nav>
            }
            copy={
              <>
                <span className={styles.heroTag}>Plemeno psa</span>
                <div className={styles.identity} data-testid="breed-hero-identity">
                  <div className={styles.fciIdentity}>
                    {managedBreed?.fciNumber ? <span>FCI č. {managedBreed.fciNumber}</span> : null}
                    {fciGroupName ? <span>Skupina {displayFciGroup}</span> : null}
                  </div>
                  <PublicHeading role="page" as="h1">
                    {breed.name}
                  </PublicHeading>
                  {showOfficialFciName ? (
                    <p className={styles.officialName}>{officialFciName}</p>
                  ) : null}
                </div>
                {breed.intro?.trim() ? (
                  <p className={styles.lead} data-testid="breed-hero-lead">
                    {breed.intro}
                  </p>
                ) : null}
              </>
            }
            media={
              <div
                className={styles.heroPhoto}
                data-testid="breed-hero-photo"
                data-image-fallback="breed-photo"
              >
                {breed.image ? (
                  <PublicPhotoLightboxLink src={breed.image} alt={breed.name + " – profilová fotografia plemena"}>
                  <BreedPhoto
                    src={breed.image}
                    alt={breed.name + " – profilová fotografia plemena"}
                    className={styles.heroImage}
                    sizes="(max-width: 700px) calc(100vw - 36px), (max-width: 1200px) 45vw, 520px"
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    data-testid="breed-hero-image"
                  />
                  </PublicPhotoLightboxLink>
                ) : (
                  <div className={styles.photoPlaceholder}>
                    <PublicMediaFallback
                      size="detail"
                      label={"Fotografia plemena " + breed.name + " zatiaľ nie je dostupná"}
                    />
                  </div>
                )}
              </div>
            }
          />
        </div>
        <PublicHelpProfileDetailLayout
          aside={
            <div
              id="uzitocne"
              className={`${styles.utilitySidebar} ${styles.anchorSection}`}
              aria-label="Užitočné odkazy"
              data-testid="breed-utility-sidebar"
            >
              {factsCard ? (
                <div className={styles.desktopFacts} data-testid="breed-quick-facts">
                  {factsCard}
                </div>
              ) : null}
              <div className={styles.desktopRelatedArticles}>
                {relatedArticleCard("desktop")}
              </div>
              <ArticlePromo promoKey="veterinari" variant="v1" seed={breed.slug} compact />
              <PublicMagazineBanner
                compact
                size="small"
                eyebrow="Hľadáš služby pre svoje plemeno?"
                title="Kluby, chovatelia a tréneri"
                description=""
                testId="breed-utility"
                links={[
                  { href: "/adresar/chovatelske-kluby", label: "Chovateľské kluby" },
                  {
                    href: relations.breedingStationLanding?.href ?? "/adresar/chovatelske-stanice",
                    label: relations.breedingStationLanding?.label ?? "Chovateľské stanice",
                  },
                  { href: "/adresar/treneri", label: "Psí tréneri" },
                  { href: "/adresar/kynologicke-kluby", label: "Kynologické kluby" },
                ]}
              />
            </div>
          }
          asideLabel="Základné fakty a užitočné odkazy"
          className={styles.contentLayout}
          data-testid="breed-content-layout"
        >
          <article className={styles.mainColumn}>
            {factsCard ? (
              <div className={styles.mobileFacts} data-testid="breed-quick-facts-mobile">
                {factsCard}
              </div>
            ) : null}
            {ratings.length ? (
              <section
                id="hodnotenia"
                className={`${styles.ratingSection} ${styles.anchorSection}`}
                aria-labelledby="breed-ratings"
              >
                <PublicHeading role="panel" as="h2" id="breed-ratings">
                  Povaha v číslach
                </PublicHeading>
                <div className={styles.ratingGrid}>
                  {ratings.map(([label, value]) => (
                    <div className={styles.ratingItem} key={label}>
                      <div>
                        <strong>{label}</strong>
                        <span>{value}/5</span>
                      </div>
                      <meter min={1} max={5} value={value} aria-label={label} />
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {hasCharacteristics ? (
              <section
                id="prehlad"
                className={`${styles.readingSection} ${styles.anchorSection}`}
                aria-labelledby="breed-about"
              >
                <PublicHeading role="panel" as="h2" id="breed-about">
                  O plemene
                </PublicHeading>
                {overviewParagraphs.length ? (
                  <div className={styles.prose}>
                    <ReadingText paragraphs={overviewParagraphs} />
                  </div>
                ) : null}
                {characterParagraphs.length ? (
                  <div className={styles.characterBlock}>
                    <h3>Charakter a temperament</h3>
                    <div className={styles.prose}>
                      <ReadingText paragraphs={characterParagraphs} />
                    </div>
                  </div>
                ) : null}
                {historyParagraphs.length ? (
                  <div className={styles.characterBlock}>
                    <h3>História a pôvod plemena</h3>
                    <div className={styles.prose}>
                      <ReadingText paragraphs={historyParagraphs} />
                    </div>
                  </div>
                ) : null}
                {editorial.curiosities?.trim() ? (
                  <div className={styles.characterBlock}>
                    <h3>Zaujímavosti</h3>
                    <div className={styles.prose}>
                      <ReadingText paragraphs={textParagraphs(editorial.curiosities)} />
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
            <div className={styles.mobileRelatedArticles}>
              {relatedArticleCard("mobile")}
            </div>
            {accordions.length ? (
              <section
                id="prakticke"
                className={`${styles.practicalSection} ${styles.anchorSection}`}
                aria-labelledby="breed-practical"
              >
                <div className={styles.sectionIntro}>
                  <PublicHeading role="panel" as="h2" id="breed-practical">
                    Život a starostlivosť
                  </PublicHeading>
                </div>
                <div className={styles.accordionList}>
                  {accordions.map((item) => (
                    <BreedProfileAccordion key={item.key} title={item.title}>
                      {item.paragraphs.length ? (
                        <div className={styles.prose}>
                          <ReadingText paragraphs={item.paragraphs} />
                        </div>
                      ) : null}
                      {item.tip?.trim() ? (
                        <aside className={styles.tip}>
                          <p>{item.tip}</p>
                        </aside>
                      ) : null}
                      {item.risks?.length ? (
                        <div className={styles.riskBlock}>
                          <h4>Známe zdravotné riziká</h4>
                          <ul>
                            {item.risks.map((risk) => (
                              <li key={risk}>{risk}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {item.extraSections
                        ?.filter((section) => section.paragraphs.length > 0)
                        .map((section) => (
                          <section className={styles.riskBlock} key={section.title}>
                            <h4>{section.title}</h4>
                            <div className={styles.prose}>
                              <ReadingText paragraphs={section.paragraphs} />
                            </div>
                          </section>
                        ))}
                    </BreedProfileAccordion>
                  ))}
                </div>
              </section>
            ) : null}

            {hasCharacteristics && accordions.length >= 2 &&
            (healthParagraphs.length || healthRisks.length || goodFor.length || consider.length) ? (
              <PublicPageAffiliateBanner />
            ) : null}

            {healthParagraphs.length || healthRisks.length ? (
              <section
                id="zdravie"
                className={`${styles.readingSection} ${styles.anchorSection}`}
                aria-labelledby="breed-health-heading"
              >
                <PublicHeading role="panel" as="h2" id="breed-health-heading">
                  Zdravie plemena
                </PublicHeading>
                {healthParagraphs.length ? (
                  <div className={styles.prose}>
                    <ReadingText paragraphs={healthParagraphs} />
                  </div>
                ) : null}
                {healthRisks.length ? (
                  <div className={styles.riskBlock}>
                    <h3>Typické zdravotné riziká</h3>
                    <ul>
                      {healthRisks.map((risk) => (
                        <li key={risk}>{risk}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            ) : null}

            {goodFor.length || consider.length ? (
              <section
                id="vhodnost"
                className={`${styles.fitSection} ${styles.anchorSection}`}
                aria-labelledby="breed-fit"
                data-testid="breed-fit"
              >
                <div className={styles.sectionIntro}>
                  <PublicHeading role="panel" as="h2" id="breed-fit">
                    Je toto plemeno pre mňa?
                  </PublicHeading>
                </div>
                <div className={styles.fitGrid}>
                  {goodFor.length ? (
                    <div className={styles.fitPositive}>
                      <h3>Hodí sa pre</h3>
                      <ul>
                        {goodFor.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {consider.length ? (
                    <div className={styles.fitConsider}>
                      <h3>Treba zvážiť</h3>
                      <ul>
                        {consider.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {hasFciReference ? (
              <section
                id="fci"
                className={`${styles.fciSection} ${styles.anchorSection}`}
                aria-labelledby="breed-fci"
              >
                <div className={styles.fciHeading}>
                  <PublicHeading role="panel" as="h2" id="breed-fci">
                    Oficiálne zaradenie FCI
                  </PublicHeading>
                  <p>
                    Na hlavnom profile uvádzame iba základné zaradenie. Úplný štandard je dostupný
                    samostatne ako odborná referencia.
                  </p>
                </div>
                {fciFacts.length ? (
                  <dl className={styles.fciFacts}>
                    {fciFacts.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>
                          {fact.href ? (
                            <Link href={fact.href} className="text-link">
                              {fact.value}
                            </Link>
                          ) : (
                            fact.value
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <PublicActionLink
                  href={breedFciStandardHref(breed.slug, breed.fciGroup)}
                  className={styles.primaryLink}
                  data-testid="breed-fci-cta"
                >
                  Pozrieť celý FCI štandard <span aria-hidden="true">→</span>
                </PublicActionLink>
              </section>
            ) : null}
            {hasCharacteristics && accordions.length >= 2 && healthParagraphs.length && hasFciReference && sports.length >= 2 ? (
              <PublicPageAffiliateBanner rotationSlot={3} />
            ) : null}
            {sports.length ? (
              <section
                id="sporty"
                className={`${styles.sportsSection} ${styles.anchorSection}`}
                aria-labelledby="breed-sports-heading"
              >
                <div className={styles.sectionIntro}>
                  <PublicHeading role="panel" as="h2" id="breed-sports-heading">
                    Šport a pracovné využitie
                  </PublicHeading>
                  <p>
                    Odporúčané aktivity sú zoradené priamo v profile, aby ich nebolo potrebné hľadať
                    v rozbalených témach.
                  </p>
                </div>
                <div
                  className={styles.sportList}
                  aria-label="Vhodné športy a pracovné aktivity"
                  data-testid="breed-sports"
                >
                  {sports.map((sport) => (
                    <div key={sport.key} data-sport-key={sport.key}>
                      <div>
                        <strong>{sport.label}</strong>
                        {sport.note && !isInternalBreedSportNote(sport.note) ? <p>{sport.note}</p> : null}
                      </div>
                      {sport.rating===null?null:<span aria-label={`hodnotenie ${sport.rating} z 5`}>{sport.rating}/5</span>}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {sources.length ? (
              <section className={styles.readingSection} aria-labelledby="breed-sources">
                <PublicHeading role="panel" as="h2" id="breed-sources">
                  Odborné zdroje
                </PublicHeading>
                <ol className="breed-source-list">
                  {sources.map((source) => (
                    <li key={`${source.label}-${source.url}`}>
                      <a href={source.url} rel="noopener noreferrer" target="_blank">
                        {source.label}
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            {relations.breedingStations.length > 0 ? (
              <section
                className={`${styles.compactRelated} ${styles.anchorSection}`}
                id="chov-a-kluby"
              >
                <header>
                  <PublicHeading role="panel" as="h2">
                    Chovateľské stanice pre toto plemeno
                  </PublicHeading>
                </header>
                <div className={styles.dataCardGrid}>
                  {relations.breedingStations.slice(0, 3).map((profile) => (
                    <PublicDataCard
                      key={profile.id}
                      href={profile.href}
                      eyebrow="Chovateľská stanica"
                      title={profile.name}
                      meta={[profile.city, profile.region].filter(Boolean).join(" · ")}
                      description={profile.excerpt}
                      icon={<PawMark size={24} />}
                      actionLabel="Zobraziť profil"
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {additionalPriorityLinks.length > 0 ? (
              <section className={styles.compactRelated} aria-labelledby="breed-priority-links">
                <PublicHeading role="panel" as="h2" id="breed-priority-links">Výber chovateľa</PublicHeading>
                <RelatedEntityLinks
                  links={additionalPriorityLinks}
                  label="Chovateľské stanice a adresár"
                />
              </section>
            ) : null}

            {relations.breedClubs.length > 0 ? (
              <section
                className={`${styles.compactRelated} ${styles.anchorSection}`}
                id={relations.breedingStations.length ? undefined : "chov-a-kluby"}
              >
                <header>
                  <PublicHeading role="panel" as="h2">
                    Chovateľské kluby pre toto plemeno
                  </PublicHeading>
                </header>
                <div className={styles.dataCardGrid}>
                  {relations.breedClubs.slice(0, 3).map((profile) => (
                    <PublicDataCard
                      key={profile.id}
                      href={profile.href}
                      eyebrow="Chovateľský klub"
                      title={profile.name}
                      meta={[profile.city, profile.region].filter(Boolean).join(" · ")}
                      description={profile.excerpt}
                      icon={<PawMark size={24} />}
                      actionLabel="Zobraziť profil"
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </PublicHelpProfileDetailLayout>

        {gallery.length > 0 ? (
          <section
            className={`shell ${styles.gallerySection}`}
            aria-labelledby="breed-gallery-heading"
          >
            <PublicHeading role="panel" as="h2" id="breed-gallery-heading">
              Fotografie plemena
            </PublicHeading>
            <PublicPhotoGallery
              variant="breed"
              className={styles.galleryGrid}
              label={`Fotografie plemena ${breed.name}`}
              maxImages={gallery.length}
              images={gallery.map((item, index) => ({
                src: item.imageUrl,
                alt: item.alt || `${breed.name} – fotografia ${index + 1}`,
                caption:
                  item.caption || item.credit ? (
                    <>
                      {item.caption}
                      {item.caption && item.credit ? " · " : ""}
                      {item.credit ? <span>Foto: {item.credit}</span> : null}
                    </>
                  ) : undefined,
              }))}
              renderImage={(image) => (
                <BreedPhoto
                  src={image.src}
                  alt={image.alt}
                  loading="lazy"
                  decoding="async"
                  sizes="(max-width: 620px) calc(100vw - 32px), (max-width: 900px) 48vw, (max-width: 1280px) 31vw, 360px"
                />
              )}
            />
          </section>
        ) : null}

        {relations.similarBreeds.length > 0 ? (
          <section
            id="podobne"
            className={`breed-related-section shell ${styles.compactRelated} ${styles.anchorSection}`}
          >
            <header>
              <PublicHeading role="panel" as="h2">
                Podobné plemená
              </PublicHeading>
            </header>
            <div className="breed-similar-grid">
              {relations.similarBreeds.map((item) => (
                <Link href={item.href} key={item.id}>
                  {item.image ? (
                    <BreedPhoto
                      src={item.image}
                      alt=""
                      sizes="(max-width: 620px) 45vw, 180px"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span aria-hidden="true">
                      <PublicMediaFallback />
                    </span>
                  )}
                  <strong>{item.name}</strong>
                  <small>
                    FCI {item.fciGroup} · {item.fciSection}
                  </small>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <div className="breed-detail-footer shell">
          <Link href="/plemena" className="button button--dark">
            Späť do atlasu <ArrowIcon />
          </Link>
        </div>
      </PublicFoundation>
    </main>
  );
}
