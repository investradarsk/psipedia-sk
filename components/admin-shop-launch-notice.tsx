import {
  SHOP_LAUNCH_NOTICE_NOTE,
  SHOP_LAUNCH_NOTICE_RULES,
  SHOP_LAUNCH_SOCIAL_DRAFTS,
} from "@/lib/shop-launch-notice";
import styles from "./admin-shop-launch-notice.module.css";

// Návrh oznámenia o spustení: formulár nič nezbiera, sociálne texty sú
// pripravené na skopírovanie pri spustení, nič sa nezverejňuje.
export function AdminShopLaunchNotice() {
  return (
    <section className={styles.panel}>
      <h2>Oznámenie o spustení (návrh, nič sa nezbiera ani nezverejňuje)</h2>
      <p>{SHOP_LAUNCH_NOTICE_NOTE}</p>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Pravidlá zoznamu záujemcov</h3>
          <ul>
            {SHOP_LAUNCH_NOTICE_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
        {SHOP_LAUNCH_SOCIAL_DRAFTS.map((draft) => (
          <article key={`${draft.channel}-${draft.title}`} className={styles.card}>
            <h3>
              {draft.channel}: {draft.title}
            </h3>
            <textarea readOnly rows={7} value={draft.text} aria-label={draft.title} />
          </article>
        ))}
      </div>
    </section>
  );
}
