import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PublicFavoriteButton } from "@/components/public-shop-favorites";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { readPublicShopProducts } from "@/lib/shop-public-server";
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
  const products = await readPublicShopProducts();
  if (products === null) notFound();
  const categories = [...new Set(products.map((product) => product.category))];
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
      {products.length === 0 ? (
        <p>Produkty práve pripravujeme.</p>
      ) : (
        categories.map((category) => (
          <section key={category} aria-label={category}>
            <h2>{category}</h2>
            <ul className={styles.grid}>
              {products
                .filter((product) => product.category === category)
                .map((product) => (
                  <li key={product.slug} className={styles.card}>
                    <Link href={`/obchod/${product.slug}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                      <img
                        src={product.image}
                        alt={product.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                      <strong>{product.title}</strong>
                      <span>{formatPreviewPrice(product.priceCents)}</span>
                    </Link>
                    <PublicFavoriteButton slug={product.slug} title={product.title} />
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
      <PublicShopFooter />
    </main>
  );
}
