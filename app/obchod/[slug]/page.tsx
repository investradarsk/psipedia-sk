import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPreviewPrice } from "@/lib/shop-preview-catalog";
import { AddToPublicCart, PublicCartLink } from "@/components/public-shop-cart";
import { PublicFavoriteButton, PublicFavoritesLink } from "@/components/public-shop-favorites";
import { PublicShopFooter } from "@/components/public-shop-footer";
import {
  PublicShopRecentlyViewed,
  PublicShopViewTracker,
} from "@/components/public-shop-recently-viewed";
import { PublicShopReviews } from "@/components/public-shop-reviews";
import { PublicShopShare } from "@/components/public-shop-share";
import { ProductRelatedContent } from "@/components/public-shop-content-block";
import { PublicShopSizeGuide } from "@/components/public-shop-size-guide";
import { PublicShopTrust } from "@/components/public-shop-trust";
import { SHOP_PRODUCT_REVIEWS, publicReviewsForProduct } from "@/lib/shop-product-reviews";
import {
  publicShopBreedCatalogHref,
  publicShopProductBreadcrumbs,
  publicShopProductMetadata,
  relatedPublicShopProducts,
} from "@/lib/shop-public-product-detail";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { readPublicShopCatalog, readPublicShopProduct } from "@/lib/shop-public-server";
import { shopProductStructuredData } from "@/lib/shop-structured-data";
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
  // Catalog state "open" means the owner opened the gate; structured data
  // stays null while it is closed (the page 404s before this point anyway).
  const categoryId = catalog.categories.find((item) => item.name === product.category)?.id;
  const structuredData = shopProductStructuredData(
    product,
    true,
    "https://psipedia.sk",
    categoryId,
  );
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
      <PublicShopViewTracker slug={product.slug} />
      <nav aria-label="Navigačná cesta">
        <ol className={styles.breadcrumbs}>
          {publicShopProductBreadcrumbs(product, categoryId).map((item) => (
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
        <PublicCartLink /> <PublicFavoritesLink />
      </p>
      <div className={styles.detailLayout}>
        <div className={styles.detailSummary}>
          <span className={styles.categoryBadge}>{product.category}</span>
          <h1 className={styles.detailTitle}>{product.title}</h1>
          {product.breedNames && product.breedNames.length > 0 && (
            <p className={styles.breedLinks}>
              Plemeno:{" "}
              {product.breedNames.map((breed, index) => (
                <span key={breed}>
                  {index > 0 && ", "}
                  <Link href={publicShopBreedCatalogHref(breed)}>{breed}</Link>
                </span>
              ))}{" "}
              – pozrite si všetky produkty s týmto plemenom.
            </p>
          )}
          {product.description && <p className={styles.detailDescription}>{product.description}</p>}
          <p className={styles.detailPrice}>
            {product.variantPrices ? "od " : ""}
            {formatPreviewPrice(product.priceCents)}
          </p>
          <div id="pridat-do-kosika" className={styles.purchaseBox}>
            <AddToPublicCart product={product} />
          </div>
          <p className={styles.detailFavorite}>
            <PublicFavoriteButton slug={product.slug} title={product.title} />{" "}
            <PublicShopShare
              slug={product.slug}
              title={product.title}
              category={product.category}
            />
          </p>
        </div>
        <section
          className={styles.gallery}
          aria-label={`Fotografie produktu ${product.title}`}
          aria-describedby="galeria-navod"
        >
          <p id="galeria-navod" className={styles.galleryHint}>
            Galéria obsahuje {product.gallery.length}{" "}
            {product.gallery.length === 1 ? "fotografiu" : "fotografií"} produktu, každá s vlastným
            popisom nižšie.
          </p>
          <ul className={styles.galleryList}>
            {product.gallery.map((url, index) => (
              <li key={url}>
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element -- Verified supplier photo. */}
                  <img
                    src={url}
                    alt={
                      index === 0 ? product.title : `${product.title} – ďalší pohľad ${index + 1}`
                    }
                    width={840}
                    height={840}
                    loading={index === 0 ? "eager" : "lazy"}
                    fetchPriority={index === 0 ? "high" : "low"}
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                  <figcaption>
                    Fotografia {index + 1} z {product.gallery.length}: {product.title}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className={styles.stickyBar}>
        <span className={styles.stickyPrice}>
          {product.variantPrices ? "od " : ""}
          {formatPreviewPrice(product.priceCents)}
        </span>
        <a href="#pridat-do-kosika">Pridať do košíka</a>
      </p>
      <PublicShopSizeGuide
        title={product.title}
        category={product.category}
        variants={product.variants}
        sizeGuide={product.sizeGuide}
      />
      <PublicShopTrust />
      {related.length > 0 && (
        <section aria-labelledby="suviasiace-produkty" className={styles.relatedSection}>
          <h2 id="suviasiace-produkty" className={styles.sectionTitle}>
            Mohlo by sa vám páčiť
          </h2>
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
                  <span className={styles.cardBody}>
                    <span className={styles.categoryBadge}>{item.category}</span>
                    <strong className={styles.cardTitle}>{item.title}</strong>
                    {item.breedNames && item.breedNames.length > 0 && (
                      <span className={styles.cardBreeds}>{item.breedNames.join(", ")}</span>
                    )}
                    <span className={styles.price}>
                      {item.variantPrices ? "od " : ""}
                      {formatPreviewPrice(item.priceCents)}
                    </span>
                  </span>
                </Link>
                <span className={styles.cardActions}>
                  <PublicFavoriteButton slug={item.slug} title={item.title} />
                </span>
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
      <PublicShopRecentlyViewed products={products} excludeSlug={product.slug} />
      <PublicShopFooter />
    </main>
  );
}
