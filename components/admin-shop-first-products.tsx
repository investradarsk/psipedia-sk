import { SHOP_FIRST_PRODUCTS, formatEur, maxCostForTargetMargin } from "@/lib/shop-first-products";
import styles from "./admin-shop-first-products.module.css";

// Návrh prvých produktov pripravený na vytvorenie u Printify/Printful
// po uložení tokenov s write scope. Panel nič nevytvára ani nezverejňuje.
export function AdminShopFirstProducts() {
  return (
    <section className={styles.panel}>
      <h2>Návrh prvých produktov</h2>
      <p>
        Pripravené na vytvorenie ako nepublikované návrhy po uložení tokenov. Najprv vždy jeden
        testovací produkt u dodávateľa, skontrolovať mockupy, varianty a výrobné ceny v paneli
        marží, až potom ďalšie. Ceny sú návrhy; cieľová marža aspoň 30 % po výrobe a doprave SK.
      </p>
      <div className={styles.grid}>
        {SHOP_FIRST_PRODUCTS.map((product) => (
          <article key={product.id} className={styles.card}>
            <h3>{product.name}</h3>
            <p className={styles.meta}>
              {product.supplier} · {product.category}
            </p>
            <p>{product.description}</p>
            <ul>
              <li>Motív: {product.motif}</li>
              <li>Varianty: {product.variants}</li>
              <li>Personalizácia: {product.personalization}</li>
              <li>Navrhovaná cena: {formatEur(product.suggestedPriceCents)}</li>
              <li>
                Cieľová marža {product.targetMarginPercent} % — výroba + doprava najviac{" "}
                {formatEur(maxCostForTargetMargin(product))}
              </li>
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
