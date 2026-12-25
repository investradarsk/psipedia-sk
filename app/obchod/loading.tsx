import styles from "./loading.module.css";

/** Skeleton while a shop page loads, in the approved Psipedia design. */
export default function ObchodLoading() {
  return (
    <main className={styles.page} aria-busy="true">
      <p className={styles.status} role="status">
        Načítavam obchod…
      </p>
      <div className={styles.hero} aria-hidden="true" />
      <div className={styles.grid} aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={styles.card}>
            <div className={styles.photo} />
            <div className={styles.line} />
            <div className={styles.lineShort} />
          </div>
        ))}
      </div>
    </main>
  );
}
