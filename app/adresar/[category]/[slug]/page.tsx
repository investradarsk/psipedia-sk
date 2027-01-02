import { getPublicProfileArticleLinks } from "@/lib/profile-articles";
import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { DirectoryProfileDetail } from "@/components/directory-profile-detail";
import { DirectoryProfileViewTracker } from "@/components/directory-profile-view-tracker";
import { directoryProfileHref, getDirectoryCategory } from "@/lib/directory";
import { getDirectoryDetailPresentation } from "@/lib/directory-detail-presentation";
import { getPublicDirectoryCatalogAttributes } from "@/lib/directory-public-catalog-attributes";
import { getPublishedDirectoryProfile } from "@/lib/directory-store";
import { StructuredData } from "@/components/structured-data";
import { buildContentMetadata, directorySeoFallback, resolvedCanonical } from "@/lib/content-seo";
import { buildDirectoryProfileJsonLd } from "@/lib/directory-profile-schema";
import { PartnerPublicOwnership } from "@/components/partner-public-ownership";
import { getPublicPartnerSession } from "@/lib/public-partner-session";
import { PARTNER_SESSION_COOKIE } from "@/lib/partner-auth-store";
import { getPublicPartnerProfileManagementState } from "@/lib/partner-public-profile";
import {
  getPublicProfileReviewData,
  type ProfileReviewReadDatabase,
} from "@/lib/profile-review-read";
import { getPublicPartnerCommercialFlags } from "@/lib/partner-commercial-agreements";
import { getPublicMapItemsForEntity } from "@/lib/map-query";
import { getPublicMapRuntime } from "@/lib/public-map-runtime";
import { listRelatedBreedsForDirectoryProfile } from "@/lib/content-relations";
import { listPublicBreederBreedLinks, listPublicBreederClubLinks, listPublicClubStationLinks } from "@/lib/breeder-profile-relations";
import { listIndexableDirectoryProfileLocationLinks } from "@/lib/internal-discovery";

export const dynamic = "force-dynamic";
type Search = Record<string, string | string[] | undefined>;
type Props = {
  params: Promise<{ category: string; slug: string }>;
  searchParams: Promise<Search>;
};
type ReviewBindings = { DB?: ProfileReviewReadDatabase };

function reviewDatabase() {
  const database = (env as unknown as ReviewBindings).DB;
  if (!database || typeof database.prepare !== "function") {
    throw new Error("Databáza profilových recenzií zatiaľ nie je pripojená.");
  }
  return database;
}

function scalar(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const LEGACY_DIRECTORY_SLUGS: Record<string, string> = {
  "kynologicke-kluby/kynologicky-klub-jldog-brezno": "kynologicky-klub-jldog-brezno-216",
  "veterinari/veterinarna-poliklinka-althea": "veterinarna-poliklinika-althea",
};

// Merged records keep their previous public paths pointing to the surviving profile.
const MERGED_DIRECTORY_PATHS: Record<string, string> = {
  "hotely-a-opatrovanie/canislog-hotel-pre-psov": "/adresar/treneri/canislog-poprad",
};

function resolveDirectorySlug(category: string, slug: string) {
  return LEGACY_DIRECTORY_SLUGS[`${category}/${slug}`] ?? slug;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category, slug } = await params;
  const profile = await getPublishedDirectoryProfile(
    category,
    resolveDirectorySlug(category, slug),
  );
  const fallback = profile
    ? directorySeoFallback(profile.name, profile.city, profile.category)
    : null;
  return profile && fallback
    ? buildContentMetadata({
        seo: profile.seo,
        fallbackTitle: fallback.title,
        fallbackDescription: fallback.description,
        path: directoryProfileHref(profile),
        image: profile.imageUrl || null,
        imageAlt: profile.name,
      })
    : {};
}

export default async function DirectoryProfilePage({ params, searchParams }: Props) {
  const { category, slug } = await params;
  if (!getDirectoryCategory(category)) notFound();
  const mergedPath = MERGED_DIRECTORY_PATHS[`${category}/${slug}`];
  if (mergedPath) permanentRedirect(mergedPath);
  const resolvedSlug = resolveDirectorySlug(category, slug);
  if (resolvedSlug !== slug) permanentRedirect(`/adresar/${category}/${resolvedSlug}`);
  const profile = await getPublishedDirectoryProfile(category, resolvedSlug);
  if (!profile) notFound();
  const canonical = resolvedCanonical(profile.seo, directoryProfileHref(profile));
  const reviewPage = scalar((await searchParams).reviewsPage);
  // The partner check can be slow for a signed-in visitor. Start it in
  // parallel with reviews, map, relations and commercial flags below. React
  // request-scoped memoization shares the same verified session with the root
  // layout, without persisting authentication across HTTP requests.
  const partnerIdentityPromise = cookies().then((jar) => {
    const token = jar.get(PARTNER_SESSION_COOKIE)?.value;
    return token ? getPublicPartnerSession(token) : null;
  });
  const partnerStatePromise = partnerIdentityPromise.then((identity) =>
    getPublicPartnerProfileManagementState({
      accountId: identity?.accountId ?? null,
      entityType: "DIRECTORY_PROFILE",
      canonicalId: profile.id,
    }),
  );
  const commercialPromise = getPublicPartnerCommercialFlags("DIRECTORY_PROFILE", profile.id);
  const database = reviewDatabase();
  const reviewsPromise = getPublicProfileReviewData(
    database,
    {
      entityType: "DIRECTORY_PROFILE",
      canonicalId: profile.id,
      category: profile.category,
    },
    { page: reviewPage },
  )
    .then((data) => ({ data, readError: false }))
    .catch((error) => {
      console.error("Public directory profile reviews read failed", {
        profileId: profile.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return { data: null, readError: true };
    });
  const catalogAttributesPromise = getPublicDirectoryCatalogAttributes(database, profile.id, profile.category)
    .then((attributes) => ({ attributes, readError: false }))
    .catch((error) => {
      // Optional catalog read must never turn a public directory profile into HTTP 500.
      console.error("Public directory attributes unavailable", {
        profileId: profile.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return { attributes: [], readError: true };
    });
  const publicMapPromise = getPublicMapItemsForEntity(
    { entityType: "DIRECTORY_PROFILE", entityId: profile.id },
    database,
  ).catch((error) => {
    console.error("Public directory map read failed", {
      profileId: profile.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { items: [] };
  });
  const locationDiscoveryPromise = listIndexableDirectoryProfileLocationLinks(profile).catch(
    (error) => {
      console.error("Public directory location discovery read failed", {
        profileId: profile.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    },
  );
  const relatedBreedsPromise = (["chovatelske-stanice", "chovatelske-kluby"].includes(profile.category)
    ? listPublicBreederBreedLinks((env as unknown as { DB: D1Database }).DB, profile.id)
    : profile.category === "treneri" ? Promise.resolve([])
    : listRelatedBreedsForDirectoryProfile(profile.id, { limit: 6 })).catch(
    (error) => {
      console.error("Public directory breed relations read failed", {
        profileId: profile.id,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    },
  );
  const relatedClubsPromise = profile.category === "chovatelske-stanice"
    ? listPublicBreederClubLinks((env as unknown as { DB: D1Database }).DB, profile.id)
        .catch(() => [])
    : Promise.resolve([]);
  const relatedStationsPromise = profile.category === "chovatelske-kluby"
    ? listPublicClubStationLinks((env as unknown as { DB: D1Database }).DB, profile.id).catch(() => [])
    : Promise.resolve([]);
  const [articleLinks, partnerState, reviewResult, catalogResult, commercial, publicMap, relatedBreeds, locationDiscoveryLinks, relatedClubs, relatedStations] =
    await Promise.all([
      getPublicProfileArticleLinks({ kind: "directory", category: profile.category, profileHrefs: [directoryProfileHref(profile)] }),
      partnerStatePromise,
      reviewsPromise,
      catalogAttributesPromise,
      commercialPromise,
      publicMapPromise,
      relatedBreedsPromise,
      locationDiscoveryPromise,
      relatedClubsPromise,
      relatedStationsPromise,
    ]);
  const catalogAttributes = catalogResult.attributes;
  // This is the existing category-scoped V3 attributes projection; it never
  // reads historical facts. The static veterinary "Pohotovosť" definition
  // maps to attr.vet.emergency, exactly the list/map predicate.
  const emergencyAttribute = catalogAttributes.find((attribute) => attribute.label === "Pohotovosť");
  const emergencyChoice = profile.category !== "veterinari" ? undefined
    : catalogResult.readError ? "unavailable"
    : emergencyAttribute?.value === "Áno" ? "yes"
    : emergencyAttribute?.value === "Nie" ? "no"
    : null;
  const presentation = getDirectoryDetailPresentation(profile, emergencyChoice);
  const publicMapPresentation = { ...publicMap, ...getPublicMapRuntime() };
  const schema = buildDirectoryProfileJsonLd({ profile, presentation, canonical, relatedBreeds });
  return (
    <>
      <StructuredData value={schema} />
      <DirectoryProfileViewTracker profileId={profile.id} profileSlug={profile.slug} />
      <DirectoryProfileDetail
        presentation={presentation}
        articleLinks={articleLinks}
        catalogAttributes={catalogAttributes}
        reviews={reviewResult.data}
        reviewReadError={reviewResult.readError}
        commercial={commercial}
        publicMap={publicMapPresentation}
        relatedBreeds={relatedBreeds}
        relatedClubs={relatedClubs}
        relatedStations={relatedStations}
        locationDiscoveryLinks={locationDiscoveryLinks}
        management={
          <PartnerPublicOwnership embedded state={partnerState} />
        }
      />
    </>
  );
}
