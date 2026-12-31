"use client";

import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";
import { PublicTextInput } from "@/components/public-visual-system/public-form-controls";
import { PublicActionButton, PublicPagination } from "@/components/public-visual-system";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { archiveCategories, articleArchiveHref, type ArticleArchiveState } from "@/lib/article-archive";
import { ArticleListItem } from "@/components/article-list-item";
import { articleListCardAnchor } from "@/lib/visual-library-anchors";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ArticleListingCard } from "@/lib/content";
import { articleSearchTerms, matchesArticleText } from "@/lib/article-search-text";
import { SearchIcon } from "./icons";

const filters = ["Všetky", "Novinky", "Šteniatka", "Plemená", "Výcvik", "Zdravie", "Výživa", "Život so psom"];
const INITIAL_COUNT = 12;
const NEXT_COUNT = 12;

function matchesCategory(article: ArticleListingCard, category: string) {
  if (category === "Všetky") return true;
  if (category === "Novinky") return article.portalSection === "novinky";
  if (category === "Šteniatka") return article.portalSection === "steniatka";
  return article.category === category;
}

function ArchiveArticleRow({ article }: { article: ArticleListingCard }) {
  // Use the same article preview as the homepage and editorial section lists.
  return (
    <div role="listitem">
      <ArticleListItem
        article={article}
        anchorId={articleListCardAnchor(article.slug)}
        listItem={false}
      />
    </div>
  );
}

/** Continuous article list alongside discovery: no blank gap below a taller sidebar. */
function LegacyArticleBrowser({
  articles,
  initialCategory = "Všetky",
  initialQuery = "",
  hidePrimarySearch = false,
  sidebar,
}: {
  articles: ArticleListingCard[];
  initialCategory?: string;
  initialQuery?: string;
  hidePrimarySearch?: boolean;
  sidebar?: ReactNode;
}) {
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState(initialQuery);
  const [shown, setShown] = useState(INITIAL_COUNT);
  useEffect(() => {
    if (!hidePrimarySearch) return;
    const form = document.querySelector<HTMLFormElement>('form[data-public-search-form="articles"]');
    if (!form) return;
    const slugs: Record<string, string> = {
      "Novinky": "novinky", "Šteniatka": "steniatka", "Plemená": "plemena",
      "Výcvik": "vycvik", "Zdravie": "zdravie",
      "Výživa": "vyziva", "Život so psom": "zivot-so-psom",
    };
    const slug = slugs[category] ?? "";
    let field = form.querySelector<HTMLInputElement>('input[type="hidden"][name="tema"]');
    if (!slug) { field?.remove(); return; }
    if (!field) {
      field = document.createElement("input");
      field.type = "hidden";
      field.name = "tema";
      form.appendChild(field);
    }
    field.value = slug;
  }, [category, hidePrimarySearch]);

  useEffect(() => {
    if (!hidePrimarySearch) return;
    // The hero input is rendered by the server. In a fast Playwright/user interaction
    // its value can change before this client-side effect has attached listeners.
    // Read the current value once, then use delegated input events for live filtering.
    const sync = (value: string) => {
      setQuery(value);
      setShown(INITIAL_COUNT);
    };
    const input = document.getElementById("article-hero-search");
    if (input instanceof HTMLInputElement) sync(input.value);
    const onInput = (event: Event) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      if (event.target.id === "article-hero-search") sync(event.target.value);
    };
    document.addEventListener("input", onInput, true);
    return () => document.removeEventListener("input", onInput, true);
  }, [hidePrimarySearch]);

  const visible = useMemo(() => {
    const terms = articleSearchTerms(query);
    return articles.filter((article) => {
      const categoryMatch = matchesCategory(article, category);
      const section = article.portalSection === "steniatka" ? "Šteniatka" : article.portalSection === "novinky" ? "Novinky" : "";
      const queryMatch = matchesArticleText(
        `${article.title} ${article.excerpt} ${article.category} ${section}`,
        terms,
      );
      return categoryMatch && queryMatch;
    });
  }, [articles, category, query]);
  const displayed = visible.slice(0, shown);
  const featured = sidebar ? displayed.slice(0, 3) : [];
  const remaining = sidebar ? displayed.slice(3) : displayed;

  return (
    <div className="article-browser article-browser--listing">
      <div className="browser-toolbar">
        <div className="filter-row" role="group" aria-label="Filtrovať magazín podľa témy">
          {filters.map((filter) => (
            <button
              type="button"
              key={filter}
              className={filter === category ? "is-active" : ""}
              aria-pressed={filter === category}
              onClick={() => { setCategory(filter); setShown(INITIAL_COUNT); }}
            >
              {filter}
            </button>
          ))}
        </div>
        {!hidePrimarySearch && <label className="inline-search">
          <SearchIcon size={19} />
          <span className="sr-only">Hľadať v magazíne</span>
          <PublicTextInput appearance="context" value={query} onChange={(event) => { setQuery(event.target.value); setShown(INITIAL_COUNT); }} placeholder="Hľadať v magazíne" />
        </label>}
      </div>

      <p className="result-count" aria-live="polite">
        {visible.length === 1 ? "1 výsledok" : `${visible.length} ${visible.length >= 2 && visible.length <= 4 ? "výsledky" : "výsledkov"}`}
        {query.trim() && <> pre „{query.trim()}“</>}
      </p>

      {visible.length > 0 ? (
        <>
          {sidebar && <div className="article-listing-intro">
            <div className="article-listing-lead-list" role="list" aria-label="Články">
              {[...featured, ...remaining].map((article) => <ArchiveArticleRow article={article} key={article.slug} />)}
            </div>
            {sidebar}
          </div>}
          {!sidebar && remaining.length > 0 && <div className="article-grid article-grid--listing article-grid--compact" role="list" data-article-listing-grid>
            {remaining.map((article) => <ArchiveArticleRow article={article} key={article.slug} />)}
          </div>}
          {displayed.length < visible.length && (
            <div className="article-listing-load-more">
              <PublicActionButton type="button" variant="primary" onClick={() => setShown((current) => current + NEXT_COUNT)}>
                Načítať ďalšie články
              </PublicActionButton>
              <span aria-live="polite">{displayed.length} z {visible.length}</span>
            </div>
          )}
        </>
      ) : (
        <PublicEmptyState variant="listing" icon="🐾" title="Na túto stopu sme ešte nenarazili" description="Skús kratší výraz alebo inú tému.">
          <button type="button" className="button button--dark" onClick={() => {
            setQuery("");
            setCategory("Všetky");
            setShown(INITIAL_COUNT);
            const heroInput = document.getElementById("article-hero-search");
            if (heroInput instanceof HTMLInputElement) heroInput.value = "";
          }}>
            Zobraziť celý magazín
          </button>
        </PublicEmptyState>
      )}
    </div>
  );
}

type ArchiveProps = { state: ArticleArchiveState; total: number; pageSize: number };
type ArticleBrowserProps = Parameters<typeof LegacyArticleBrowser>[0] & { archive?: ArchiveProps };

export function ArticleBrowser(props: ArticleBrowserProps) {
  return props.archive
    ? <ServerArticleArchive articles={props.articles} sidebar={props.sidebar} archive={props.archive} />
    : <LegacyArticleBrowser {...props} />;
}

/** The magazine renders only current server results. Native links preserve
 * topic/query context; JavaScript enhances the existing hero search by
 * debouncing typing into the same server-side search URL. */
function ServerArticleArchive({ articles, sidebar, archive }: {
  articles: ArticleListingCard[];
  sidebar?: ReactNode;
  archive: ArchiveProps;
}) {
  const { state, total, pageSize } = archive;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const router = useRouter();
  const initialized = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const sync = (value: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const query = value.trim().slice(0, 100);
        if (query !== state.query) router.replace(articleArchiveHref({ ...state, query, page: 1 }), { scroll: false });
      }, 500);
    };
    const input = document.getElementById("article-hero-search");
    // A user may type into the server-rendered input before hydration. Read
    // that value once; later navigations take the URL as the source of truth.
    if (!initialized.current && input instanceof HTMLInputElement) {
      initialized.current = true;
      if (input.value.trim() !== state.query) sync(input.value);
    }
    const onInput = (event: Event) => {
      if (event.target instanceof HTMLInputElement && event.target.id === "article-hero-search") sync(event.target.value);
    };
    const onSubmit = (event: Event) => {
      if (event.target instanceof HTMLFormElement && event.target.querySelector("#article-hero-search")) clearTimeout(timer);
    };
    document.addEventListener("input", onInput, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [router, state]);

  return (
    <div className="article-browser article-browser--listing">
      <div className="browser-toolbar">
        <nav className="filter-row article-archive-filters" aria-label="Filtrovať magazín podľa témy">
          {archiveCategories.map((category) => (
            <Link key={category.slug} href={articleArchiveHref({ ...state, category, page: 1 })}
              aria-current={category.slug === state.category.slug ? "page" : undefined}
              className={category.slug === state.category.slug ? "is-active" : undefined}>{category.label}</Link>
          ))}
        </nav>
      </div>
      <p className="result-count" aria-live="polite">
        {total === 1 ? "1 výsledok" : `${total} ${total >= 2 && total <= 4 ? "výsledky" : "výsledkov"}`}
        {state.query && <> pre „{state.query}“</>}
      </p>
      {articles.length > 0 ? (
        <>
          <div className={sidebar ? "article-listing-intro" : undefined}>
            <div className={sidebar ? "article-listing-lead-list" : "article-grid article-grid--listing article-grid--compact"}
              role="list" aria-label="Články" data-article-archive-results>
              {articles.map((article) => <ArchiveArticleRow article={article} key={article.slug} />)}
            </div>
            {sidebar}
          </div>
          <div className="article-listing-load-more">
            <PublicPagination currentPage={state.page} totalPages={totalPages} label="Stránky článkov"
              pageHref={(page) => articleArchiveHref(state, page)}
              previousHref={state.page > 1 ? articleArchiveHref(state, state.page - 1) : undefined}
              nextHref={state.page < totalPages ? articleArchiveHref(state, state.page + 1) : undefined}
              showDisabledControls={false} />
            <span>{(state.page - 1) * pageSize + 1}–{Math.min(state.page * pageSize, total)} z {total}</span>
          </div>
        </>
      ) : (
        <PublicEmptyState variant="listing" icon="🐾" title="Na túto stopu sme ešte nenarazili" description="Skús kratší výraz alebo inú tému.">
          <Link className="button button--dark" href="/clanky">Zobraziť celý magazín</Link>
        </PublicEmptyState>
      )}
    </div>
  );
}
