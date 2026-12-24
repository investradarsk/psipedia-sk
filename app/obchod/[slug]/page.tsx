import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { AddToPublicCart, PublicCartLink } from "@/components/public-shop-cart";
import { PublicFavoriteButton } from "@/components/public-shop-favorites";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopReviews } from "@/components/public-shop-reviews";
import { ProductRelatedContent } from "@/components/public-shop-content-block";
import { PublicShopSizeGuide } from "@/components/public-shop-size-guide";
import { SHOP_PRODUCT_REVIEWS, publicReviewsForProduct } from "@/lib/shop-product-reviews";
import {
  publicShopProductBreadcrumbs,
  publicShopProductMetadata,
  relatedPublicShopProducts,
} from "@/lib/shop-public-product-detail";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { readPublicShopCatalog, readPublicShopProduct } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";

// Per-product title/description prepared for launch; still noindex and
// behind the gate while the sale is not running.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await readPublicShopProduct(slug);
  return publicShopProductMetadata(product ?? null);
}

export default async function PublicShopProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const catalog = await readPublicShopCatalog();
  if (catalog.state === "closed") notFound();
  if (catalog.state === "unavailable") {
    return (
      <main className={styles.page}>
        <h1>Obchod Psipedia.sk</h1>
        <PublicShopNotice kind="catalog-unavailable" />
        <PublicShopFooter />
      </main>
    );
  }
  const products = catalog.products;
  const product = products.find((item) => item.slug === slug);
  if (!product) {
    return (
      <main className={styles.page}>
        <h1>Obchod Psipedia.sk</h1>
        <PublicShopNotice kind="product-not-found" />
        <PublicShopFooter />
      </main>
    );
  }
  const related = relatedPublicShopProducts(products, product);
  return (
    <main className={styles.page}>
      <nav aria-label="Navigačná cesta">
        <ol className={styles.breadcrumbs}>
          {publicShopProductBreadcrumbs(product).map((item) => (
            <li key={`${item.label}-${item.href ?? ""}`}>
              {item.href ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current={item.current ? "page" : undefined}>{item.label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <p>
        <PublicCartLink />
      </p>
      <h1>{product.title}</h1>
      <p className={styles.note}>{product.category}</p>
      <div className={styles.gallery}>
        {product.gallery.map((url, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo.
          <img
            key={url}
            src={url}
            alt={index === 0 ? product.title : `${product.title} – ďalší pohľad ${index + 1}`}
            width={840}
            height={840}
            loading={index === 0 ? "eager" : "lazy"}
            fetchPriority={index === 0 ? "high" : "low"}
            decoding="async"
            referrerPolicy="no-referrer"
          />
        ))}
      </div>
      {product.description && <p>{product.description}</p>}
      <p>
        <strong>{formatPreviewPrice(product.priceCents)}</strong>
      </p>
      <AddToPublicCart product={product} />
      <p>
        <PublicFavoriteButton slug={product.slug} title={product.title} />
      </p>
      <PublicShopSizeGuide
        title={product.title}
        category={product.category}
        variants={product.variants}
        sizeGuide={product.sizeGuide}
      />
      <p className={styles.note}>
        Produkt sa vyrába na objednávku u dodávateľa. Predaj zatiaľ nie je spustený — košík si
        môžete pripraviť, objednať sa bude dať po spustení obchodu.
      </p>
      {related.length > 0 && (
        <section aria-labelledby="suviasiace-produkty">
          <h2 id="suviasiace-produkty">Mohlo by sa vám páčiť</h2>
          <ul className={styles.grid}>
            {related.map((item) => (
              <li key={item.slug} className={styles.card}>
                <Link href={`/obchod/${item.slug}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                  <img
                    src={item.image}
                    alt=""
                    width={480}
                    height={480}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                  <span>{item.title}</span>
                  <span className={styles.note}>{item.category}</span>
                  <strong>{formatPreviewPrice(item.priceCents)}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PublicShopReviews
        title={product.title}
        reviews={publicReviewsForProduct(SHOP_PRODUCT_REVIEWS, product.slug)}
      />
      <ProductRelatedContent title={product.title} category={product.category} />
      <PublicShopFooter />
    </main>
  );
}
