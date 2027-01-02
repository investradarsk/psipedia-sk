import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StructuredData } from "@/components/structured-data";
import { articleHref } from "@/lib/portal";
import { EditorialTopicArticleGrid } from "@/components/editorial-topic-article-grid";
import { PublicLandingSectionHeading } from "@/components/public-visual-system";
import { fciGroups } from "@/lib/content";
import { getPublishedBreedArticleArchivePage } from "@/lib/article-store";
import { buildCollectionPageJsonLd, buildListingPageMetadata, resolveListingIndexPolicy } from "@/lib/listing-seo";
import styles from "./archive.module.css";

type Params = Record<string, string | string[] | undefined>;
type Props = { searchParams: Promise<Params> };

export const dynamic = "force-dynamic";

const PATH = "/clanky/plemena";
const INDEX_OPTIONS = { indexPagination: true, paginationParam: "strana" } as const;
const ARCHIVE_MAX_PAGE = 1000;
const TITLE = "Články o plemenách";
const DESCRIPTION = "História, povaha, výcvik a život s jednotlivými plemenami. Články zoradené podľa dátumu a FCI skupín.";

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function archiveHref(group: number | null, query: string, page = 1): string {
  const params = new URLSearchParams();
  if (group !== null) params.set("fciGroup", String(group));
  if (query) params.set("q", query);
  if (page > 1) params.set("strana", String(page));
  const search = params.toString();
  return `${PATH}${search ? `?${search}` : ""}`;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return buildListingPageMetadata({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    searchParams: await searchParams,
    ...INDEX_OPTIONS,
  });
}

export default async function BreedArticleArchive({ searchParams }: Props) {
  const params = await searchParams;
  const groupValue = first(params.fciGroup);
  const fciGroup = /^(?:[1-9]|10)$/.test(groupValue) ? Number(groupValue) : null;
  const query = first(params.q).trim().slice(0, 100);
  const pageValue = first(params.strana).trim();
  const requestedPage = /^[1-9]\d*$/.test(pageValue) ? Number(pageValue) : 1;
  const page = Number.isSafeInteger(requestedPage) ? Math.min(requestedPage, ARCHIVE_MAX_PAGE) : 1;
  const result = await getPublishedBreedArticleArchivePage({
    fciGroup: fciGroup ?? undefined,
    query,
    page,
    pageSize: 18,
  });
  const totalPages = Math.max(1, Math.min(ARCHIVE_MAX_PAGE, Math.ceil(result.total / result.pageSize)));
  // Redirect to a real page rather than serving an empty, potentially indexable collection.
  if (requestedPage > totalPages) redirect(archiveHref(fciGroup, query, totalPages));
  const hasPrevious = page > 1;
  const hasNext = page < totalPages;
  const policy = resolveListingIndexPolicy(PATH, params, INDEX_OPTIONS);
  const schema = policy.index && result.articles.length ? buildCollectionPageJsonLd({
    name: TITLE, description: DESCRIPTION, path: policy.canonicalPath,
    breadcrumbs: [
      { name: "Domov", path: "/" },
      { name: "Plemená", path: "/plemena" },
      { name: TITLE, path: policy.canonicalPath },
    ],
    items: result.articles.map(article => ({ name: article.title, path: articleHref(article) })),
  }) : null;
  const groupLabel = fciGroup ? fciGroups.find(group => group.number === fciGroup)?.label : null;

  return (
    <main id="obsah" className={styles.page}>
      {schema && <StructuredData value={schema} />}
      <div className={styles.shell}>
        <nav className={styles.breadcrumbs} aria-label="Navigácia">
          <Link href="/">Domov</Link><span>/</span>
          <Link href="/plemena">Plemená</Link><span>/</span>
          <span>Články o plemenách</span>
        </nav>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Magazín Psipedia</p>
          <h1>Články o plemenách</h1>
          <p>História, povaha, výcvik a život s jednotlivými plemenami. Objavuj články podľa FCI skupiny.</p>
        </header>
        <form className={styles.search} action="/clanky/plemena" method="get" role="search">
          {fciGroup !== null && <input type="hidden" name="fciGroup" value={fciGroup}/>}
          <label htmlFor="breed-article-query">Hľadať medzi článkami</label>
          <div className={styles.searchControls}>
            <input id="breed-article-query" type="search" name="q" defaultValue={query}
              placeholder="Napríklad labrador alebo výcvik" maxLength={100}/>
            <button type="submit">Hľadať</button>
          </div>
        </form>
        <nav className={styles.groups} aria-label="Filtrovať články podľa FCI skupiny">
          <Link href={archiveHref(null,query)} aria-current={fciGroup === null ? "page" : undefined}
            className={fciGroup === null ? styles.active : ""}>Všetky skupiny</Link>
          {fciGroups.map(group => (
            <Link key={group.number} href={archiveHref(group.number,query)}
              aria-current={fciGroup === group.number ? "page" : undefined}
              className={fciGroup === group.number ? styles.active : ""}>
              {group.number}. {group.label}
            </Link>
          ))}
        </nav>
        <div className={styles.results}>
          <PublicLandingSectionHeading
            eyebrow="Články o plemenách"
            title={groupLabel ? `Články: ${groupLabel}` : "Najnovšie články"}
            id="breed-archive-results-heading"
          />
          <p>{result.total} {result.total === 1 ? "článok" : result.total > 1 && result.total < 5 ? "články" : "článkov"}</p>
        </div>
        {result.articles.length > 0 ? (
          <EditorialTopicArticleGrid
            articles={result.articles}
            label={groupLabel ? `Články: ${groupLabel}` : "Najnovšie články o plemenách"}
          />
        ) : (
          <div className={styles.empty}>
            <p>Pre tento výber zatiaľ nemáme publikované články.</p>
            <Link href="/clanky/plemena">Zobraziť všetky články</Link>
          </div>
        )}
        {(hasPrevious || hasNext) && (
          <nav className={styles.pagination} aria-label="Stránkovanie článkov">
            {hasPrevious && <Link href={archiveHref(fciGroup,query,page-1)} rel="prev">← Predchádzajúca strana</Link>}
            <span>Strana {page} z {totalPages}</span>
            {hasNext && <Link href={archiveHref(fciGroup,query,page+1)} rel="next">Nasledujúca strana →</Link>}
          </nav>
        )}
        <Link className={styles.back} href="/plemena">← Späť do atlasu plemien</Link>
      </div>
    </main>
  );
}
