import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopAccount } from "@/components/public-shop-account";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopNotice } from "@/components/public-shop-notice";
import { readPublicShopCatalog } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Accounts are not active yet; keep the account page out of search indexes.
export const metadata: Metadata = {
  title: "Moje konto | Obchod Psipedia.sk",
  description:
    "Zákaznícke konto obchodu Psipedia.sk pripravujeme. Prihlásenie a registrácia zatiaľ nie sú aktívne.",
  robots: { index: false, follow: false },
};

export default async function PublicShopAccountPage() {
  const catalog = await readPublicShopCatalog();
  if (catalog.state === "closed") notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link className={styles.backLink} href="/obchod">
          ← Späť do obchodu
        </Link>
      </p>
      <h1 className={styles.pageTitle}>Moje konto</h1>
      {catalog.state === "unavailable" ? (
        <PublicShopNotice kind="catalog-unavailable" />
      ) : (
        <PublicShopAccount products={catalog.products} />
      )}
      <PublicShopFooter />
    </main>
  );
}
