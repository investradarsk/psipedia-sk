import styles from "./zverolinka-banner.module.css";

type ZverolinkaPlacement = "rail" | "home" | "article";

/** A Psipedia editorial recommendation; intentionally no third-party assets or tracking. */
export function ZverolinkaBanner({ placement }: { placement: ZverolinkaPlacement }) {
  return (
    <aside className={styles.banner} aria-label="Pomoc zvieratám" data-zverolinka-placement={placement}>
      <a className={styles.link} href="https://zverolinka.sk/">
        <svg className={styles.icon} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
          <path d="M24 42s15-9.2 15-22a15 15 0 1 0-30 0c0 12.8 15 22 15 22Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M16.5 24c0-2.8 3.4-3 5.2-5.3a3 3 0 0 1 4.6 0c1.8 2.3 5.2 2.5 5.2 5.3 0 2-1.6 3.4-3.5 3.4-1.5 0-2.6-.9-4-.9s-2.5.9-4 .9c-1.9 0-3.5-1.4-3.5-3.4Z" fill="currentColor" />
          <ellipse cx="17.5" cy="17.8" rx="1.7" ry="2.3" transform="rotate(-25 17.5 17.8)" fill="currentColor" />
          <ellipse cx="21.7" cy="14.6" rx="1.6" ry="2.2" fill="currentColor" />
          <ellipse cx="26.3" cy="14.6" rx="1.6" ry="2.2" fill="currentColor" />
          <ellipse cx="30.5" cy="17.8" rx="1.7" ry="2.3" transform="rotate(25 30.5 17.8)" fill="currentColor" />
        </svg>
        <span className={styles.copy}>
          <span className={styles.kicker}>Rýchla pomoc</span>
          <strong>Našli ste zviera v núdzi?</strong>
          <span>Zverolinka poradí, ako pomôcť.</span>
        </span>
        <span className={styles.action}>Získať pomoc <span aria-hidden="true">↗</span></span>
      </a>
    </aside>
  );
}
