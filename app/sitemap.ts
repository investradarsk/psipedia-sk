import { env } from "cloudflare:workers";
import type { MetadataRoute } from "next";
import type { AdoptionD1Database } from "@/lib/adoption-store";
import { listPublishedCanonicalBreedSitemapIndex } from "@/lib/breed-store";
import { breedGroupHref, breedProfileHref, isBreedSelfCanonicalSeo } from "@/lib/breed-canonical";
import { eventHref, eventTypePortalHref, eventTypes } from "@/lib/events";
import { directoryCategories, isDirectoryCategory } from "@/lib/directory";
import { getPublishedDirectorySitemapRecords } from "@/lib/directory-sitemap";
import { listIndexableBreedingStationLandingSitemapRecords } from "@/lib/breeding-station-sitemap";
import { listIndexableDirectoryLocationLandingSitemapRecords } from "@/lib/directory-location-sitemap";
import { getPublishedArticleSitemapRecords, getPublishedEventSitemapRecords, getPublishedHelpSitemapRecords } from "@/lib/entity-sitemap";
import { helpCaseHref } from "@/lib/help";
import { listPublishedOrganizationsForSitemap } from "@/lib/help-organization-store";
import { listSitemapDogReports } from "@/lib/lost-found-dog-store";
import { dogReportHref } from "@/lib/lost-found-dogs";
import { adoptionDetailPath } from "@/lib/adoption-detail";
import { listIndexableAdoptionsForSitemap } from "@/lib/adoption-sitemap";
import { buildOrganizationSitemapEntries, isCanonicalOrganizationSlug } from "@/lib/organization-sitemap";
import { articleHref, portalSubpageHref } from "@/lib/portal";
import { portalSubpageHasEditorialValue } from "@/lib/reviews";
import { listManagedPortalSectionsForSitemap } from "@/lib/section-store";
import { SITE_URL } from "@/lib/seo";
import { publicMapLaunchEnabled } from "@/config/runtime-env";
import { assertSitemapEntityParity, type SitemapParityCandidate } from "@/lib/sitemap-parity";
import { assertValidSitemap, isSelfCanonical, latestModified, sitemapEntry, SITEMAP_REDIRECT_SOURCES } from "@/lib/sitemap-seo";
import { PUBLIC_SITEMAP_PARTS, sitemapIndexXml, sitemapUrlsetXml, type PublicSitemapPart } from "@/lib/sitemap-parts";
import { loadSitemapStages, runSitemapStageSync, SitemapStageError } from "@/lib/sitemap-runtime";

function absoluteSitemapUrl(path: string) {
  return `${SITE_URL}${path}`;
}

function isPublicMapIndexable() {
  const bindings = env as unknown as {
    PUBLIC_MAP_ENABLED?: string;
    GOOGLE_MAPS_BROWSER_API_KEY?: string;
    GOOGLE_MAPS_MAP_ID?: string;
  };
  return publicMapLaunchEnabled({
    PUBLIC_MAP_ENABLED: bindings.PUBLIC_MAP_ENABLED ?? process.env.PUBLIC_MAP_ENABLED,
    GOOGLE_MAPS_BROWSER_API_KEY: bindings.GOOGLE_MAPS_BROWSER_API_KEY ?? process.env.GOOGLE_MAPS_BROWSER_API_KEY,
    GOOGLE_MAPS_MAP_ID: bindings.GOOGLE_MAPS_MAP_ID ?? process.env.GOOGLE_MAPS_MAP_ID,
  });
}

function parityCandidate(input: SitemapParityCandidate) {
  return input;
}

type SitemapDatasets = {
  articles: Awaited<ReturnType<typeof getPublishedArticleSitemapRecords>>;
  events: Awaited<ReturnType<typeof getPublishedEventSitemapRecords>>;
  directoryProfiles: Awaited<ReturnType<typeof getPublishedDirectorySitemapRecords>>;
  breedingStationLandings: Awaited<ReturnType<typeof listIndexableBreedingStationLandingSitemapRecords>>;
  directoryLocationLandings: Awaited<ReturnType<typeof listIndexableDirectoryLocationLandingSitemapRecords>>;
  helpCases: Awaited<ReturnType<typeof getPublishedHelpSitemapRecords>>;
  managedSections: Awaited<ReturnType<typeof listManagedPortalSectionsForSitemap>>;
  breeds: Awaited<ReturnType<typeof listPublishedCanonicalBreedSitemapIndex>>;
  lostFoundReports: Awaited<ReturnType<typeof listSitemapDogReports>>;
  adoptions: Awaited<ReturnType<typeof listIndexableAdoptionsForSitemap>>;
  organizations: Awaited<ReturnType<typeof listPublishedOrganizationsForSitemap>>;
};

// Overview pages use timestamps from the full public corpus. Other leaves only
// read their dependencies; an article failure does not invalidate the breed leaf.
const sitemapPartDatasets = {
  articles: ["articles"],
  breeds: ["breeds"],
  directory: ["directoryProfiles"],
  locations: ["breedingStationLandings", "directoryLocationLandings"],
  events: ["events"],
  help: ["helpCases", "adoptions", "organizations", "lostFoundReports"],
} satisfies Record<Exclude<PublicSitemapPart, "pages">, Array<keyof SitemapDatasets>>;

async function loadSitemapDatasets(part?: PublicSitemapPart): Promise<SitemapDatasets> {
  const keys: readonly string[] | undefined = part && part !== "pages"
    ? sitemapPartDatasets[part]
    : undefined;
  const organizationDatabase = (env as unknown as { DB?: AdoptionD1Database }).DB;
  const stages = [
    { key: "articles", stage: "load-articles", load: () => getPublishedArticleSitemapRecords() },
    { key: "events", stage: "load-events", load: () => getPublishedEventSitemapRecords() },
    { key: "directoryProfiles", stage: "load-directory", load: () => getPublishedDirectorySitemapRecords() },
    { key: "breedingStationLandings", stage: "load-breeding-station-landings", load: () => listIndexableBreedingStationLandingSitemapRecords() },
    { key: "directoryLocationLandings", stage: "load-directory-location-landings", load: () => listIndexableDirectoryLocationLandingSitemapRecords() },
    { key: "helpCases", stage: "load-help-cases", load: () => getPublishedHelpSitemapRecords() },
    { key: "managedSections", stage: "load-managed-sections", load: () => listManagedPortalSectionsForSitemap() },
    { key: "breeds", stage: "load-breeds", load: () => listPublishedCanonicalBreedSitemapIndex() },
    { key: "lostFoundReports", stage: "load-lost-found", load: () => listSitemapDogReports() },
    { key: "adoptions", stage: "load-adoptions", load: () => listIndexableAdoptionsForSitemap() },
    {
      key: "organizations",
      stage: "load-organizations",
      load: () => organizationDatabase
        ? listPublishedOrganizationsForSitemap(organizationDatabase)
        : Promise.resolve([]),
    },
  ];
  const datasets = await loadSitemapStages(stages.filter(({ key }) => !keys || keys.includes(key)));
  return Object.fromEntries(stages.map(({ key }) => [key, keys && !keys.includes(key) ? [] : datasets[key]])) as SitemapDatasets;
}

function buildSitemapGroups(datasets: SitemapDatasets): Record<PublicSitemapPart, MetadataRoute.Sitemap> {
  const { articles, events, directoryProfiles, breedingStationLandings, directoryLocationLandings, helpCases, managedSections, breeds, lostFoundReports, adoptions, organizations } = datasets;
  const portalSections = managedSections.filter((section) => section.visible);
  const articleModified = (article: (typeof articles)[number]) => article.updatedAt;
  const latestArticles = latestModified(articles.map(articleModified));
  const latestEvents = latestModified(events.map((event) => event.updatedAt));
  const latestDirectory = latestModified(directoryProfiles.map((profile) => profile.updatedAt));
  const latestHelp = latestModified(helpCases.map((item) => item.updatedAt));
  const latestLostFound = latestModified(lostFoundReports.map((item) => item.updatedAt));
  const latestAdoptions = latestModified(adoptions.map((item) => item.updatedAt));
  const latestOrganizations = latestModified(organizations.map((item) => item.updatedAt));
  const latestBreeds = latestModified(breeds.map((breed) => breed.updatedAt));
  const latestSections = latestModified(portalSections.map((section) => section.updatedAt));
  const homepageModified = latestModified([
    latestArticles?.toISOString(), latestEvents?.toISOString(), latestDirectory?.toISOString(),
    latestHelp?.toISOString(), latestLostFound?.toISOString(), latestAdoptions?.toISOString(), latestBreeds?.toISOString(), latestSections?.toISOString(),
  ]);

  const articleEntries = runSitemapStageSync("build-article-entries", () => articles
    .filter((article) => {
      const path = articleHref(article);
      return article.slug?.trim() && !SITEMAP_REDIRECT_SOURCES.has(path) && isSelfCanonical(article.seo, path);
    })
    .map((article) => sitemapEntry(articleHref(article), {
      lastModified: latestModified([articleModified(article)]), changeFrequency: "monthly", priority: 0.8,
      images: article.imageUrl ? [article.imageUrl.startsWith("https://") ? article.imageUrl : `${SITE_URL}${article.imageUrl}`] : undefined,
    })));
  runSitemapStageSync("parity-articles", () => assertSitemapEntityParity("articles", articles.map((article) => {
    const path = articleHref(article);
    const redirectSource = SITEMAP_REDIRECT_SOURCES.has(path);
    const selfCanonical = isSelfCanonical(article.seo, path);
    const indexable = !redirectSource && selfCanonical;
    return parityCandidate({
      slug: article.slug,
      url: absoluteSitemapUrl(path),
      indexable,
      validStatus: true,
      exclusionReason: redirectSource ? "redirect-source" : indexable ? null : "noindex-or-noncanonical",
    });
  }), articleEntries.map((entry) => entry.url)));

  const eventEntries = runSitemapStageSync("build-event-entries", () => events
    .filter((event) => {
      const path = eventHref(event);
      return event.slug?.trim() && !SITEMAP_REDIRECT_SOURCES.has(path) && isSelfCanonical(event.seo, path);
    })
    .map((event) => sitemapEntry(eventHref(event), {
      lastModified: latestModified([event.updatedAt]), changeFrequency: "weekly", priority: 0.7,
      images: event.imageUrl ? [event.imageUrl.startsWith("https://") ? event.imageUrl : `${SITE_URL}${event.imageUrl}`] : undefined,
    })));
  runSitemapStageSync("parity-events", () => assertSitemapEntityParity("events", events.map((event) => {
    const path = eventHref(event);
    const redirectSource = SITEMAP_REDIRECT_SOURCES.has(path);
    const selfCanonical = isSelfCanonical(event.seo, path);
    const indexable = !redirectSource && selfCanonical;
    return parityCandidate({
      slug: event.slug,
      url: absoluteSitemapUrl(path),
      indexable,
      validStatus: true,
      exclusionReason: redirectSource ? "redirect-source" : indexable ? null : "noindex-or-noncanonical",
    });
  }), eventEntries.map((entry) => entry.url)));

  const directoryCandidates = runSitemapStageSync("build-directory-candidates", () => directoryProfiles.map((profile) => {
    const hasKnownCategory = isDirectoryCategory(profile.category);
    const path = hasKnownCategory && profile.slug?.trim()
      ? `/adresar/${profile.category}/${profile.slug}`
      : null;
    const legacyRedirect = profile.category === "psie-skoly";
    const redirectSource = Boolean(path) && SITEMAP_REDIRECT_SOURCES.has(path!);
    const selfCanonical = Boolean(path) && isSelfCanonical(profile.seo, path!);
    const indexable = !legacyRedirect && !redirectSource && hasKnownCategory && selfCanonical;
    const exclusionReason = legacyRedirect || redirectSource
      ? "redirect-source"
      : !hasKnownCategory
        ? "unknown-directory-category"
        : !selfCanonical && profile.slug?.trim()
          ? "noindex-or-noncanonical"
          : null;
    return {
      profile,
      path,
      parity: parityCandidate({
        slug: profile.slug,
        url: path ? absoluteSitemapUrl(path) : null,
        indexable: profile.slug?.trim() ? indexable : true,
        validStatus: profile.status === "published",
        exclusionReason,
      }),
    };
  }));
  const directoryEntries = runSitemapStageSync("build-directory-entries", () => directoryCandidates.flatMap(({ profile, path, parity }) => {
    if (!path || !parity.indexable) return [];
    return [sitemapEntry(path, {
      lastModified: latestModified([profile.updatedAt]), changeFrequency: "monthly", priority: 0.6,
    })];
  }));
  runSitemapStageSync("parity-directory", () => assertSitemapEntityParity(
    "directory",
    directoryCandidates.map((candidate) => candidate.parity),
    directoryEntries.map((entry) => entry.url),
  ));

  const helpCandidates = runSitemapStageSync("build-help-candidates", () => helpCases.map((item) => {
    const path = helpCaseHref(item);
    const representedElsewhere = item.category === "adopcia" || item.category === "utulky" || item.category === "stratene-a-najdene";
    const selfCanonical = isSelfCanonical(item.seo, path);
    const indexable = !representedElsewhere && selfCanonical;
    return {
      item,
      path,
      parity: parityCandidate({
        slug: item.slug,
        url: absoluteSitemapUrl(path),
        indexable: item.slug?.trim() ? indexable : true,
        validStatus: true,
        exclusionReason: representedElsewhere
          ? "dedicated-canonical-entity"
          : selfCanonical
            ? null
            : "noindex-or-noncanonical",
      }),
    };
  }));
  const helpEntries = runSitemapStageSync("build-help-entries", () => helpCandidates.flatMap(({ item, path, parity }) => parity.indexable && item.slug?.trim()
    ? [sitemapEntry(path, {
        lastModified: latestModified([item.updatedAt]), changeFrequency: "daily", priority: 0.8,
        images: item.imageUrl ? [item.imageUrl.startsWith("https://") ? item.imageUrl : `${SITE_URL}${item.imageUrl}`] : undefined,
      })]
    : []));
  runSitemapStageSync("parity-help", () => assertSitemapEntityParity("help", helpCandidates.map((candidate) => candidate.parity), helpEntries.map((entry) => entry.url)));

  const adoptionEntries = runSitemapStageSync("build-adoption-entries", () => adoptions
    .filter((item) => item.slug?.trim())
    .map((item) => sitemapEntry(adoptionDetailPath(item.slug), {
      lastModified: latestModified([item.updatedAt]), changeFrequency: "daily", priority: 0.8,
      images: item.mainImage ? [item.mainImage.startsWith("https://") ? item.mainImage : `${SITE_URL}${item.mainImage}`] : undefined,
    })));
  runSitemapStageSync("parity-adoptions", () => assertSitemapEntityParity("adoptions", adoptions.map((item) => parityCandidate({
    slug: item.slug,
    url: item.slug?.trim() ? absoluteSitemapUrl(adoptionDetailPath(item.slug)) : null,
    indexable: true,
    validStatus: true,
  })), adoptionEntries.map((entry) => entry.url)));

  const organizationEntries = runSitemapStageSync("build-organization-entries", () => buildOrganizationSitemapEntries(organizations));
  runSitemapStageSync("parity-organizations", () => assertSitemapEntityParity("organizations", organizations.map((organization) => {
    const hasSlug = Boolean(organization.slug?.trim());
    const canonicalSlug = hasSlug && isCanonicalOrganizationSlug(organization.slug);
    return parityCandidate({
      slug: organization.slug,
      url: canonicalSlug ? absoluteSitemapUrl(`/organizacie/${organization.slug}`) : null,
      indexable: hasSlug ? canonicalSlug : true,
      validStatus: true,
      exclusionReason: hasSlug && !canonicalSlug ? "noncanonical-slug" : null,
    });
  }), organizationEntries.map((entry) => entry.url)));

  const lostFoundEntries = runSitemapStageSync("build-lost-found-entries", () => lostFoundReports
    .filter((item) => item.slug?.trim())
    .map((item) => sitemapEntry(dogReportHref(item), {
      lastModified: latestModified([item.updatedAt]), changeFrequency: "daily", priority: 0.85,
      images: item.mainImage ? [item.mainImage.startsWith("https://") ? item.mainImage : `${SITE_URL}${item.mainImage}`] : undefined,
    })));
  runSitemapStageSync("parity-lost-found", () => assertSitemapEntityParity("lost-found", lostFoundReports.map((item) => parityCandidate({
    slug: item.slug,
    url: item.slug?.trim() ? absoluteSitemapUrl(dogReportHref(item)) : null,
    indexable: true,
    validStatus: true,
  })), lostFoundEntries.map((entry) => entry.url)));

  const breedEntries = runSitemapStageSync("build-breed-entries", () => breeds
    .filter((breed) => breed.slug?.trim() && isBreedSelfCanonicalSeo(breed.seo, breed.slug, breed.fciGroup))
    .map((breed) => sitemapEntry(breedProfileHref(breed.slug, breed.fciGroup), {
      lastModified: latestModified([breed.updatedAt]), changeFrequency: "monthly", priority: 0.8,
      images: breed.image ? [breed.image.startsWith("https://") ? breed.image : `${SITE_URL}${breed.image}`] : undefined,
    })));
  runSitemapStageSync("parity-breeds", () => assertSitemapEntityParity("breeds", breeds.map((breed) => {
    const path = breedProfileHref(breed.slug, breed.fciGroup);
    const indexable = isBreedSelfCanonicalSeo(breed.seo, breed.slug, breed.fciGroup);
    return parityCandidate({
      slug: breed.slug,
      url: absoluteSitemapUrl(path),
      indexable,
      validStatus: true,
      exclusionReason: indexable ? null : "noindex-or-noncanonical",
    });
  }), breedEntries.map((entry) => entry.url)));

  const breedGroupEntries = [...new Set(breeds.filter((breed) => breed.slug?.trim() && isBreedSelfCanonicalSeo(breed.seo, breed.slug, breed.fciGroup)).map((breed) => breed.fciGroup))]
    .filter((group) => group >= 1 && group <= 10)
    .map((group) => sitemapEntry(breedGroupHref(group), { lastModified: latestModified(breeds.filter((breed) => breed.fciGroup === group).map((breed) => breed.updatedAt)), changeFrequency: "weekly", priority: 0.75 }));

  const breedingStationLandingEntries = runSitemapStageSync("build-breeding-station-landing-entries", () => breedingStationLandings
    .map((landing) => sitemapEntry(landing.path, {
      lastModified: latestModified([landing.lastModified]),
      changeFrequency: "weekly",
      priority: 0.7,
    })));

  const directoryLocationLandingEntries = runSitemapStageSync("build-directory-location-landing-entries", () => directoryLocationLandings
    .map((landing) => sitemapEntry(landing.path, {
      lastModified: latestModified([landing.lastModified]),
      changeFrequency: "weekly",
      priority: 0.7,
    })));

  const landingEntries: MetadataRoute.Sitemap = runSitemapStageSync("build-landing-entries", () => [
    sitemapEntry("/", { lastModified: homepageModified, changeFrequency: "daily", priority: 1 }),
    sitemapEntry("/kontakt", { changeFrequency: "monthly", priority: 0.5 }),
    sitemapEntry("/psie-meniny", { changeFrequency: "monthly", priority: 0.65 }),
    ...(isPublicMapIndexable()
      ? [sitemapEntry("/mapa", { changeFrequency: "weekly", priority: 0.7 })]
      : []),
    sitemapEntry("/clanky", { lastModified: latestArticles, changeFrequency: "weekly", priority: 0.7 }),
    sitemapEntry("/clanky/plemena", { lastModified: latestArticles, changeFrequency: "weekly", priority: 0.65 }),
    sitemapEntry("/plemena", { lastModified: latestBreeds, changeFrequency: "weekly", priority: 0.7 }),
    sitemapEntry("/porovnat-plemena", { lastModified: latestBreeds, changeFrequency: "weekly", priority: 0.7 }),
    sitemapEntry("/pomoc-psom/adopcia", { lastModified: latestAdoptions, changeFrequency: "daily", priority: 0.85 }),
    sitemapEntry("/pomoc-psom/stratene-psy", { lastModified: latestLostFound, changeFrequency: "daily", priority: 0.85 }),
    sitemapEntry("/pomoc-psom/najdene-psy", { lastModified: latestLostFound, changeFrequency: "daily", priority: 0.85 }),
    // Dedicated help guide has its own public route, independent of CMS subpages.
    sitemapEntry("/pomoc-psom/nahlasit-psa-v-nudzi", { changeFrequency: "monthly", priority: 0.7 }),
    // Event types are routed from eventTypes, including types absent from the
    // managed navigation. The public route checks only the parent visibility.
    ...portalSections.filter((section) => section.slug === "podujatia").flatMap((section) =>
      eventTypes.flatMap((type) => {
        const path = eventTypePortalHref(type);
        return path && !SITEMAP_REDIRECT_SOURCES.has(path) ? [sitemapEntry(path, {
          lastModified: latestModified([section.updatedAt, latestEvents?.toISOString()]), changeFrequency: "weekly", priority: 0.7,
        })] : [];
      })),
    sitemapEntry("/organizacie", { lastModified: latestOrganizations, changeFrequency: "weekly", priority: 0.65 }),
    ...["/o-nas", "/zasady-obsahu", "/sukromie", "/cookies", "/podmienky-pouzivania", "/pravne-informacie", "/opravy-a-podnety"]
      .map((path) => sitemapEntry(path, { changeFrequency: "monthly", priority: 0.5 })),
    ...portalSections.flatMap((section) => {
      const sectionArticles = articles.filter((article) => article.portalSection === section.slug);
      const relevantModified = latestModified([
        section.updatedAt,
        ...sectionArticles.map(articleModified),
        ...(section.slug === "podujatia" ? events.map((event) => event.updatedAt) : []),
        ...(section.slug === "adresar" ? directoryProfiles.map((profile) => profile.updatedAt) : []),
        ...(section.slug === "pomoc-psom" ? [...helpCases.map((item) => item.updatedAt), ...lostFoundReports.map((item) => item.updatedAt), ...adoptions.map((item) => item.updatedAt)] : []),
        ...(section.slug === "plemena" ? breeds.map((breed) => breed.updatedAt) : []),
      ]);
      const sectionPath = `/${section.slug}`;
      return [
        ...(SITEMAP_REDIRECT_SOURCES.has(sectionPath)
          ? []
          : [sitemapEntry(sectionPath, { lastModified: relevantModified, changeFrequency: section.slug === "novinky" ? "daily" : "weekly", priority: section.slug === "novinky" ? 0.9 : 0.7 })]),
        ...section.subpages.filter((subpage) => {
          const path = portalSubpageHref(section, subpage);
          if (subpage.visible === false || SITEMAP_REDIRECT_SOURCES.has(path)) return false;
          // Specialized event-type routes above own their sitemap entries.
          if (section.slug === "podujatia" && eventTypes.some((type) => eventTypePortalHref(type) === path)) return false;
          if (section.slug !== "recenzie") return true;
          return portalSubpageHasEditorialValue(subpage) || sectionArticles.some((article) => article.portalSubpage === subpage.slug);
        }).map((subpage) => {
          const path = portalSubpageHref(section, subpage);
          const subpageModified = latestModified([
            section.updatedAt,
            ...sectionArticles.filter((article) => article.portalSubpage === subpage.slug).map(articleModified),
            ...(section.slug === "podujatia" ? events.map((event) => event.updatedAt) : []),
          ]);
          return sitemapEntry(path, { lastModified: subpageModified, changeFrequency: "weekly", priority: 0.7 });
        }),
      ];
    }),
    ...directoryCategories.map((category) => sitemapEntry(`/adresar/${category.slug}`, {
      lastModified: latestModified(directoryProfiles.filter((profile) => profile.category === category.slug).map((profile) => profile.updatedAt)),
      changeFrequency: "weekly", priority: 0.7,
    })),
  ]);

  // Some landing routes are intentionally described by both the managed portal
  // hierarchy and a specialized landing builder. Coalesce those known landing
  // representations only; detail-entity arrays above are never de-duplicated.
  const uniqueLandingEntries = [...new Map(landingEntries.map((entry) => [entry.url, entry])).values()];
  runSitemapStageSync("static-landing-parity", () => assertSitemapEntityParity(
    "static-landings",
    uniqueLandingEntries.map((entry) => parityCandidate({
      slug: new URL(entry.url).pathname || "/",
      url: entry.url,
      indexable: true,
      validStatus: true,
    })),
    uniqueLandingEntries.map((entry) => entry.url),
  ));

  return {
    pages: uniqueLandingEntries,
    articles: articleEntries,
    breeds: [...breedGroupEntries, ...breedEntries],
    directory: directoryEntries,
    locations: [...breedingStationLandingEntries, ...directoryLocationLandingEntries],
    events: eventEntries,
    help: [...helpEntries, ...adoptionEntries, ...organizationEntries, ...lostFoundEntries],
  };
}

function validateCorpus(groups: Record<PublicSitemapPart, MetadataRoute.Sitemap>) {
  const entries = Object.values(groups).flat();
  return runSitemapStageSync("global-validation", () => assertValidSitemap(entries));
}

async function sitemapDocument<T>(build: () => Promise<T>) {
  try {
    return await build();
  } catch (error) {
    // Log the stage only; row values, SQL and private profile details are not public.
    console.error(JSON.stringify({
      event: "sitemap_generation_failed",
      stage: error instanceof SitemapStageError ? error.stage : "unknown",
      kind: error instanceof Error ? error.name : "unknown",
    }));
    throw error;
  }
}

// Vinext's metadata fallback (the Cloudflare entry serves the index below).
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return sitemapDocument(async () => validateCorpus(buildSitemapGroups(await loadSitemapDatasets())));
}

export function renderPublicSitemap(part: PublicSitemapPart | "index") {
  return sitemapDocument(async () => {
    const groups = buildSitemapGroups(await loadSitemapDatasets(part === "index" ? undefined : part));
    let xml: string;
    if (part === "index") {
      // Preserve whole-corpus parity and reject failures rather than publishing an
      // index with a missing group. A genuinely empty group need not be listed.
      validateCorpus(groups);
      xml = sitemapIndexXml(SITE_URL, PUBLIC_SITEMAP_PARTS.filter((id) => groups[id].length > 0));
    } else {
      const entries = runSitemapStageSync("global-validation", () => assertValidSitemap(groups[part]));
      if (!entries.length) {
        return new Response("Sitemap not found", {
          status: 404,
          headers: { "Cache-Control": "no-store" },
        });
      }
      xml = sitemapUrlsetXml(entries);
    }
    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=0, s-maxage=600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
