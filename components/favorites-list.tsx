"use client";
import { PublicEmptyState } from "@/components/public-visual-system/public-result-states";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Article } from "@/lib/content";
import { ArticleCard } from "./article-card";
import { FAVORITES_BATCH_SIZE, readFavorites, subscribeFavorites, writeFavorites } from "@/lib/public-favorites";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; articles: Article[]; unavailable: string[] };

export function FavoritesList() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [retry, setRetry] = useState(0);
  const [removeNotice, setRemoveNotice] = useState("");
  const listHeading = useRef<HTMLHeadingElement>(null);

  function remove(slug: string) {
    if (!writeFavorites(readFavorites().filter((item) => item !== slug))) {
      setRemoveNotice("Záložku sa nepodarilo odstrániť.");
      return;
    }
    setRemoveNotice("Záložka odstránená.");
    listHeading.current?.focus();
  }

  useEffect(() => {
    let request: AbortController | undefined;

    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const slugs = readFavorites();
      const articles: Article[] = [];
      if (slugs.length) setState({ status: "loading" });
      try {
        for (let start = 0; start < slugs.length; start += FAVORITES_BATCH_SIZE) {
          const params = new URLSearchParams();
          for (const slug of slugs.slice(start, start + FAVORITES_BATCH_SIZE)) {
            params.append("slug", slug);
          }
          const response = await fetch(`/api/public/articles/favorites?${params}`, {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Favorite articles request failed");
          const batch = (await response.json()) as { articles: Article[] };
          articles.push(...batch.articles);
          if (controller.signal.aborted) return;
        }
        articles.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
        const returned = new Set(articles.map((article) => article.slug));
        const unavailable = slugs.filter((slug) => !returned.has(slug));
        if (!controller.signal.aborted) setState({ status: "ready", articles, unavailable });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }

    void load();
    const unsubscribe = subscribeFavorites(load);
    return () => {
      unsubscribe();
      request?.abort();
    };
  }, [retry]);

  return (
    <section aria-labelledby="favorites-list-heading">
      <h2 id="favorites-list-heading" tabIndex={-1} ref={listHeading}>Tvoje záložky</h2>
      <p role="status" className={removeNotice === "Záložku sa nepodarilo odstrániť." ? undefined : "sr-only"}>{removeNotice}</p>
      {state.status === "loading" ? (
        <div className="favorites-loading" role="status">
          Načítavam uložené články…
        </div>
      ) : state.status === "error" ? (
        <PublicEmptyState variant="context" className="empty-state favorites-empty" role="status">
          <h3>Obľúbené články sa nepodarilo načítať</h3>
          <p>Uložené záložky sa nezmenili.</p>
          <button type="button" className="button button--dark" onClick={() => setRetry(retry + 1)}>
            Skúsiť znova
          </button>
        </PublicEmptyState>
      ) : !state.articles.length && !state.unavailable.length ? (
        <PublicEmptyState variant="context" className="empty-state favorites-empty">
          <span aria-hidden="true">♡</span>
          <h3>Zatiaľ tu nič nie je</h3>
          <p>Pri článku ťukni na záložku a bezpečne si ho odlož na neskôr v tomto zariadení.</p>
          <Link href="/clanky" className="button button--dark">
            Objaviť články
          </Link>
        </PublicEmptyState>
      ) : (
        <>
          {state.articles.length > 0 && (
            <div className="article-grid">
              {state.articles.map((article) => (
                <ArticleCard
                  key={article.slug}
                  article={article}
                  showFavorite
                  favoriteLabel={article.title}
                  onFavoriteRemoved={() => {
                    setRemoveNotice("Záložka odstránená.");
                    listHeading.current?.focus();
                  }}
                />
              ))}
            </div>
          )}
          {state.unavailable.length > 0 && (
            <section aria-labelledby="unavailable-favorites-heading" className="favorites-empty">
              <h3 id="unavailable-favorites-heading">Momentálne nedostupné záložky</h3>
              <p>Tieto články sa teraz nepodarilo zobraziť. Záložky zostali uložené a môžeš ich skúsiť načítať znova alebo odstrániť.</p>
              <ul>
                {state.unavailable.map((slug) => (
                  <li key={slug}>
                    <p style={{ overflowWrap: "anywhere" }}>{slug.replace(/-/g, " ")}</p>
                    <button
                      type="button"
                      className="button button--dark"
                      aria-label={`Odstrániť záložku: ${slug}`}
                      onClick={() => remove(slug)}
                    >
                      Odstrániť záložku
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="button button--dark" onClick={() => setRetry(retry + 1)}>
                Skúsiť znova
              </button>
            </section>
          )}
        </>
      )}
    </section>
  );
}
