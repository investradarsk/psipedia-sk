"use client";

import { lazy, Suspense, type ComponentProps } from "react";
import Link from "next/link";
import styles from "./public-search-quick-links.module.css";
import type { PublicSearchSuggestions } from "./public-search-suggestions";

/** Static navigation is intentionally available without loading live autocomplete. */
function PublicSearchQuickLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className={styles.quickLinks} aria-label="Rýchle odkazy">
      <p>Začni písať alebo otvor niektorú sekciu</p>
      <div>
        {[
          { href: "/plemena", label: "Plemená" },
          { href: "/adresar/veterinari", label: "Veterinári" },
          { href: "/podujatia", label: "Podujatia" },
          { href: "/pomoc-psom", label: "Pomoc psom" },
        ].map((item) => (
          <Link key={item.href} href={item.href} prefetch={false} onClick={onNavigate}>{item.label}</Link>
        ))}
      </div>
    </nav>
  );
}

type SuggestionProps = ComponentProps<typeof PublicSearchSuggestions>;

// This module is excluded from the first-load header/homepage bundle.
// It is fetched when an active search first reaches two characters.
const DeferredSuggestions = lazy(async () => {
  const suggestionsModule = await import("./public-search-suggestions");
  return { default: suggestionsModule.PublicSearchSuggestions };
});

export function LazyPublicSearchSuggestions(props: SuggestionProps) {
  // No effect-driven state update: React mounts the autocomplete only while
  // it is relevant. The child's unmount cleanup removes ARIA references.
  if (props.enabled === false) return null;
  if (props.query.trim().length < 2) {
    return (props.mode ?? "modal") === "modal" ? <PublicSearchQuickLinks onNavigate={props.onNavigate} /> : null;
  }
  return (
    <Suspense fallback={null}>
      <DeferredSuggestions {...props} />
    </Suspense>
  );
}
