import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCartView } from "@/components/public-shop-cart";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { PublicShopSteps } from "@/components/public-shop-steps";
import { readPublicShopCatalog, readPublicShopShippingSettings } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Sale is not launched yet; keep the cart out of search indexes.
export const metadata: Metadata = {
  title: "Košík | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopCartPage() {
  const [catalog, shippingSettings] = await Promise.all([
    readPublicShopCatalog(),
    readPublicShopShippingSettings(),
  ]);
  if (catalog.state === "closed") notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod">← Späť do obchodu</Link>
      </p>
      <h1>Košík</h1>
      <PublicShopSteps current={1} />
      {catalog.state === "unavailable" ? (
        <PublicShopNotice kind="catalog-unavailable" />
      ) : (
        <PublicCartView products={catalog.products} shippingSettings={shippingSettings} />
      )}
      <PublicShopFooter />
    </main>
  );
}
