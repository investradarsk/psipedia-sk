import { retryTransientPublicRead } from "@/lib/public-read-retry";
import { helpListing, helpListingPage, helpListingHref } from "@/lib/help-listing";
import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { StructuredData } from "@/components/structured-data";
import { HelpPage } from "@/components/help-page";
import { getPublishedHelpCaseCards } from "@/lib/help-store";
import { getHelpCategory, helpCaseHref, isHelpCategory, type HelpCategorySlug } from "@/lib/help";
import { buildCollectionPageJsonLd, buildListingPageMetadata, resolveListingIndexPolicy } from "@/lib/listing-seo";
import { NOINDEX_FOLLOW_ROBOTS } from "@/lib/seo";
import { slovakRegions, type SlovakRegion } from "@/lib/events";

export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function scalar(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function regionFilter(value: string | string[] | undefined): "all" | SlovakRegion {
  const clean = scalar(value).trim();
  return (slovakRegions as readonly string[]).includes(clean) ? (clean as SlovakRegion) : "all";
}

const readHelpCategoryItems = cache((category: HelpCategorySlug) =>
  retryTransientPublicRead(() => getPublishedHelpCaseCards(category), { stage: "help_listing" }),
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { category: slug } = await params;
  const category = getHelpCategory(slug);
  if (!category) return {};
  const rawSearchParams = await searchParams;
  const path = `/pomoc-psom/${category.slug}`;
  const policy = resolveListingIndexPolicy(path, rawSearchParams, { indexPagination: true });
  const metadata = buildListingPageMetadata({
    title: `${category.label} – Pomoc psom`,
    description: category.description,
    path,
    searchParams: rawSearchParams,
    indexPagination: true,
  });
  // A page outside the result range redirects in the route component. A genuinely
  // empty category must not be presented as an indexable result collection.
  if (policy.index) {
    const listing = helpListing(await readHelpCategoryItems(category.slug), { category: category.slug, page: policy.page ?? 1 });
    if (!listing.total || (policy.page !== null && policy.page !== listing.page)) {
      return { ...metadata, robots: NOINDEX_FOLLOW_ROBOTS };
    }
  }
  return metadata;
}

export default async function HelpCategoryPage({ params, searchParams }: Props) {
  const { category } = await params;
  if (!isHelpCategory(category)) notFound();
  if (category === "stratene-a-najdene") redirect("/pomoc-psom/stratene-a-najdene");
  const definition = getHelpCategory(category);
  if (!definition) notFound();
  const [items, rawSearchParams] = await Promise.all([
    readHelpCategoryItems(category),
    searchParams,
  ]);
  const initialQuery = scalar(rawSearchParams.q).trim().slice(0, 120);
  const initialActiveOnly = scalar(rawSearchParams.stav) !== "vsetky";
  const initialRegion = regionFilter(rawSearchParams.region);
  const initialPage = helpListingPage(rawSearchParams.page);
  const listing = helpListing(items, {
    category,
    query: initialQuery,
    region: initialRegion,
    activeOnly: initialActiveOnly,
    page: initialPage,
  });
  const path = `/pomoc-psom/${definition.slug}`;
  if (initialPage !== listing.page) {
    redirect(helpListingHref(path, { query: initialQuery, region: initialRegion, activeOnly: initialActiveOnly, page: listing.page }));
  }
  const policy = resolveListingIndexPolicy(path, rawSearchParams, { indexPagination: true });
  const schema = policy.index && listing.items.length > 0 ? buildCollectionPageJsonLd({
    name: definition.label,
    description: definition.description,
    path: policy.canonicalPath,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: "Pomoc psom", path: "/pomoc-psom" },
      { name: definition.label, path: policy.canonicalPath },
    ],
    items: listing.items.map((item) => ({ name: item.title, path: helpCaseHref(item) })),
  }) : null;
  return (
    <>
      {schema && <StructuredData value={schema} />}
      <HelpPage
        items={items}
        initialCategory={category}
        initialQuery={initialQuery}
        initialActiveOnly={initialActiveOnly}
        initialRegion={initialRegion}
        initialPage={listing.page}
      />
    </>
  );
}
