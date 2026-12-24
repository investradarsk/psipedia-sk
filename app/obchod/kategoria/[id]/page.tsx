import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopCatalog } from "@/components/public-shop-catalog";
import { PublicCartLink } from "@/components/public-shop-cart";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { readPublicShopCatalog } from "@/lib/shop-public-server";
import styles from "../../obchod.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Kategória | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopCategoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) notFound();
  const catalogue = await readPublicShopCatalog();
  if (catalogue.state !== "ready") notFound();
  const category = catalogue.categories.find((item) => item.id === id);
  if (!category) notFound();
  const products = catalogue.products.filter((item) => item.category === category.name);
  return (
    <main className={styles.page}>
      <nav aria-label="Navigácia obchodu">
        <Link href="/obchod">← Všetky darčeky</Link> · <PublicCartLink />
      </nav>
      <h1>{category.name}</h1>
      {category.description && <p>{category.description}</p>}
      <p className={styles.note}>Predaj zatiaľ nie je spustený.</p>
      <PublicShopCatalog products={products} />
      <PublicShopFooter />
    </main>
  );
}
