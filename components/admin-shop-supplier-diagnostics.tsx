import type { PrintifyCatalogue } from "@/lib/printify-catalog";
import type { PrintfulCatalogue } from "@/lib/printful-catalog";
import { buildSupplierDiagnostics } from "@/lib/shop-supplier-diagnostics";
import styles from "./admin-shop-supplier-diagnostics.module.css";

const STATE_ICON = { ok: "✓", attention: "!", blocked: "✕" } as const;

/**
 * Server-rendered, read-only diagnostics for both suppliers. It only
 * interprets catalogue results the admin page already fetched; it makes
 * no supplier requests and never receives a token.
 */
export function AdminShopSupplierDiagnostics({
  catalogue,
  printful,
  checkedAt,
}: {
  catalogue: PrintifyCatalogue;
  printful: PrintfulCatalogue;
  checkedAt: Date;
}) {
  const diagnostics = buildSupplierDiagnostics(catalogue, printful, checkedAt);
  return (
    <div className={styles.panel}>
      <strong>Dodávatelia Printify a Printful – iba na čítanie</strong>
      <p className={styles.summary} role="status">
        {diagnostics.summary} Kontrola pri načítaní stránky: {diagnostics.checkedAtLabel}.
      </p>
      <ul className={styles.feeds}>
        {diagnostics.feeds.map((feed) => (
          <li key={feed.id} className={styles.feed} data-state={feed.state}>
            <span className={styles.icon} aria-hidden="true">
              {STATE_ICON[feed.state]}
            </span>
            <div>
              <p className={styles.feedTitle}>
                {feed.label}: {feed.statusLabel}
                {feed.httpStatus ? " (HTTP " + feed.httpStatus + ")" : ""}
              </p>
              <p>{feed.detail}</p>
              {feed.nextStep && (
                <p>
                  <strong>Ďalší krok:</strong> {feed.nextStep}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
