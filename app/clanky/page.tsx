import { retryTransientPublicRead } from "@/lib/public-read-retry";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ArticleBrowser } from "@/components/article-browser";
import { HomePortalSearch } from "@/components/home-portal-search";
import { ArticlePopularitySidebar } from "@/components/article-popularity-sidebar";
import { ArticlePromo } from "@/components/article-promo";
import { ARTICLE_LISTING_PROMO_ANCHOR, HERO_ARTICLES_ANCHOR } from "@/lib/visual-library-anchors";
import { getArticleDiscoveryData } from "@/lib/article-discovery";
import styles from "./article-listing.module.css";
import { Breadcrumbs } from "@/components/page-system";
import { PublicContentShell, UnifiedSectionHero, UnifiedSectionHeroShell } from "@/components/public-visual-system";
import { StructuredData } from "@/components/structured-data";
import { getPublishedArticleArchivePage } from "@/lib/article-store";
import { ARTICLE_ARCHIVE_INDEX_OPTIONS, articleArchiveHref, parseArticleArchive } from "@/lib/article-archive";
import { buildCollectionPageJsonLd, buildListingPageMetadata, resolveListingIndexPolicy } from "@/lib/listing-seo";
import { articleHref } from "@/lib/portal";
import { getSectionHeroVisual } from "@/lib/section-visual-store";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Primitive keys memoize the same bounded D1 read for metadata and page render.
const readArchive = cache((category: string, query: string, page: number) =>
  retryTransientPublicRead(() => getPublishedArticleArchivePage(parseArticleArchive({
    tema: category, hladat: query, strana: String(page),
  })), { stage: "article_listing" }),
);

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  const state = parseArticleArchive(params);
  const policy = resolveListingIndexPolicy("/clanky", params, ARTICLE_ARCHIVE_INDEX_OPTIONS);
  const metadata = buildListingPageMetadata({
    title: state.page > 1 && policy.index ? `Všetky články – strana ${state.page}` : "Všetky články",
    description: "Spoločný archív odborných článkov, noviniek, recenzií a praktických návodov o psoch.",
    path: "/clanky",
    searchParams: params,
    ...ARTICLE_ARCHIVE_INDEX_OPTIONS,
  });
  if (policy.index && !(await readArchive(state.category.slug, state.query, state.page)).articles.length) {
    return { ...metadata, robots: { index: false, follow: true } };
  }
  return metadata;
}

export default async function ArticlesPage({ searchParams }: Props) {
  const params = await searchParams;
  const state = parseArticleArchive(params);
  const policy = resolveListingIndexPolicy("/clanky", params, ARTICLE_ARCHIVE_INDEX_OPTIONS);
  const [archive, heroVisual, discovery] = await Promise.all([
    readArchive(state.category.slug, state.query, state.page),
    retryTransientPublicRead(() => getSectionHeroVisual("section.novinky")),
    getArticleDiscoveryData({ slug: "article-listing", portalSection: "novinky" }),
  ]);
  const lastPage = Math.max(1, Math.ceil(archive.total / archive.pageSize));
  if (state.page > lastPage) redirect(articleArchiveHref(state, lastPage));
  const articles = archive.articles;
  const schema = policy.index && articles.length ? buildCollectionPageJsonLd({
    name: "Všetky články",
    description: "Spoločný archív odborných článkov, noviniek, recenzií a praktických návodov o psoch.",
    path: policy.canonicalPath,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: "Všetky články", path: policy.canonicalPath },
    ],
    items: articles.map((article) => ({ name: article.title, path: articleHref(article) })),
  }) : null;

  return (
    <>
      {schema && <StructuredData value={schema} />}
      <main id="obsah">
        <UnifiedSectionHeroShell id={HERO_ARTICLES_ANCHOR}>
          <UnifiedSectionHero
            contentSource="route"
            breadcrumbs={<Breadcrumbs><Link href="/">Domov</Link><span>/</span><span>Všetky články</span></Breadcrumbs>}
            eyebrow="Psipedia"
            title="Všetky články"
            intro="Články, novinky, recenzie a praktické návody z celej Psipedie na jednom mieste."
            visual={heroVisual}
            portalSearchSlot={
              <HomePortalSearch
                action="/clanky"
                id="article-hero-search"
                inputName="hladat"
                label="Hľadať v magazíne"
                panelLabel="Vyhľadávanie článkov"
                eyebrow="ČO HĽADÁŠ?"
                title="Nájdi článok alebo radu"
                placeholder="Hľadať v magazíne"
                buttonLabel="Hľadať"
                defaultValue={state.query}
                allowEmpty
                hidden={state.category.slug ? [{ name: "tema", value: state.category.slug }] : []}
                shortcuts={[]}
                searchScope="articles"
              />
            }
          />
        </UnifiedSectionHeroShell>
        <section className="page-body">
          <PublicContentShell variant="listing">
          <div className={styles.layout} data-article-listing-layout>
            <ArticleBrowser
              articles={articles.map(({slug,title,excerpt,category,date,dateIso,image,imageAlt,accent,
                portalSection,newsCategory,imageDisplay,imageFocusX,imageFocusY,thumbnailImageDisplay})=>({
                slug,title,excerpt,category,date,dateIso,image,imageAlt,accent,
                portalSection,newsCategory,imageDisplay,imageFocusX,imageFocusY,thumbnailImageDisplay,
              }))}
              hidePrimarySearch
              archive={{ state, total: archive.total, pageSize: archive.pageSize }}
              sidebar={<aside className={styles.sidebar} aria-label="Objavte ďalší obsah" data-article-discovery-sidebar>
                <div className={styles.sidebarSticky}>
                  <ArticlePopularitySidebar popularity={discovery.popularity} initialWindow={discovery.initialWindow} />
                  {discovery.promo ? (
                    <div className={styles.promo} data-automatic-article-promo>
                      <ArticlePromo anchorId={ARTICLE_LISTING_PROMO_ANCHOR} promoKey={discovery.promo.promoKey} variant="auto"
                        seed={discovery.promo.seed} utcDay={discovery.utcDay} compact />
                    </div>
                  ) : null}
                </div>
              </aside>}
            />
          </div>
          </PublicContentShell>
        </section>
      </main>
    </>
  );
}
