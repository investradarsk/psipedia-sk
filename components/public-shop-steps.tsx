import styles from "./public-shop-steps.module.css";

const STEPS = ["Košík", "Doprava", "Kontrola"] as const;

/**
 * Purchase progress for the public shop: Košík → Doprava → Kontrola.
 * Purely presentational; the sale is not launched yet and nothing is sent.
 */
export function PublicShopSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <nav aria-label="Kroky nákupu" className={styles.steps}>
      <ol>
        {STEPS.map((label, index) => {
          const step = index + 1;
          const state = step < current ? "done" : step === current ? "current" : "upcoming";
          return (
            <li
              key={label}
              className={styles[state]}
              aria-current={state === "current" ? "step" : undefined}
            >
              <span className={styles.marker} aria-hidden="true">
                {state === "done" ? "✓" : step}
              </span>
              <span className={styles.label}>{label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
