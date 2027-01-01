import Link from "next/link";
import styles from "./public-search-quick-links.module.css";

/** Static navigation is intentionally available without loading live autocomplete. */
export function PublicSearchQuickLinks({ onNavigate }: { onNavigate?: () => void }) {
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
