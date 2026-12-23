import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCartView } from "@/components/public-shop-cart";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { readPublicShopProducts } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Sale is not launched yet; keep the cart out of search indexes.
export const metadata: Metadata = {
  title: "Košík | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopCartPage() {
  const products = await readPublicShopProducts();
  if (products === null) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod">← Späť do obchodu</Link>
      </p>
      <h1>Košík</h1>
      <PublicCartView products={products} />
      <PublicShopFooter />
    </main>
  );
}
