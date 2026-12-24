"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  filterPublicShopProducts,
  isPublicShopSort,
  PUBLIC_SHOP_SORTS,
  publicShopCategories,
  publicShopResultLabel,
  type PublicShopSort,
} from "@/lib/shop-public-filter";
import { PublicFavoriteButton } from "@/components/public-shop-favorites";
import styles from "./public-shop-catalog.module.css";

/**
 * Browsable public catalogue: search, category filter and sorting run
 * entirely in the browser over the customer-safe product projection.
 */
export function PublicShopCatalog({ products }: { products: PublicShopProduct[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<PublicShopSort>("odporucane");
  const categories = useMemo(() => publicShopCategories(products), [products]);
  const visible = useMemo(
    () => filterPublicShopProducts(products, { query, category, sort }),
    [products, query, category, sort],
  );
  const filtered = query.trim() !== "" || category !== "" || sort !== "odporucane";

  return (
    <div>
      <div className={styles.controls}>
        <label className={styles.field}>
          Hľadať produkt
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Napríklad tričko, hrnček…"
            autoComplete="off"
          />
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
      <p role="status" aria-live="polite">
        {publicShopResultLabel(visible.length)}
        {filtered ? (
          <>
            {" "}
            <button
              type="button"
              className={styles.clear}
              onClick={() => {
                setQuery("");
                setCategory("");
                setSort("odporucane");
              }}
            >
              Zrušiť filter
            </button>
          </>
        ) : null}
      </p>
      {visible.length === 0 ? (
        <p role="status">
          Pre zadané kritériá sme nič nenašli. Skúste iný výraz alebo zrušte filter.
        </p>
      ) : (
        <ul className={styles.grid}>
          {visible.map((product) => (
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
                <strong>{product.title}</strong>
                <span className={styles.category}>{product.category}</span>
                <span>{formatPreviewPrice(product.priceCents)}</span>
              </Link>
              <PublicFavoriteButton slug={product.slug} title={product.title} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
