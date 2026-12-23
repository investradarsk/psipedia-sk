import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCheckoutView } from "@/components/public-shop-checkout";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { readPublicShopProducts, readPublicShopShippingSettings } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Sale and payment are not launched yet; keep checkout out of search indexes.
export const metadata: Metadata = {
  title: "Pokladňa | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopCheckoutPage() {
  const [products, shippingSettings] = await Promise.all([
    readPublicShopProducts(),
    readPublicShopShippingSettings(),
  ]);
  if (products === null || shippingSettings === null) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod/kosik">← Späť do košíka</Link>
      </p>
      <h1>Pokladňa</h1>
      <PublicCheckoutView products={products} shippingSettings={shippingSettings} />
      <PublicShopFooter />
    </main>
  );
}
