import type { ReactNode } from "react";
import styles from "./admin-shop-storefront-preview.module.css";
import real from "./admin-real-shop-preview.module.css";

export function ShopGiftHero({ children }: { children: ReactNode }) {
  return (
    <section className={styles.hero} aria-label="Vybrané darčeky">
      <div className={styles.heroCopy}>
        <h1>
          Darček <br />
          <span>s menom psa</span>
        </h1>
        <p>Vyberte si tričko, hrnček či tašku a pridajte meno.</p>
        {children}
      </div>
      <div className={real.editorialHeroPhoto} aria-hidden="true" />
    </section>
  );
}
