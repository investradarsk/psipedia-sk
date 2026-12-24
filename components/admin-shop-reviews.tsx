import {
  SHOP_PRODUCT_REVIEWS,
  SHOP_REVIEW_RULES,
  moderationQueue,
} from "@/lib/shop-product-reviews";
import styles from "./admin-shop-reviews.module.css";

// Moderovanie recenzií produktov — návrh postupu. Fronta je prázdna, kým
// predaj nebeží a zákazníci s overeným nákupom nepošlú prvé hodnotenia.
// Nič sa tu neschvaľuje ani nezverejňuje.
export function AdminShopReviews() {
  const queue = moderationQueue(SHOP_PRODUCT_REVIEWS);
  return (
    <section className={styles.panel}>
      <h2>Recenzie produktov (moderovanie — návrh)</h2>
      <p>
        Hodnotenia sa vo verejnom obchode ukážu len skutočné, od zákazníkov s overeným nákupom a po
        schválení tu v admine. Kým predaj nie je spustený, fronta je prázdna a žiadne recenzie sa
        nevymýšľajú.
      </p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Fronta moderovania</h3>
          <ul className={styles.queue}>
            <li>Čaká na schválenie: {queue["čaká na schválenie"]}</li>
            <li>Schválené: {queue.schválená}</li>
            <li>Zamietnuté: {queue.zamietnutá}</li>
          </ul>
          <p className={styles.note}>
            Po spustení predaja tu pribudne schválenie/zamietnutie každej recenzie pred jej
            zverejnením; schváliť sa bude dať len recenzia z overeného nákupu.
          </p>
        </article>
        <article className={styles.card}>
          <h3>Pravidlá recenzií</h3>
          <ul className={styles.rules}>
            {SHOP_REVIEW_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
}
