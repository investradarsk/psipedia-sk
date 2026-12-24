import Link from "next/link";
import { PublicShopIcon, type PublicShopIconName } from "@/components/public-shop-icons";
import { shopInfoFooterLinks } from "@/lib/shop-public-info";
import styles from "./public-shop-footer.module.css";

const LINK_ICONS: Record<string, PublicShopIconName> = {
  "/obchod/doprava-a-platba": "truck",
  "/obchod/vratenie-tovaru": "returns",
  "/obchod/caste-otazky": "question",
  "/obchod/sledovanie-zasielky": "package",
};

/** Footer for the gated public shop: links to the information pages. */
export function PublicShopFooter() {
  return (
    <footer className={styles.footer}>
      <nav aria-label="Informácie o obchode">
        <ul className={styles.links}>
          {shopInfoFooterLinks().map((link) => (
            <li key={link.href}>
              <Link href={link.href}>
                {LINK_ICONS[link.href] ? <PublicShopIcon name={LINK_ICONS[link.href]} /> : null}
                {link.label}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/obchod/konto">Moje konto</Link>
          </li>
          <li>
            <Link href="/obchod/sledovanie-zasielky">
              <PublicShopIcon name="package" />
              Sledovanie zásielky
            </Link>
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
