import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PublicShopCatalog } from "@/components/public-shop-catalog";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { readPublicShopCatalogue } from "@/lib/shop-public-server";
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
  const catalogue = await readPublicShopCatalogue();
  if (catalogue === null) notFound();
  const { products, categories } = catalogue;
  return (
    <main className={styles.page}>
      <h1>Obchod Psipedia.sk</h1>
      <p>
        <PublicCartLink /> · <Link href="/obchod/konto">Moje konto</Link>
      </p>
      <p className={styles.note}>
        Produkty pre psíčkarov vyrábané na objednávku. Predaj zatiaľ nie je spustený — katalóg si
        môžete pozrieť, objednať sa ešte nedá.
      </p>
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
      {products.length === 0 ? (
        <p role="status">
          Produkty práve pripravujeme, katalóg je zatiaľ prázdny. Skúste to prosím neskôr, alebo si
          zatiaľ pozrite <Link href="/clanky">články na Psipedii</Link>.
        </p>
      ) : (
        <PublicShopCatalog products={products} />
      )}
      <PublicShopFooter />
    </main>
  );
}
