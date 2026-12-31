import { PublicPageAffiliateBanner } from "@/components/public-page-affiliate-banner";
import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";
import Link from "next/link";
import { ArticleListItem } from "@/components/article-list-item";
import { ArticleCard } from "@/components/article-card";
import { Breadcrumbs } from "@/components/page-system";
import {
  PublicActionLink,
  PublicContentList,
  PublicFoundation,
  PublicSectionHeader,
  PublicSubcategoryNavigator,
  PublicPagination,
} from "@/components/public-visual-system";
import type { Article } from "@/lib/content";
import {
  getNewsCategory,
  newsCategories,
  type NewsCategorySlug,
} from "@/lib/news";
import { articleHref, articlePortalSection, type PortalSection } from "@/lib/portal";
import { newsArchiveHref } from "@/lib/news-archive";
import { serializeJsonLd, SITE_URL } from "@/lib/seo";
import styles from "./news-hub.module.css";

const NEWS_BLOCK_SIZE = 4;
const NEWS_DESCRIPTION =
  "Kompletný archív publikovaných správ, príbehov, výskumu a užitočných tém zo sveta psov.";

export function NewsHub({
  articles,
  section,
  activeCategory,
  pagination,
  landingPath = "/novinky",
}: {
  articles: Article[];
  section: PortalSection;
  activeCategory?: NewsCategorySlug;
  pagination: { page: number; query: string; hasNext: boolean };
  landingPath?: "/novinky" | "/clanky";
}) {
  const category = activeCategory ? getNewsCategory(activeCategory) : null;
  const allNews = articles.filter((article) => articlePortalSection(article) === "novinky");
  const newsArticles = category
    ? allNews.filter((article) => article.newsCategory === category.slug)
    : allNews;
  const magazineLayout = landingPath === "/novinky";
  const withInteriorAd = newsArticles.length >= 6;
  const firstRows = withInteriorAd ? newsArticles.slice(0, NEWS_BLOCK_SIZE) : newsArticles;
  const laterRows = withInteriorAd ? newsArticles.slice(NEWS_BLOCK_SIZE) : [];
  const renderNewsRows = (rows: Article[], offset = 0) => rows.map((article, index) => {
    const topic = getNewsCategory(article.newsCategory)?.label ?? "Zo sveta psov";
    const position = index + offset;
    if (magazineLayout && position % NEWS_BLOCK_SIZE === 0) {
      return (
        <div key={article.slug} role="listitem" className={styles.newsLead} data-news-lead>
          <ArticleCard article={article} variant="grid" topicLabel={topic}
            className={styles.newsLeadCard} imagePriority={position === 0} omitMissingImage />
        </div>
      );
    }
    return <ArticleListItem key={article.slug} article={article} topicLabel={topic} />;
  });
  const archivePath = category ? `/novinky/${category.slug}` : landingPath;
  const { page, query, hasNext } = pagination;
  const currentPath = newsArchiveHref(archivePath, page, query);
  const canonicalPath = query ? archivePath : currentPath;
  const title = category ? category.label : section.label;
  const intro = category
    ? category.description
    : "Aktuálne správy, výskum a príbehy zo sveta psov.";
  const categoryItems = [
    { href: newsArchiveHref(landingPath, 1, query), title: "Všetky", label: "Všetky", current: !category },
    ...newsCategories.map((item) => ({
      href: newsArchiveHref(`/novinky/${item.slug}`, 1, query),
      title: item.label,
      label: item.label,
      current: category?.slug === item.slug,
    })),
  ];
  const schema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: title,
    url: `${SITE_URL}${canonicalPath}`,
    description: category?.description ?? NEWS_DESCRIPTION,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: newsArticles.length,
      itemListElement: newsArticles.map((article, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${SITE_URL}${articleHref(article)}`,
        name: article.title,
      })),
    },
  };

  return (
    <PublicFoundation className={styles.foundation}>
      <main id="obsah">
        {!query ? <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }}
        /> : null}
        <div className={`${styles.headerShell} shell`}>
          <Breadcrumbs label="Navigácia v novinkách">
            <Link href="/">Domov</Link>
            <span>/</span>
            {category ? (
              <>
                <Link href={landingPath}>Novinky</Link>
                <span>/</span>
                <span>{category.label}</span>
              </>
            ) : (
              <span>Novinky</span>
            )}
          </Breadcrumbs>
          <PublicSectionHeader
            variant="compact"
            eyebrow="Redakčný archív"
            title={title}
            intro={intro}
          />
        </div>

        <section className={`${styles.archive} shell`} aria-labelledby="news-archive-title">
          <h2 id="news-archive-title" className={styles.visuallyHidden}>Novinky podľa kategórie</h2>
          <div className={styles.categoryNavigation} data-news-category-navigation>
            <PublicSubcategoryNavigator
              mode="compact"
              mobileLayout="grid"
              columns={6}
              label="Novinky podľa kategórie"
              items={categoryItems}
            />
          </div>

          <form method="get" action={archivePath} className={styles.archiveSearch} aria-label="Hľadanie v novinkách">
            <label htmlFor="news-archive-search">Hľadanie v novinkách</label>
            <input id="news-archive-search" name="q" type="search" defaultValue={query} maxLength={100} placeholder="Zadaj hľadané slovo" />
            <button type="submit">Hľadať</button>
            {query ? <Link href={archivePath}>Zrušiť hľadanie</Link> : null}
          </form>

          {newsArticles.length ? (
            <>
              <PublicContentList className={magazineLayout ? styles.magazineList : undefined}
                label={category ? `Novinky: ${category.label}` : "Všetky novinky"}>
                {renderNewsRows(firstRows)}
              </PublicContentList>
              {withInteriorAd ? (
                <>
                  <PublicPageAffiliateBanner />
                  <PublicContentList className={magazineLayout ? styles.magazineList : undefined} label="Ďalšie novinky">
                    {renderNewsRows(laterRows, NEWS_BLOCK_SIZE)}
                  </PublicContentList>
                </>
              ) : null}
              <PublicPagination currentPage={page} totalPages={null}
                className={styles.archivePagination} label="Stránky noviniek"
                previousHref={page > 1 ? newsArchiveHref(archivePath, page - 1, query) : undefined}
                nextHref={hasNext ? newsArchiveHref(archivePath, page + 1, query) : undefined}
                showDisabledControls={false} />
            </>
          ) : (
            <PublicEmptyState variant="context" className={styles.empty}>
              <strong>{query ? "Nenašli sme zhodu" : category ? "Prvú správu pripravujeme" : "Prvé správy pripravujeme"}</strong>
              <p>
                {query ? "Skús iné hľadané slovo alebo zruš hľadanie." : category
                  ? "Táto téma má vlastnú stálu adresu. Keď pribudne novinka, zobrazí sa tu spolu so zdrojom a dátumom aktualizácie."
                  : "Archív dopĺňame o publikované novinky so zdrojmi a dátumom aktualizácie."}
              </p>
              <PublicActionLink href={query ? archivePath : landingPath} variant="secondary">
                {query ? "Zrušiť hľadanie" : "Zobraziť všetky"}
              </PublicActionLink>
            </PublicEmptyState>
          )}
        </section>

        {!category ? (
          <section className={`${styles.trust} shell`} aria-label="Ako overujeme novinky">
            <span className="eyebrow">Najprv overiť, potom zdieľať</span>
            <h2>Silný príbeh potrebuje pevné fakty</h2>
            <p>
              Pri každej správe oddeľujeme potvrdené informácie od nepotvrdených tvrdení, uvádzame
              pôvodný zdroj a podľa potreby text aktualizujeme.
            </p>
          </section>
        ) : null}

        <section className={`${styles.footerTools} shell`} aria-label="Redakčné informácie">
          <div>
            <span className="eyebrow">Komunita vidí viac</span>
            <h2>Vieš o príbehu alebo téme, ktorú by sme mali preveriť?</h2>
            <p>
              Pošli nám námet alebo odkaz. Tip pred publikovaním preveríme a pri správe uvádzame
              zdroje aj dátum aktualizácie.
            </p>
          </div>
          <div className={styles.footerActions}>
            <PublicActionLink href="/novinky/poslat-tip" variant="primary">
              Pošli tip
            </PublicActionLink>
            <PublicActionLink href="/zasady-obsahu" variant="secondary">
              Ako overujeme obsah
            </PublicActionLink>
          </div>
        </section>
      </main>
    </PublicFoundation>
  );
}
