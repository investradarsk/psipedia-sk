import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopCatalog } from "@/components/public-shop-catalog";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import {
  publicShopCategoryBreadcrumbs,
  publicShopCategoryMetadata,
} from "@/lib/shop-public-product-detail";
import { readPublicShopCatalog } from "@/lib/shop-public-server";
import { shopCategoryStructuredData } from "@/lib/shop-structured-data";
import styles from "../../obchod.module.css";

export const dynamic = "force-dynamic";

// Per-category title/description prepared for launch; still noindex and
// behind the gate while the sale is not running.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const catalogue = await readPublicShopCatalog();
  const category =
    catalogue.state === "ready"
      ? (catalogue.categories.find((item) => item.id === id) ?? null)
      : null;
  const image =
    catalogue.state === "ready" && category
      ? (catalogue.products.find((item) => item.category === category.name)?.image ?? null)
      : null;
  return publicShopCategoryMetadata(category, image);
}

export default async function PublicShopCategoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) notFound();
  const catalogue = await readPublicShopCatalog();
  if (catalogue.state === "closed") notFound();
  if (catalogue.state === "unavailable") {
    return (
      <main className={styles.page}>
        <h1>Obchod Psipedia.sk</h1>
        <PublicShopNotice kind="catalog-unavailable" />
        <PublicShopFooter />
      </main>
    );
  }
  const category = catalogue.categories.find((item) => item.id === id);
  if (!category) notFound();
  const products = catalogue.products.filter((item) => item.category === category.name);
  // Gate already checked above (closed 404s); structured data stays
  // null while the gate is closed.
  const structuredData = shopCategoryStructuredData(category, products, true);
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
      <nav aria-label="Navigačná cesta">
        <ol className={styles.breadcrumbs}>
          {publicShopCategoryBreadcrumbs(category).map((item) => (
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
      <section className={styles.categoryHeader} aria-labelledby="kategoria-nadpis">
        <p className={styles.categoryEyebrow}>Kategória obchodu</p>
        <h1 id="kategoria-nadpis">{category.name}</h1>
        {category.description && <p>{category.description}</p>}
        <p className={styles.categoryCount}>
          {products.length === 1
            ? "1 produkt"
            : products.length >= 2 && products.length <= 4
              ? `${products.length} produkty`
              : `${products.length} produktov`}
        </p>
      </section>
      <p className={styles.note}>Predaj zatiaľ nie je spustený.</p>
      {products.length === 0 ? (
        <PublicShopNotice kind="catalog-empty" />
      ) : (
        <PublicShopCatalog products={products} />
      )}
      <PublicShopFooter />
    </main>
  );
}
