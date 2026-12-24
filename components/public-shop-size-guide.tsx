import { SIZE_SUPPLIER_NOTE, sizeGuideForProduct } from "@/lib/shop-size-guide";
import styles from "./public-shop-size-guide.module.css";

/**
 * Size guide on the product detail (public shop, behind the gate).
 * Shows only real sizes from variants; exact measurements come from the
 * supplier and are never estimated here.
 */
export function PublicShopSizeGuide({
  title,
  category,
  variants,
  sizeGuide,
}: {
  title: string;
  category: string;
  variants: readonly string[];
  sizeGuide?: string;
}) {
  const guide = sizeGuideForProduct({ title, category, variants, sizeGuide });
  if (!guide) return null;
  return (
    <section aria-labelledby="velkostny-sprievodca" className={styles.section}>
      <h2 id="velkostny-sprievodca">Sprievodca výberom veľkosti</h2>
      {guide.sizes.length > 0 && (
        <table className={styles.table}>
          <caption>Dostupné veľkosti tohto produktu</caption>
          <thead>
            <tr>
              <th scope="col">Veľkosť</th>
              <th scope="col">Rozmery</th>
            </tr>
          </thead>
          <tbody>
            {guide.sizes.map((size) => (
              <tr key={size}>
                <th scope="row">{size}</th>
                <td>
                  {guide.measurementsPending
                    ? "Doplní sa od dodávateľa"
                    : "Podľa tabuľky dodávateľa nižšie"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {guide.supplierTable && (
        <>
          <h3>Veľkostná tabuľka dodávateľa</h3>
          <p className={styles.supplierTable}>{guide.supplierTable}</p>
        </>
      )}
      <h3>Ako si vybrať</h3>
      <ul>
        {guide.tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <p className={styles.note}>{SIZE_SUPPLIER_NOTE}</p>
    </section>
  );
}
