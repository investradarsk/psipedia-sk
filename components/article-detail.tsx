import Link from "next/link";
import { PublicHeading } from "@/components/public-heading";
import { articleMetadataModifiedDate } from "@/lib/article-publication-dates";
import { articleCategoryHref } from "@/lib/article-category-routes";
import { PublicPhotoSwipeEnhancer } from "@/components/public-visual-system/public-photo-enhancement";
import { PublicPhotoLightboxLink } from "@/components/public-visual-system/public-photo-gallery";
import { ArticleBlocks } from "@/components/article-blocks";
import { BookOpen } from "lucide-react";
import { splitPhotoLicense, planCollapsibleArticleSources } from "@/lib/article-source-dedup";
import { ARTICLE_PARTNER_DISCLOSURE, prepareArticlePartnerDisclosure } from "@/lib/article-affiliate-disclosure";
import { responsiveMediaSrcSet } from "@/lib/responsive-media";
import { hasCompletePublicPhotoCredit } from "@/lib/public-editorial-guard";
import { AUTOMATIC_ARTICLE_PROMO_ANCHOR } from "@/lib/visual-library-anchors";
import { EditorialRichText } from "@/components/editorial-rich-text";
import { ArticleFeedback } from "@/components/article-feedback";
import { ArticlePopularitySidebar } from "@/components/article-popularity-sidebar";
import { ArticlePromo } from "@/components/article-promo";
import { ArticleContinuation } from "@/components/article-continuation";
import { FavoriteButton } from "@/components/favorite-button";
import { Breadcrumbs } from "@/components/page-system";
import { PublicContentList } from "@/components/public-visual-system";
import { ArticleListItem } from "@/components/article-list-item";
import { ShareButton } from "@/components/share-button";
import { RelatedEntityLinks } from "@/components/related-entity-links";
import type { InternalDiscoveryLink } from "@/lib/internal-discovery";
import { RelatedBreedList } from "@/components/related-entity-list";
import { AdSlot } from "@/components/ad-slot";
import { AffiliateRotatingBanner } from "@/components/affiliate-rotating-banner";
import { ZverolinkaBanner } from "@/components/zverolinka-banner";
import type { Article } from "@/lib/content";
import type { ArticleMagazineData } from "@/lib/article-magazine";
import type { ArticleDiscoveryData } from "@/lib/article-discovery";
import { resolveArticleContinuation } from "@/lib/article-continuation";
import type { EditorialAuthorProfile } from "@/lib/editorial-authors";
import { getNewsCategory } from "@/lib/news";
import {
  articleHref,
  articlePortalSection,
  getPortalSubpage,
  portalSectionLabel,
  portalSubpageHref,
  type PortalSection,
} from "@/lib/portal";
import {
  absoluteUrl,
  articleAuthorJsonLd,
  buildWebPageJsonLd,
  ORGANIZATION_ID,
  serializeJsonLd,
  SITE_URL,
} from "@/lib/seo";
import {
  articleBlockHeadings,
  articleBlockPlainText,
  buildArticleFaqJsonLd,
  legacyArticleBlocks,
  publicArticleBlocks,
} from "@/lib/article-blocks";
import { editorialRichTextPlainText, legacyRichTextToDocument } from "@/lib/editorial-content";
import { AD_PLACEMENTS } from "@/lib/monetization";
import type { PublicRelatedBreed } from "@/lib/content-relations";
import styles from "./article-detail.module.css";
import { ImageDisplay } from "@/components/image-display";
import { legacyArticleDetail } from "@/lib/image-display";

function safeExternalImageCreditUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function ArticleDetail({
  article,
  magazine,
  discovery,
  qualifiedReads = null,
  portalSection,
  authorProfile,
  relatedBreeds = [],
  priorityLinks = [],
}: {
  article: Article;
  magazine: ArticleMagazineData;
  discovery: ArticleDiscoveryData;
  /** Null means unavailable, zero means no qualified reads yet. */
  qualifiedReads?: number | null;
  portalSection?: PortalSection;
  authorProfile?: EditorialAuthorProfile | null;
  relatedBreeds?: PublicRelatedBreed[];
  priorityLinks?: InternalDiscoveryLink[];
}) {
  const section = articlePortalSection(article);
  const sectionHref = section === "clanky" ? "/clanky" : `/${section}`;
  const newsCategory = section === "novinky" ? getNewsCategory(article.newsCategory) : null;
  // Canonical section + subsection takes precedence over the legacy editorial category.
  // The fallback is for older records without a valid assigned subsection.
  const managedTopic = article.portalSubpage
    ? portalSection?.slug === section
      ? portalSection.subpages.find(
          (item) => item.slug === article.portalSubpage && item.visible !== false,
        )
      : getPortalSubpage(section, article.portalSubpage)?.subpage
    : null;
  const topicHref = newsCategory
    ? `/novinky/${newsCategory.slug}`
    : managedTopic
      ? portalSubpageHref({ slug: section }, managedTopic)
      : articleCategoryHref(article.category);
  const topicLabel = newsCategory?.label ?? managedTopic?.label ?? article.category;
  // The editorial format (guide/test) and the subject (e.g. Hračky) are separate metadata.
  const reviewTypeLabel = section === "recenzie"
    ? article.reviewFormat === "test" ? "Redakčný test"
      : article.reviewFormat === "guide" || article.slug === "lizacia-podlozka-pre-psa-vyber-pouzivanie"
        ? "Nákupný sprievodca" : null
    : null;
  const canonical = absoluteUrl(article.seo?.canonicalUrl || articleHref(article));
  const image = article.image ? absoluteUrl(article.image) : undefined;
  const {credit, license} = splitPhotoLicense(article.imageCredit);
  const imageCreditHref = safeExternalImageCreditUrl(article.imageCreditUrl);
  const showImageMeta = Boolean(
    article.image && (article.imageCaption || article.imageCredit || imageCreditHref),
  );
  const authorName = authorProfile?.displayName || article.author;
  const authorRole = authorProfile?.role?.trim();
  const showAuthorRole = Boolean(
    authorRole && !authorName.toLocaleLowerCase("sk").includes(authorRole.toLocaleLowerCase("sk")),
  );
  const blocks = publicArticleBlocks(article.blocks?.length
    ? article.blocks
    : legacyArticleBlocks(article.sections, article.sources), {
    hasImageCredit: hasCompletePublicPhotoCredit(article.imageCredit, article.imageCreditUrl),
  });
  const introDocument = article.introRichText ?? legacyRichTextToDocument(article.intro);
  const takeawayDocument = article.takeawayRichText ?? legacyRichTextToDocument(article.takeaway);
  // Remove legacy inline disclosure from the public article only. Notion/D1 remain unchanged.
  const { blocks: publicBlocks, showDisclosure } = prepareArticlePartnerDisclosure(blocks, introDocument, takeawayDocument);
  const { contentBlocks, manualBlocks, sourceBlocks, sourceCount } = planCollapsibleArticleSources(publicBlocks, imageCreditHref);
  const showTakeaway = editorialRichTextPlainText(takeawayDocument).length > 0;
  const headings = articleBlockHeadings(contentBlocks);
  const tocHeadings = headings.filter((heading) => heading.level === 2);
  const showTableOfContents = tocHeadings.length >= 3;
  const showUpdated = article.showUpdated ?? article.updatedDateIso !== article.dateIso;
  const wordCount = [
    editorialRichTextPlainText(introDocument),
    editorialRichTextPlainText(takeawayDocument),
    articleBlockPlainText(publicBlocks),
  ]
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const endRecommendationPool = [
    ...(!magazine.manualRelatedResolved && magazine.midRelated ? [magazine.midRelated] : []),
    ...magazine.endRelated,
  ];
  const relatedItems = endRecommendationPool
    .filter(
      (item, index, items) =>
        item.slug !== article.slug &&
        items.findIndex((candidate) => candidate.slug === item.slug) === index,
    )
    .slice(0, 3);
  const continuation = resolveArticleContinuation({
    article,
    topicHref,
    topicLabel,
    sidebarPromoKey: discovery.promo?.promoKey,
    relatedHrefs: relatedItems.map((item) => articleHref(item)),
  });
  const legacyDetailConfig = legacyArticleDetail(
    article.imageDisplay,
    article.imageFocusX,
    article.imageFocusY,
  );
  const detailImageConfig = article.detailImageDisplay ?? legacyDetailConfig;
  const hasPopularity =
    discovery.popularity["24h"].length > 0 || discovery.popularity["7d"].length > 0;
  const showDiscoverySidebar = hasPopularity || Boolean(discovery.promo);

  const metadataModifiedDate = articleMetadataModifiedDate(article.dateIso, article.updatedDateIso);
  const faqJsonLd = buildArticleFaqJsonLd(contentBlocks, canonical);
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": section === "novinky" ? "NewsArticle" : "Article",
        "@id": `${canonical}#article`,
        url: canonical,
        mainEntityOfPage: { "@id": canonical },
        headline: article.title,
        description: article.excerpt,
        datePublished: article.dateIso,
        dateModified: metadataModifiedDate,
        inLanguage: "sk-SK",
        isAccessibleForFree: true,
        articleSection: topicLabel,
        keywords: [
          article.seo?.focusKeyword,
          portalSectionLabel(section),
          topicLabel,
          article.category,
          "psy",
        ].filter(Boolean),
        wordCount,
        author: articleAuthorJsonLd(authorName),
        publisher: { "@id": ORGANIZATION_ID },
        image: image ? [image] : undefined,
        thumbnailUrl: image,
      },
      buildWebPageJsonLd({
        canonical,
        name: article.title,
        description: article.excerpt,
        mainEntityId: `${canonical}#article`,
        breadcrumbId: `${canonical}#breadcrumb`,
        datePublished: article.dateIso,
        dateModified: metadataModifiedDate,
      }),
      {
        "@type": "BreadcrumbList",
        "@id": `${canonical}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Domov", item: SITE_URL },
          {
            "@type": "ListItem",
            position: 2,
            name: portalSectionLabel(section),
            item: `${SITE_URL}${sectionHref}`,
          },
          { "@type": "ListItem", position: 3, name: topicLabel, item: `${SITE_URL}${topicHref}` },
          { "@type": "ListItem", position: 4, name: article.title, item: canonical },
        ],
      },
      ...(faqJsonLd ? [faqJsonLd] : []),
    ],
  };
  const shareLabel =
    section === "novinky"
      ? "Zdieľať novinku"
      : section === "recenzie"
        ? "Zdieľať recenziu"
        : "Zdieľať článok";
  const favoriteHint = "Článok si môžeš uložiť v tomto zariadení a vrátiť sa k nemu neskôr.";

  return (
    <main id="obsah" className={styles.modernArticle}
      data-public-managed-article={"id" in article && typeof article.id === "number" ? article.id : undefined}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
      />
      <div className={`${styles.articleLayout} shell`} data-article-layout>
        <div className={styles.articleMainColumn}>
          <PublicPhotoSwipeEnhancer>
          <header className={styles.hero} data-article-reading-start>
            <Breadcrumbs label="Navigácia v článku">
              <Link href="/">Domov</Link>
              <span>/</span>
              <Link href={sectionHref}>{portalSectionLabel(section)}</Link>
              <span>/</span>
              <Link href={topicHref}>{topicLabel}</Link>
            </Breadcrumbs>
            <div className={styles.heroGrid}>
              <div className={styles.title}>
                <span className={styles.kicker}>
                  {reviewTypeLabel ? `${reviewTypeLabel} · Téma: ${topicLabel}` : `${portalSectionLabel(section)} · ${topicLabel}`}
                </span>
                <h1>{article.title}</h1>
                <div className={styles.metaActions}>
                  <div className={styles.bylineWrap}>
                    <div className={styles.authorIdentity}>
                      {authorProfile?.avatarUrl ? (
                        <img src={authorProfile.avatarUrl} alt="" loading="lazy" decoding="async" />
                      ) : null}
                      <span>
                        <strong>{authorName}</strong>
                        {showAuthorRole ? <small>{authorRole}</small> : null}
                      </span>
                    </div>
                    <div className={styles.articleMeta}>
                      <span>
                        Publikované <time dateTime={article.dateIso}>{article.date}</time>
                      </span>
                      {showUpdated ? (
                        <span>
                          Aktualizované{" "}
                          <time dateTime={article.updatedDateIso}>{article.updatedDate}</time>
                        </span>
                      ) : null}
                      {typeof qualifiedReads === "number" && Number.isFinite(qualifiedReads) && qualifiedReads >= 10 ? (
                        <span data-article-qualified-reads>
                          Prečítané <strong>{new Intl.NumberFormat("sk-SK").format(qualifiedReads)}×</strong>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className={styles.utilityActions}>
                    <div className={styles.favoriteAction} title={favoriteHint}>
                      <FavoriteButton slug={article.slug} />
                    </div>
                    <ShareButton title={article.title} label={shareLabel} url={canonical} compact />
                  </div>
                </div>
              </div>
              {article.image ? (
                <figure className={styles.heroFigure}>
                  <div
                    className={`${styles.heroMedia} ${!detailImageConfig || detailImageConfig.mode === "natural" ? styles.heroNatural : ""}`}
                  >
                    <PublicPhotoLightboxLink src={article.image} alt={article.imageAlt || article.title} caption={[article.imageCaption, article.imageCredit && `Foto: ${[credit,license?.label].filter(Boolean).join(", ")}`].filter(Boolean).join(" · ")} grouped>
                    <ImageDisplay
                      context="detail"
                      config={detailImageConfig}
                      imageClassName="article-hero-image"
                      src={article.image}
                      alt={article.imageAlt || article.title}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      srcSet={responsiveMediaSrcSet(article.image, [640, 960, 1280, 1600, 1920])}
                      sizes="(max-width: 760px) 100vw, (max-width: 1200px) 90vw, 1100px"
                    />
                    </PublicPhotoLightboxLink>
                  </div>
                  {showImageMeta ? (
                    <figcaption className={styles.heroImageMeta}>
                      {article.imageCaption ? <span>{article.imageCaption}</span> : null}
                      {article.imageCaption && (article.imageCredit || imageCreditHref) ? (
                        <span aria-hidden="true"> · </span>
                      ) : null}
                      {article.imageCredit || imageCreditHref ? (
                        <span>
                          Foto:{" "}
                          {imageCreditHref ? (
                            <a href={imageCreditHref} target="_blank" rel="noopener noreferrer">
                              {credit || "Zdroj fotografie"}
                            </a>
                          ) : (
                            credit
                          )}
                          {license && <> · <a href={license.href} target="_blank" rel="noopener noreferrer">{license.label}</a></>}
                        </span>
                      ) : null}
                    </figcaption>
                  ) : null}
                </figure>
              ) : null}
            </div>
          </header>

          <div className={styles.readingShell}>
            <article className="article-prose" data-article-reading-end>
              <p className={styles.standfirst} data-article-standfirst>
                {article.excerpt}
              </p>
              <EditorialRichText
                className="article-intro"
                document={introDocument}
                keyPrefix="article-intro"
              />
              <ZverolinkaBanner placement="article" />
              {showTakeaway ? (
                <aside className="takeaway-box" aria-label="To najdôležitejšie">
                  <EditorialRichText document={takeawayDocument} keyPrefix="article-takeaway" />
                </aside>
              ) : null}
              {showTableOfContents ? (
                <details className={styles.toc}>
                  <summary className={styles.tocTitle}>Obsah článku</summary>
                  <nav aria-label="Obsah článku">
                    <ol>
                      {tocHeadings.map((heading) => (
                        <li key={heading.blockId}>
                          <a href={`#${heading.id}`}>{heading.text}</a>
                        </li>
                      ))}
                    </ol>
                  </nav>
                </details>
              ) : null}
              <ArticleBlocks blocks={contentBlocks} promoUtcDay={discovery.utcDay} groupedPhotos relatedImages={magazine.relatedImages} profileCards={magazine.profileCards} withAffiliateSlots />
              {sourceCount > 0 ? (
                <details className={styles.sourceDetails} data-article-sources>
                  <summary className={styles.sourceSummary}>
                    <BookOpen size={23} strokeWidth={1.7} aria-hidden="true" />
                    <span className={styles.sourceSummaryText}>
                      <strong>Zdroje a literatúra</strong>
                      <small>{sourceCount === 1 ? "1 použitý zdroj" : sourceCount < 5
                        ? `${sourceCount} použité zdroje` : `${sourceCount} použitých zdrojov`}</small>
                    </span>
                  </summary>
                  <div className={styles.sourceContent}>
                    <ArticleBlocks blocks={[...manualBlocks, ...sourceBlocks]}
                      promoUtcDay={discovery.utcDay} sourceHeading="" groupedPhotos relatedImages={magazine.relatedImages} profileCards={magazine.profileCards} />
                  </div>
                </details>
              ) : null}
              <AdSlot placementId={AD_PLACEMENTS.ARTICLE_END.id} />
              <p className="article-disclaimer">
                {section === "novinky"
                  ? sourceCount > 0
                    ? `Správa vychádza z uvedených zdrojov a pri ďalšom vývoji udalosti ju aktualizujeme.${showUpdated ? " Dátum poslednej úpravy je uvedený pri titulku." : ""}`
                    : `Správu pri ďalšom vývoji udalosti priebežne aktualizujeme.${showUpdated ? " Dátum poslednej úpravy je uvedený pri titulku." : ""}`
                  : section === "recenzie"
                    ? "Recenzie a testy majú informačný charakter."
                    : "Obsah je informačný a nenahrádza individuálne vyšetrenie veterinárom ani prácu s kvalifikovaným trénerom, ak ju situácia vyžaduje."}{" "}
                <Link href="/opravy-a-podnety">Nahlásiť chybu alebo požiadať o opravu.</Link>
                {showDisclosure ? (
                  <span className={styles.partnerDisclosure} data-article-partner-disclosure>{ARTICLE_PARTNER_DISCLOSURE}</span>
                ) : null}
              </p>
              <div className={styles.endActions} id="zdielat-clanok">
                <ShareButton title={article.title} label={shareLabel} url={canonical} />
              </div>
              <ArticleFeedback articlePath={articleHref(article)} articleTitle={article.title} articleSlug={article.slug} />
              {/* Preserve the same mobile baseline affiliate and its footer fallback; only move it down. */}
              <div className={styles.mobileAffiliateBanner} data-article-mobile-affiliate-banner>
                <AffiliateRotatingBanner placement="horizontal" compact />
              </div>
            </article>
          </div>
          </PublicPhotoSwipeEnhancer>
        </div>

        {showDiscoverySidebar ? (
          <aside
            className={styles.sidebar}
            aria-label="Objavte ďalší obsah"
            data-article-discovery-sidebar
          >
            <div className={styles.sidebarSticky}>
              <ArticlePopularitySidebar
                popularity={discovery.popularity}
                initialWindow={discovery.initialWindow}
              />
              {discovery.promo ? (
                <div className={styles.sidebarPromo} data-automatic-article-promo>
                  <ArticlePromo
                    anchorId={AUTOMATIC_ARTICLE_PROMO_ANCHOR}
                    promoKey={discovery.promo.promoKey}
                    variant="auto"
                    seed={discovery.promo.seed}
                    utcDay={discovery.utcDay}
                    compact
                  />
                </div>
              ) : null}
              <AffiliateRotatingBanner placement="sidebar" />
            </div>
          </aside>
        ) : null}
      </div>

      {priorityLinks.length > 0 ? (
        <section className={styles.relatedSection} aria-labelledby="article-priority-links">
          <div className={`${styles.relatedInner} shell`}>
            <PublicHeading as="h2" role="section" id="article-priority-links">Kam ďalej</PublicHeading>
            <RelatedEntityLinks links={priorityLinks} label="Súvisiace služby a sprievodcovia" />
          </div>
        </section>
      ) : null}

      {relatedBreeds.length > 0 ? (
        <section
          className={styles.relatedSection}
          aria-labelledby="article-related-breeds-title"
          data-explicit-content-relation="article-breed"
        >
          <div className={`${styles.relatedInner} shell`}>
            <span className="eyebrow">Súvisiace plemená</span>
            <h2 id="article-related-breeds-title">Plemená prepojené s týmto článkom</h2>
            <RelatedBreedList breeds={relatedBreeds} label="Plemená prepojené s týmto článkom" />
          </div>
        </section>
      ) : null}

      {relatedItems.length > 0 ? (
        <section className={`${styles.relatedSection} related-section`} data-analytics-related-content>
          <div className={`${styles.relatedInner} shell`}>
            <span className="eyebrow">Pokračovať v čítaní</span>
            <PublicHeading as="h2" role="section">
              Ďalšie články
            </PublicHeading>
            <PublicContentList label="Ďalšie články k téme" className={styles.relatedList}>
              {relatedItems.map((item) => (
                <ArticleListItem key={item.slug} article={item} desktopLayout="stacked" />
              ))}
            </PublicContentList>
          </div>
        </section>
      ) : null}

      {continuation ? <ArticleContinuation next={continuation} /> : null}
    </main>
  );
}
