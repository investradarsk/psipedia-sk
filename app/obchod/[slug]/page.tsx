import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { AddToPublicCart, PublicCartLink } from "@/components/public-shop-cart";
import { PublicFavoriteButton } from "@/components/public-shop-favorites";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopReviews } from "@/components/public-shop-reviews";
import { ProductRelatedContent } from "@/components/public-shop-content-block";
import { SHOP_PRODUCT_REVIEWS, publicReviewsForProduct } from "@/lib/shop-product-reviews";
import { readPublicShopProduct } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Produkt | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await readPublicShopProduct(slug);
  if (!product) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod">← Späť do obchodu</Link> · <PublicCartLink />
      </p>
      <h1>{product.title}</h1>
      <p className={styles.note}>{product.category}</p>
      <div className={styles.gallery}>
        {product.gallery.map((url) => (
          // eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo.
          <img
            key={url}
            src={url}
            alt={product.title}
            loading="lazy"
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
      {product.sizeGuide && (
        <>
          <h2>Veľkostná tabuľka</h2>
          <p>{product.sizeGuide}</p>
        </>
      )}
      <p className={styles.note}>
        Produkt sa vyrába na objednávku u dodávateľa. Predaj zatiaľ nie je spustený — košík si
        môžete pripraviť, objednať sa bude dať po spustení obchodu.
      </p>
      <PublicShopReviews
        title={product.title}
        reviews={publicReviewsForProduct(SHOP_PRODUCT_REVIEWS, product.slug)}
      />
      <ProductRelatedContent title={product.title} category={product.category} />
      <PublicShopFooter />
    </main>
  );
}
