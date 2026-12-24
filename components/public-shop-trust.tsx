import Link from "next/link";
import { PublicShopIcon, type PublicShopIconName } from "@/components/public-shop-icons";
import {
  SHOP_TRUST_HEADING,
  SHOP_TRUST_PARAGRAPHS,
  SHOP_TRUST_PRELAUNCH_NOTE,
  shopTrustLinks,
} from "@/lib/shop-public-trust";
import styles from "./public-shop-trust.module.css";

const LINK_ICONS: Record<string, PublicShopIconName> = {
  "/obchod/doprava-a-platba": "truck",
  "/obchod/vratenie-tovaru": "returns",
  "/obchod/caste-otazky": "question",
};

/**
 * Made-to-order explanation with links to shipping, returns and FAQ.
 * Shown on the product detail and in checkout; no delivery promises.
 */
export function PublicShopTrust() {
  return (
    <section className={styles.trust} aria-labelledby="vyroba-na-objednavku">
      <h2 id="vyroba-na-objednavku">{SHOP_TRUST_HEADING}</h2>
      {SHOP_TRUST_PARAGRAPHS.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <p className={styles.note}>{SHOP_TRUST_PRELAUNCH_NOTE}</p>
      <nav aria-label="Informácie o doprave, vrátení a častých otázkach">
        <ul className={styles.links}>
          {shopTrustLinks().map((link) => (
            <li key={link.href}>
              <Link href={link.href}>
                {LINK_ICONS[link.href] ? <PublicShopIcon name={LINK_ICONS[link.href]} /> : null}
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}
