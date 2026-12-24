import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PublicShopCatalog } from "@/components/public-shop-catalog";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { readPublicShopCatalog } from "@/lib/shop-public-server";
import styles from "./obchod.module.css";

export const dynamic = "force-dynamic";
// Sale is not launched yet; keep the catalogue out of search indexes.
export const metadata: Metadata = {
  title: "Obchod Psipedia.sk",
  description:
    "Obchod Psipedia.sk: produkty pre psíčkarov vyrábané na objednávku cez Printify a Printful. Predaj zatiaľ nie je spustený.",
  robots: { index: false, follow: false },
};

export default async function PublicShopPage() {
  const catalog = await readPublicShopCatalog();
  if (catalog.state === "closed") notFound();
  const products = catalog.state === "ready" ? catalog.products : [];
  const categories = catalog.state === "ready" ? catalog.categories : [];
  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <p className={styles.heroEyebrow}>Psipedia.sk · rozumej svojmu psovi</p>
        <h1>Obchod Psipedia.sk</h1>
        <p className={styles.heroText}>
          Produkty pre psíčkarov vyrábané na objednávku. Predaj zatiaľ nie je spustený — katalóg si
          môžete pozrieť, objednať sa ešte nedá.
        </p>
        <ul className={styles.heroBadges}>
          <li>Výroba na objednávku</li>
          <li>Printify a Printful</li>
          <li>Bez vlastného skladu</li>
        </ul>
        <p className={styles.heroActions}>
          <PublicCartLink /> · <Link href="/obchod/konto">Moje konto</Link>
        </p>
      </section>
      {categories.length > 0 && (
        <nav aria-label="Kategórie obchodu">
          <ul className={styles.categoryLinks}>
            {categories.map((category) => (
              <li key={category.id}>
                <Link href={`/obchod/kategoria/${category.id}`}>{category.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {catalog.state === "unavailable" ? (
        <PublicShopNotice kind="catalog-unavailable" />
      ) : products.length === 0 ? (
        <PublicShopNotice kind="catalog-empty" />
      ) : (
        <PublicShopCatalog products={products} />
      )}
      <PublicShopFooter />
    </main>
  );
}
