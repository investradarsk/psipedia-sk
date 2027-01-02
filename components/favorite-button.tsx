"use client";

import { useState, useSyncExternalStore } from "react";
import { BookmarkIcon } from "./icons";
import { readFavorites, subscribeFavorites, writeFavorites } from "@/lib/public-favorites";
import utilityStyles from "./public-utility-action.module.css";

export function FavoriteButton({ slug, compact = false, label, onRemoved }: {
  slug: string;
  compact?: boolean;
  label?: string;
  onRemoved?: () => void;
}) {
  const [writeFailed, setWriteFailed] = useState(false);
  const saved = useSyncExternalStore(
    subscribeFavorites,
    () => readFavorites().includes(slug),
    () => false,
  );

  function toggle() {
    const current = readFavorites();
    const next = current.includes(slug)
      ? current.filter((item) => item !== slug)
      : [...current, slug];
    const written = writeFavorites(next);
    setWriteFailed(!written);
    if (written && current.includes(slug)) onRemoved?.();
  }

  const error = writeFailed ? "Zmenu obľúbených sa nepodarilo uložiť" : null;

  return (
    <>
      <button
        type="button"
        className={`${utilityStyles.utility} public-utility-action favorite-button ${compact ? "favorite-button--compact" : ""} ${saved ? "is-saved" : ""}`}
        onClick={toggle}
        aria-pressed={saved}
        aria-label={`${saved ? "Odstrániť z obľúbených" : "Uložiť medzi obľúbené"}${label ? `: ${label}` : ""}`}
        title={error ?? (saved ? (label ? "Odstrániť z obľúbených" : "Uložené") : "Uložiť článok")}
      >
        <BookmarkIcon filled={saved} />
        {!compact && <span>{error ?? (saved ? (label ? "Odstrániť" : "Uložené") : "Uložiť")}</span>}
      </button>
      <span role="status" className="sr-only">
        {error}
      </span>
    </>
  );
}
