"use client";

import { useCallback, useSyncExternalStore } from "react";
import { PublicShopIcon } from "@/components/public-shop-icons";
import { parseStoredPublicFavorites, togglePublicFavorite } from "@/lib/shop-public-account";
import styles from "./public-shop-favorites.module.css";

/**
 * Browser-only favorites for the gated public shop. Slugs persist in
 * localStorage on this device; nothing is sent to a server. The account
 * page renders them from the current catalogue.
 */
const STORAGE_KEY = "psipedia-public-favorites-v1";
const FAVORITES_EVENT = "psipedia-public-favorites-changed";
const EMPTY: string[] = [];

let cachedRaw: string | null | undefined;
let cachedFavorites: string[] = EMPTY;

function readFavorites(): string[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedFavorites = parseStoredPublicFavorites(raw);
  }
  return cachedFavorites;
}

function writeFavorites(favorites: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
  } catch {
    // Storage may be unavailable; favorites then live only in this tab.
  }
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(FAVORITES_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FAVORITES_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function usePublicFavorites() {
  const favorites = useSyncExternalStore(subscribe, readFavorites, () => EMPTY);
  const toggle = useCallback((slug: string) => {
    writeFavorites(togglePublicFavorite(readFavorites(), slug));
  }, []);
  return { favorites, ready: true, toggle };
}

export function PublicFavoriteButton({ slug, title }: { slug: string; title: string }) {
  const { favorites, toggle } = usePublicFavorites();
  const active = favorites.includes(slug);
  return (
    <button
      type="button"
      className={styles.heart}
      aria-pressed={active}
      aria-label={active ? `Odstrániť ${title} z obľúbených` : `Uložiť ${title} do obľúbených`}
      onClick={() => toggle(slug)}
    >
      <span key={active ? "on" : "off"} className={styles.heartIcon} aria-hidden="true">
        <PublicShopIcon name="heart" filled={active} />
      </span>{" "}
      {active ? "V obľúbených" : "Uložiť do obľúbených"}
    </button>
  );
}
