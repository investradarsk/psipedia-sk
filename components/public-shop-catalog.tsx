"use client";

import { catalogBreeds } from "@/lib/shop-breeds";
import Link from "next/link";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  filterPublicShopProducts,
  highlightShopSearchText,
  isPublicShopPriceRange,
  isPublicShopSearchShortcut,
  isPublicShopSort,
  PUBLIC_SHOP_SORTS,
  pagePublicShopProducts,
  PUBLIC_SHOP_PAGE_SIZE,
  publicShopCategories,
  publicShopPriceRanges,
  publicShopProductPrice,
  publicShopSizeCounts,
  publicShopSizes,
  publicShopResultLabel,
  publicShopSearchSuggestions,
  readCatalogView,
  writeCatalogView,
  defaultCatalogView,
  type CatalogView,
} from "@/lib/shop-public-filter";
import { PublicFavoriteButton } from "@/components/public-shop-favorites";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PawMark } from "@/components/icons";
import styles from "./public-shop-catalog.module.css";
import pageStyles from "@/app/obchod/obchod.module.css";

/** Shared by the gated route and its isolated browser fixture. */
export function PublicShopHero({ featured }: { featured?: PublicShopProduct }) {
  return (
    <section className={pageStyles.hero} aria-labelledby="shop-intro">
      <div className={pageStyles.heroCopy}>
        <p className={pageStyles.heroEyebrow}>
          <PawMark size={16} /> Darčeky pre psíčkarov
        </p>
        <h1 id="shop-intro">
          Obchod <span>Psipedia.sk</span>
        </h1>
        <p className={pageStyles.heroText}>
          Oblečenie a doplnky pre všetkých, ktorí milujú psy. S vlastným menom a motívom.
        </p>
        <p className={pageStyles.heroNotice}>
          Predaj zatiaľ nie je spustený. Katalóg si môžete prezrieť, objednať ešte nie.
        </p>
        <ul className={pageStyles.heroBadges}>
          <li>Výroba na objednávku</li>
          <li>Printify a Printful</li>
        </ul>
        <div className={pageStyles.heroActions}>
          <PublicCartLink />
          <Link href="/obchod/konto">Moje konto</Link>
        </div>
      </div>
      <div className={pageStyles.editorialHeroPhoto} aria-hidden="true" />
      {featured && (
        <Link className={pageStyles.heroProduct} href={`/obchod/${featured.slug}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
          <img
            src={featured.image}
            alt=""
            width={480}
            height={480}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
          />
          <span>{featured.title}</span>
        </Link>
      )}
    </section>
  );
}

/** Product title/category with the searched words highlighted. */
function HighlightedText({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightShopSearchText(text, query).map((segment, index) =>
        segment.matched ? (
          <mark key={index} className={styles.match}>
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

/** Card price for the chosen size, not the cheapest variant overall. */
function CardPrice({ product, size }: { product: PublicShopProduct; size: string }) {
  const display = publicShopProductPrice(product, size);
  return <>{`${display.isFrom ? "od " : ""}${formatPreviewPrice(display.priceCents)}`}</>;
}

function subscribeCatalog(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener("pageshow", onChange);
  window.addEventListener("psipedia:catalog", onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("pageshow", onChange);
    window.removeEventListener("psipedia:catalog", onChange);
  };
}
const browserSearch = () => window.location.search;
const serverSearch = () => "";

/**
 * Browsable public catalogue: search, category filter and sorting run
 * entirely in the browser over the customer-safe product projection.
 */
export function PublicShopCatalog({ products }: { products: PublicShopProduct[] }) {
  const grid = useRef<HTMLUListElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultStatus = useRef<HTMLSpanElement>(null);
  // Odstránené tlačidlo (× pri hľadaní, chip filtra) by inak nechalo focus
  // spadnúť na začiatok stránky; presunieme ho na logický cieľ.
  // Len pri ovládaní klávesnicou/čítačkou (detail 0); myš a dotyk focus
  // presúvať nepotrebujú a stránka by im zbytočne poskočila.
  const focusSearch = (event: React.MouseEvent) => {
    if (event.detail === 0) requestAnimationFrame(() => searchInput.current?.focus());
  };
  const focusResults = (event: React.MouseEvent) => {
    if (event.detail === 0) requestAnimationFrame(() => resultStatus.current?.focus());
  };
  // Bare "/" jumps to search from anywhere on the catalogue page, unless
  // the visitor is already typing in a field (see isPublicShopSearchShortcut).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editable = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']"),
      );
      if (!isPublicShopSearchShortcut(event, editable)) return;
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const search = useSyncExternalStore(subscribeCatalog, browserSearch, serverSearch);
  const view = useMemo(() => readCatalogView(search, products), [search, products]);
  const { query, category, breed, size, priceRange, sort, shownCount } = view;
  function change(patch: Partial<CatalogView>) {
    const params = writeCatalogView(window.location.search, {
      ...view,
      shownCount: PUBLIC_SHOP_PAGE_SIZE,
      ...patch,
    });
    const url = new URL(window.location.href);
    url.search = params;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event("psipedia:catalog"));
  }
  const breeds = useMemo(() => catalogBreeds(products), [products]);
  const categories = useMemo(() => publicShopCategories(products), [products]);
  const priceRanges = useMemo(() => publicShopPriceRanges(products), [products]);
  const sizes = useMemo(() => publicShopSizes(products), [products]);
  // Each count reflects all other choices, so a shopper can compare alternatives.
  const priceCounts = useMemo(
    () =>
      new Map(
        publicShopPriceRanges(
          filterPublicShopProducts(products, { query, category, breed, size }),
          size,
        ).map((r) => [r.value, r.count]),
      ),
    [products, query, category, breed, size],
  );
  const sizeCounts = useMemo(
    () =>
      new Map(
        publicShopSizeCounts(products, { query, category, breed, priceRange }).map((r) => [
          r.size,
          r.count,
        ]),
      ),
    [products, query, category, breed, priceRange],
  );
  const visible = useMemo(
    () => filterPublicShopProducts(products, { query, category, sort, priceRange, size, breed }),
    [products, query, category, sort, priceRange, size, breed],
  );
  const page = useMemo(() => pagePublicShopProducts(visible, shownCount), [visible, shownCount]);
  const filtered =
    query.trim() !== "" ||
    category !== "" ||
    sort !== "odporucane" ||
    priceRange !== "" ||
    size !== "" ||
    breed !== "";
  const suggestions = useMemo(
    () =>
      visible.length === 0 && query.trim() !== ""
        ? publicShopSearchSuggestions(products, query)
        : [],
    [visible.length, products, query],
  );

  return (
    <div>
      <div className={styles.controls} role="search" aria-label="Filtrovanie produktov">
        <label className={styles.field}>
          Hľadať produkt
          <span className={styles.searchWrap}>
            <input
              ref={searchInput}
              type="search"
              aria-label="Hľadať produkt (klávesová skratka /, Escape vymaže hľadaný výraz)"
              aria-keyshortcuts="/ Escape"
              aria-controls="zoznam-produktov"
              aria-describedby="pocet-vysledkov"
              value={query}
              onChange={(event) => change({ query: event.target.value })}
              onKeyDown={(event) => {
                // Escape clears only the search term; other filters stay and
                // focus remains in the field so typing can continue at once.
                if (event.key !== "Escape" || query === "") return;
                event.preventDefault();
                change({ query: "" });
              }}
              maxLength={100}
              placeholder="Produkt alebo plemeno…"
              autoComplete="off"
              enterKeyHint="search"
            />
            {query !== "" ? (
              <button
                type="button"
                className={styles.searchClear}
                aria-label="Vymazať hľadaný výraz"
                onClick={(event) => {
                  change({ query: "" });
                  focusSearch(event);
                }}
              >
                ×
              </button>
            ) : null}
          </span>
        </label>
        <label className={styles.field}>
          Kategória
          <select
            aria-controls="zoznam-produktov"
            aria-describedby="pocet-vysledkov"
            value={category}
            onChange={(event) => change({ category: event.target.value })}
          >
            <option value="">Všetky kategórie</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        {breeds.length > 0 && (
          <label className={styles.field + " " + styles.breed}>
            Plemeno
            <select
              aria-controls="zoznam-produktov"
              aria-describedby="pocet-vysledkov"
              value={breed}
              onChange={(event) => change({ breed: event.target.value })}
            >
              <option value="">Všetky plemená</option>
              {breeds.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {priceRanges.length > 1 ? (
          <label className={styles.field}>
            Cena
            <select
              aria-controls="zoznam-produktov"
              aria-describedby="pocet-vysledkov"
              value={priceRange}
              onChange={(event) => {
                if (event.target.value === "" || isPublicShopPriceRange(event.target.value)) {
                  change({ priceRange: event.target.value });
                }
              }}
            >
              <option value="">Všetky ceny</option>
              {priceRanges.map((range) => (
                <option key={range.value} value={range.value}>
                  {range.label} ({priceCounts.get(range.value) ?? 0})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {sizes.length > 1 ? (
          <label className={styles.field}>
            Veľkosť
            <select
              aria-controls="zoznam-produktov"
              aria-describedby="pocet-vysledkov"
              value={size}
              onChange={(event) => change({ size: event.target.value })}
            >
              <option value="">Všetky veľkosti</option>
              {sizes.map((entry) => (
                <option key={entry.size} value={entry.size}>
                  {entry.size} ({sizeCounts.get(entry.size) ?? 0})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={styles.field}>
          Zoradiť
          <select
            aria-controls="zoznam-produktov"
            aria-describedby="pocet-vysledkov"
            value={sort}
            onChange={(event) => {
              if (isPublicShopSort(event.target.value)) change({ sort: event.target.value });
            }}
          >
            {PUBLIC_SHOP_SORTS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={styles.resultRow}>
        <span
          id="pocet-vysledkov"
          ref={resultStatus}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className={styles.resultStatus}
        >
          {page.hasMore
            ? `Zobrazených ${page.shown} z ${publicShopResultLabel(page.total)}`
            : publicShopResultLabel(visible.length)}
        </span>
        {filtered ? (
          <button
            type="button"
            className={styles.clear}
            onClick={(event) => {
              change(defaultCatalogView);
              focusResults(event);
            }}
          >
            Zrušiť filter
          </button>
        ) : null}
      </p>
      {filtered ? (
        <ul className={styles.activeFilters} aria-label="Aktívne filtre">
          {query.trim() !== "" ? (
            <li>
              <button
                type="button"
                aria-label={`Odstrániť filter hľadania ${query.trim()}`}
                onClick={(event) => {
                  change({ query: "" });
                  focusResults(event);
                }}
              >
                „{query.trim()}“ ×
              </button>
            </li>
          ) : null}
          {category !== "" ? (
            <li>
              <button
                type="button"
                aria-label={`Odstrániť filter kategórie ${category}`}
                onClick={(event) => {
                  change({ category: "" });
                  focusResults(event);
                }}
              >
                {category} ×
              </button>
            </li>
          ) : null}
          {breed && (
            <li>
              <button
                type="button"
                aria-label={"Odstrániť filter plemena " + breed}
                onClick={(event) => {
                  change({ breed: "" });
                  focusResults(event);
                }}
              >
                {breed} ×
              </button>
            </li>
          )}
          {priceRange !== "" ? (
            <li>
              <button
                type="button"
                aria-label={`Odstrániť filter ceny ${priceRanges.find((r) => r.value === priceRange)?.label}`}
                onClick={(event) => {
                  change({ priceRange: "" });
                  focusResults(event);
                }}
              >
                {priceRanges.find((range) => range.value === priceRange)?.label} ×
              </button>
            </li>
          ) : null}
          {size !== "" ? (
            <li>
              <button
                type="button"
                aria-label={`Odstrániť filter veľkosti ${size}`}
                onClick={(event) => {
                  change({ size: "" });
                  focusResults(event);
                }}
              >
                Veľkosť {size} ×
              </button>
            </li>
          ) : null}
          {sort !== "odporucane" ? (
            <li>
              <button
                type="button"
                aria-label={`Zrušiť zvolené zoradenie`}
                onClick={(event) => {
                  change({ sort: "odporucane" });
                  focusResults(event);
                }}
              >
                {PUBLIC_SHOP_SORTS.find((item) => item.value === sort)?.label} ×
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {visible.length === 0 ? (
        <div id="zoznam-produktov" role="status" className={styles.empty}>
          <p>Pre zadané kritériá sme nič nenašli. Skúste iný výraz alebo zrušte filter.</p>
          {suggestions.length > 0 ? (
            <>
              <p>Možno hľadáte:</p>
              <ul className={styles.suggestions}>
                {suggestions.map((suggestion) => (
                  <li key={`${suggestion.kind}-${suggestion.label}`}>
                    {suggestion.kind === "produkt" && suggestion.slug ? (
                      <Link href={`/obchod/${suggestion.slug}`}>{suggestion.label}</Link>
                    ) : (
                      <button
                        type="button"
                        className={styles.clear}
                        onClick={(event) => {
                          change({ ...defaultCatalogView, category: suggestion.label });
                          focusResults(event);
                        }}
                      >
                        Kategória {suggestion.label}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p>
            Medzitým si môžete prečítať <Link href="/clanky">články o psoch na Psipedii</Link>.
          </p>
        </div>
      ) : (
        <ul id="zoznam-produktov" ref={grid} className={styles.grid} aria-label="Zoznam produktov">
          {page.items.map((product) => (
            <li key={product.slug} className={styles.card}>
              <Link href={`/obchod/${product.slug}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                <img
                  src={product.image}
                  alt=""
                  width={480}
                  height={480}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
                <span className={styles.cardBody}>
                  <span className={styles.categoryBadge}>
                    <HighlightedText text={product.category} query={query} />
                  </span>
                  <strong className={styles.cardTitle}>
                    <HighlightedText text={product.title} query={query} />
                  </strong>
                  <span className={styles.price}>
                    <CardPrice product={product} size={size} />
                  </span>
                </span>
              </Link>
              <span className={styles.cardActions}>
                <PublicFavoriteButton slug={product.slug} title={product.title} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {page.hasMore ? (
        <p className={styles.loadMoreRow}>
          <button
            type="button"
            className={styles.loadMore}
            aria-controls="zoznam-produktov"
            onClick={(event) => {
              const keyboard = event.detail === 0;
              change({ shownCount: shownCount + PUBLIC_SHOP_PAGE_SIZE });
              if (keyboard)
                requestAnimationFrame(() =>
                  grid.current?.children.item(page.shown)?.querySelector("a")?.focus(),
                );
            }}
          >
            Zobraziť ďalšie produkty (zostáva {page.remaining})
          </button>
        </p>
      ) : null}
    </div>
  );
}
