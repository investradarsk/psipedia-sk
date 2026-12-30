"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import type { PublicShopProduct } from "@/lib/shop-public-catalog";
import {
  parseStoredPublicRecentlyViewed,
  recentlyViewedPublicProducts,
  recordPublicRecentlyViewed,
  restoreClearedPublicRecentlyViewed,
} from "@/lib/shop-public-recently-viewed";
import styles from "./public-shop-recently-viewed.module.css";

/**
 * Browser-only recently viewed products for the gated public shop. Slugs
 * persist in localStorage on this device; nothing is sent to a server.
 */
const STORAGE_KEY = "psipedia-public-recently-viewed-v1";
const VIEWED_EVENT = "psipedia-public-recently-viewed-changed";
const EMPTY: string[] = [];

let cachedRaw: string | null | undefined;
let cachedViewed: string[] = EMPTY;

function readViewed(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedViewed = parseStoredPublicRecentlyViewed(raw);
  }
  return cachedViewed;
}

function writeViewed(viewed: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(viewed));
  } catch {
    // Storage may be unavailable; the strip then stays empty.
  }
  window.dispatchEvent(new Event(VIEWED_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(VIEWED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(VIEWED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function usePublicRecentlyViewed() {
  return useSyncExternalStore(subscribe, readViewed, () => EMPTY);
}

/** Records a product detail visit on this device only. Renders nothing. */
export function PublicShopViewTracker({ slug }: { slug: string }) {
  useEffect(() => {
    const next = recordPublicRecentlyViewed(readViewed(), slug);
    if (next.join("\n") !== readViewed().join("\n")) writeViewed(next);
  }, [slug]);
  return null;
}

/** "Nedávno ste si pozreli" strip over the current catalogue. */
export function PublicShopRecentlyViewed({
  products,
  excludeSlug,
}: {
  products: PublicShopProduct[];
  excludeSlug?: string;
}) {
  const viewed = usePublicRecentlyViewed();
  const items = recentlyViewedPublicProducts(viewed, products, excludeSlug);
  const [cleared, setCleared] = useState<string[] | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const clear = useCallback((event: React.MouseEvent) => {
    setCleared(readViewed());
    writeViewed([]);
    // Sekcia by inak zmizla aj s focusovaným tlačidlom; pri klávesnici
    // focus patrí na nadpis s potvrdením vymazania.
    if (event.detail === 0) requestAnimationFrame(() => heading.current?.focus());
  }, []);
  const undoClear = useCallback(
    (event: React.MouseEvent) => {
      if (!cleared) return;
      writeViewed(restoreClearedPublicRecentlyViewed(readViewed(), cleared));
      setCleared(null);
      if (event.detail === 0) requestAnimationFrame(() => heading.current?.focus());
    },
    [cleared],
  );
  if (items.length === 0) {
    if (!cleared) return null;
    return (
      <section className={styles.section} aria-labelledby="nedavno-pozrete-nadpis">
        <h2 id="nedavno-pozrete-nadpis" ref={heading} tabIndex={-1}>
          Nedávno ste si pozreli
        </h2>
        <p role="status" className={styles.note}>
          História nedávno pozretých produktov je vymazaná z tohto prehliadača.
        </p>
        <button type="button" className={`${styles.clear} ${styles.undo}`} onClick={undoClear}>
          Vrátiť históriu späť
        </button>
      </section>
    );
  }
  return (
    <section className={styles.section} aria-labelledby="nedavno-pozrete-nadpis">
      <div className={styles.header}>
        <h2 id="nedavno-pozrete-nadpis" ref={heading} tabIndex={-1}>
          Nedávno ste si pozreli
        </h2>
        <button type="button" className={styles.clear} onClick={clear}>
          Vymazať históriu
        </button>
      </div>
      <ul className={styles.list}>
        {items.map((product) => (
          <li key={product.slug}>
            <Link href={`/obchod/${product.slug}`} className={styles.card}>
              {product.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.image}
                  alt=""
                  width={160}
                  height={160}
                  loading="lazy"
                  decoding="async"
                  className={styles.image}
                />
              ) : null}
              <span className={styles.category}>{product.category}</span>
              <span className={styles.title}>{product.title}</span>
              <span className={styles.price}>{formatPreviewPrice(product.priceCents)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={styles.note}>
        História zostáva len vo vašom prehliadači a nikam sa neodosiela.
      </p>
    </section>
  );
}
