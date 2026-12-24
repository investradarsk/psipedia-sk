import Link from "next/link";
import { shopInfoFooterLinks } from "@/lib/shop-public-info";
import styles from "./public-shop-footer.module.css";

/** Footer for the gated public shop: links to the information pages. */
export function PublicShopFooter() {
  return (
    <footer className={styles.footer}>
      <nav aria-label="Informácie o obchode">
        <ul className={styles.links}>
          {shopInfoFooterLinks().map((link) => (
            <li key={link.href}>
              <Link href={link.href}>{link.label}</Link>
            </li>
          ))}
          <li>
            <Link href="/obchod/konto">Moje konto</Link>
          </li>
          <li>
            <Link href="/obchod/sledovanie-zasielky">Sledovanie zásielky</Link>
          </li>
          <li>
            <Link href="/obchod/oznamenie-o-spusteni">Oznámenie o spustení</Link>
          </li>
        </ul>
      </nav>
      <p className={styles.note}>
        Obchod Psipedia.sk pripravujeme, predaj zatiaľ nie je spustený. Produkty sa vyrábajú na
        objednávku cez Printify a Printful.
      </p>
    </footer>
  );
}
