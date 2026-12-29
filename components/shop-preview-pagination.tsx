"use client";

import { useState } from "react";
import styles from "./admin-shop-storefront-preview.module.css";
import real from "./admin-real-shop-preview.module.css";

const PAGE_SIZE = 48;

// Keep the expanded list for a return from product detail. A different filter
// starts with the first batch; filtering and ordering always run before slicing.
export function useShopPreviewPagination<T>(products: T[], filterKey: string) {
  const [expansion, setExpansion] = useState({ key: "", count: PAGE_SIZE });
  const count = expansion.key === filterKey ? expansion.count : PAGE_SIZE;
  const shown = Math.min(count, products.length);
  const remaining = products.length - shown;
  return {
    items: products.slice(0, shown),
    shown,
    remaining,
    more: () => setExpansion({ key: filterKey, count: shown + PAGE_SIZE }),
  };
}

export function ShopPreviewLoadMore({ remaining, onMore }: {
  remaining: number;
  onMore: () => void;
}) {
  if (!remaining) return null;
  return (
    <div className={real.loadMore}>
      <button type="button" className={styles.primary} onClick={onMore}>
        Zobraziť ďalšie produkty (zostáva {remaining})
      </button>
    </div>
  );
}
