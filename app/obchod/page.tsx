import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopCatalog, PublicShopHero } from "@/components/public-shop-catalog";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { PublicShopRecentlyViewed } from "@/components/public-shop-recently-viewed";
import { readPublicShopCatalog } from "@/lib/shop-public-server";
import { shopCatalogStructuredData } from "@/lib/shop-structured-data";
import styles from "./obchod.module.css";

export const dynamic = "force-dynamic";
// Sale is not launched yet; keep the catalogue out of search indexes.
const catalogDescription =
  "Obchod Psipedia.sk: produkty pre psíčkarov vyrábané na objednávku cez Printify a Printful. Predaj zatiaľ nie je spustený.";
export const metadata: Metadata = {
  title: "Obchod Psipedia.sk",
  description: catalogDescription,
  robots: { index: false, follow: false },
  // Filtered/search views (?q=, ?kategoria=, ?plemeno=…) canonicalise here.
  alternates: { canonical: "/obchod" },
  openGraph: {
    title: "Obchod Psipedia.sk",
    description: catalogDescription,
    url: "/obchod",
    type: "website",
  },
};

export default async function PublicShopPage() {
  const catalog = await readPublicShopCatalog();
  if (catalog.state === "closed") notFound();
  const products = catalog.state === "ready" ? catalog.products : [];
  const categories = catalog.state === "ready" ? catalog.categories : [];
  const structuredData = shopCatalogStructuredData(products, catalog.state === "ready");
  return (
    <main className={styles.page}>
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <PublicShopHero featured={products[0]} />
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
        <>
          <PublicShopCatalog products={products} />
          <PublicShopRecentlyViewed products={products} />
        </>
      )}
      <PublicShopFooter />
    </main>
  );
}
