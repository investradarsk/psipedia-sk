import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicCheckoutView } from "@/components/public-shop-checkout";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { PublicShopSteps } from "@/components/public-shop-steps";
import { readPublicShopCatalog, readPublicShopShippingSettings } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Sale and payment are not launched yet; keep checkout out of search indexes.
export const metadata: Metadata = {
  title: "Pokladňa | Obchod Psipedia.sk",
  robots: { index: false, follow: false },
};

export default async function PublicShopCheckoutPage() {
  const [catalog, shippingSettings] = await Promise.all([
    readPublicShopCatalog(),
    readPublicShopShippingSettings(),
  ]);
  if (catalog.state === "closed" || shippingSettings === null) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod/kosik">← Späť do košíka</Link>
      </p>
      <h1>Pokladňa</h1>
      <PublicShopSteps current={2} />
      {catalog.state === "unavailable" ? (
        <PublicShopNotice kind="catalog-unavailable" />
      ) : (
        <PublicCheckoutView products={catalog.products} shippingSettings={shippingSettings} />
      )}
      <PublicShopFooter />
    </main>
  );
}
