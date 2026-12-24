import {
  SHOP_EMAIL_SAMPLE,
  SHOP_EMAIL_TEMPLATES,
  renderShopEmailPreview,
} from "@/lib/shop-email-templates";
import styles from "./admin-shop-email-templates.module.css";

// Náhľad textových šablón e-mailov obchodu s ukážkovými údajmi.
// Nič sa neodosiela; údaje predajcu sa doplnia až pred spustením predaja.
export function AdminShopEmailTemplates() {
  return (
    <section className={styles.panel}>
      <h2>Šablóny e-mailov (náhľad, nič sa neodosiela)</h2>
      <p>
        Potvrdenie objednávky, odoslanie zásielky a vrátenie tovaru s ukážkovými údajmi. Miesta
        označené [DOPLNIŤ: ...] čakajú na údaje predajcu, platbu a podmienky; ostré odosielanie až
        po živnosti a Stripe.
      </p>
      <div className={styles.grid}>
        {SHOP_EMAIL_TEMPLATES.map((template) => {
          const preview = renderShopEmailPreview(template, SHOP_EMAIL_SAMPLE);
          return (
            <article key={template.id} className={styles.card}>
              <h3>{template.title}</h3>
              <p className={styles.subject}>Predmet: {preview.subject}</p>
              <pre className={styles.body}>{preview.body}</pre>
            </article>
          );
        })}
      </div>
    </section>
  );
}
