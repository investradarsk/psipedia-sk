"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  filterPublicShopProducts,
  highlightShopSearchText,
  isPublicShopPriceRange,
  isPublicShopSort,
  PUBLIC_SHOP_SORTS,
  pagePublicShopProducts,
  PUBLIC_SHOP_PAGE_SIZE,
  publicShopCategories,
  publicShopPriceRanges,
  publicShopSizes,
  publicShopResultLabel,
  publicShopSearchSuggestions,
  type PublicShopPriceRange,
  type PublicShopSort,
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

/**
 * Browsable public catalogue: search, category filter and sorting run
 * entirely in the browser over the customer-safe product projection.
 */
export function PublicShopCatalog({ products }: { products: PublicShopProduct[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<PublicShopSort>("odporucane");
  const [priceRange, setPriceRange] = useState<PublicShopPriceRange | "">("");
  const [size, setSize] = useState("");
  const categories = useMemo(() => publicShopCategories(products), [products]);
  const priceRanges = useMemo(() => publicShopPriceRanges(products), [products]);
  const sizes = useMemo(() => publicShopSizes(products), [products]);
  const visible = useMemo(
    () => filterPublicShopProducts(products, { query, category, sort, priceRange, size }),
    [products, query, category, sort, priceRange, size],
  );
  // Paging resets whenever the filter changes: the stored count only
  // applies to the filter key it was accumulated under.
  const filterKey = `${query}|${category}|${sort}|${priceRange}|${size}`;
  const [paging, setPaging] = useState({ key: "", count: PUBLIC_SHOP_PAGE_SIZE });
  const shownCount = paging.key === filterKey ? paging.count : PUBLIC_SHOP_PAGE_SIZE;
  const page = useMemo(() => pagePublicShopProducts(visible, shownCount), [visible, shownCount]);
  const filtered =
    query.trim() !== "" ||
    category !== "" ||
    sort !== "odporucane" ||
    priceRange !== "" ||
    size !== "";
  const suggestions = useMemo(
    () =>
      visible.length === 0 && query.trim() !== ""
        ? publicShopSearchSuggestions(products, query)
        : [],
    [visible.length, products, query],
  );

  return (
    <div>
      <div className={styles.controls}>
        <label className={styles.field}>
          Hľadať produkt
          <span className={styles.searchWrap}>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Napríklad tričko, hrnček…"
              autoComplete="off"
              enterKeyHint="search"
            />
            {query !== "" ? (
              <button
                type="button"
                className={styles.searchClear}
                aria-label="Vymazať hľadaný výraz"
                onClick={() => setQuery("")}
              >
                ×
              </button>
            ) : null}
          </span>
        </label>
        <label className={styles.field}>
          Kategória
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Všetky kategórie</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        {priceRanges.length > 1 ? (
          <label className={styles.field}>
            Cena
            <select
              value={priceRange}
              onChange={(event) => {
                if (event.target.value === "" || isPublicShopPriceRange(event.target.value)) {
                  setPriceRange(event.target.value);
                }
              }}
            >
              <option value="">Všetky ceny</option>
              {priceRanges.map((range) => (
                <option key={range.value} value={range.value}>
                  {range.label} ({range.count})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {sizes.length > 1 ? (
          <label className={styles.field}>
            Veľkosť
            <select value={size} onChange={(event) => setSize(event.target.value)}>
              <option value="">Všetky veľkosti</option>
              {sizes.map((entry) => (
                <option key={entry.size} value={entry.size}>
                  {entry.size} ({entry.count})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={styles.field}>
          Zoradiť
          <select
            value={sort}
            onChange={(event) => {
              if (isPublicShopSort(event.target.value)) setSort(event.target.value);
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
      <p role="status" aria-live="polite" className={styles.resultRow}>
        <span>
          {page.hasMore
            ? `Zobrazených ${page.shown} z ${publicShopResultLabel(page.total)}`
            : publicShopResultLabel(visible.length)}
        </span>
        {filtered ? (
          <button
            type="button"
            className={styles.clear}
            onClick={() => {
              setQuery("");
              setCategory("");
              setSort("odporucane");
              setPriceRange("");
              setSize("");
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
              <button type="button" onClick={() => setQuery("")}>
                „{query.trim()}“ ×
              </button>
            </li>
          ) : null}
          {category !== "" ? (
            <li>
              <button type="button" onClick={() => setCategory("")}>
                {category} ×
              </button>
            </li>
          ) : null}
          {priceRange !== "" ? (
            <li>
              <button type="button" onClick={() => setPriceRange("")}>
                {priceRanges.find((range) => range.value === priceRange)?.label} ×
              </button>
            </li>
          ) : null}
          {size !== "" ? (
            <li>
              <button type="button" onClick={() => setSize("")}>
                Veľkosť {size} ×
              </button>
            </li>
          ) : null}
          {sort !== "odporucane" ? (
            <li>
              <button type="button" onClick={() => setSort("odporucane")}>
                {PUBLIC_SHOP_SORTS.find((item) => item.value === sort)?.label} ×
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {visible.length === 0 ? (
        <div role="status" className={styles.empty}>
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
                        onClick={() => {
                          setQuery("");
                          setCategory(suggestion.label);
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
        <ul className={styles.grid}>
          {page.items.map((product) => (
            <li key={product.slug} className={styles.card}>
              <Link href={`/obchod/${product.slug}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                <img
                  src={product.image}
                  alt={product.title}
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
                  <span className={styles.price}>{formatPreviewPrice(product.priceCents)}</span>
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
            onClick={() => setPaging({ key: filterKey, count: shownCount + PUBLIC_SHOP_PAGE_SIZE })}
          >
            Zobraziť ďalšie produkty (zostáva {page.remaining})
          </button>
        </p>
      ) : null}
    </div>
  );
}
