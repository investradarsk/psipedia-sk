import { getPublicProfileArticleLinks } from "@/lib/profile-articles";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { HelpDetail } from "@/components/help-detail";
import { getPublishedHelpCase } from "@/lib/help-store";
import { getHelpCategory, helpCaseHref, helpPhotoAlt } from "@/lib/help";
import { StructuredData } from "@/components/structured-data";
import { buildContentMetadata, helpSeoFallback, resolvedCanonical } from "@/lib/content-seo";
import { buildGenericMainEntityJsonLd, buildWebPageJsonLd, SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ category: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category, slug } = await params;
  if (category === "utulky") return {};
  const item = await getPublishedHelpCase(category, slug);
  const fallback = item ? helpSeoFallback(item.title, getHelpCategory(item.category)?.singular ?? "Pomoc psom", item.city) : null;
  return item && fallback ? buildContentMetadata({ seo:item.seo, fallbackTitle:fallback.title,
    fallbackDescription:fallback.description,
    path: helpCaseHref(item),
    image: item.imageUrl || null,
    imageAlt: helpPhotoAlt(item),
    type: "article",
    publishedTime: item.publishedAt || item.createdAt,
    modifiedTime: item.updatedAt,
    section: "Pomoc psom",
  }) : {};
}

export default async function HelpCasePage({ params }: Props) {
  const { category, slug } = await params;
  if (category === "utulky") permanentRedirect(`/organizacie/${slug}`);
  const item = await getPublishedHelpCase(category, slug);
  if (!item) notFound();
  const canonical = resolvedCanonical(item.seo, helpCaseHref(item));
  const breadcrumbId = `${canonical}#breadcrumb`;
  const helpEntity = buildGenericMainEntityJsonLd({
    canonical,
    name: item.dogName?.trim() || item.title,
    description: item.description || item.excerpt,
    image: item.imageUrl,
    idSuffix: "help-case",
  });
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      buildWebPageJsonLd({
        canonical,
        name: item.title,
        description: item.description || item.excerpt,
        mainEntityId: helpEntity["@id"],
        breadcrumbId,
        datePublished: item.publishedAt || item.createdAt,
        dateModified: item.updatedAt,
      }),
      helpEntity,
      {
        "@type": "BreadcrumbList",
        "@id": breadcrumbId,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Domov", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Pomoc psom", item: `${SITE_URL}/pomoc-psom` },
          { "@type": "ListItem", position: 3, name: getHelpCategory(item.category)?.label, item: `${SITE_URL}/pomoc-psom/${item.category}` },
          { "@type": "ListItem", position: 4, name: item.title, item: canonical },
        ],
      },
    ],
  };
  const articleLinks = await getPublicProfileArticleLinks({ kind: "help", profileHrefs: [helpCaseHref(item)] });
  return <><StructuredData value={schema}/><HelpDetail item={item} articleLinks={articleLinks} /></>;
}
