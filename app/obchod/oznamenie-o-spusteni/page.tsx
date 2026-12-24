import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopLaunchNotice } from "@/components/public-shop-launch-notice";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Launch notice is a pre-launch draft; keep it out of search indexes.
export const metadata: Metadata = {
  title: "Oznámenie o spustení obchodu | Obchod Psipedia.sk",
  description:
    "Obchod Psipedia.sk pripravujeme. Po spustení predaja tu bude možnosť nechať si poslať oznámenie o spustení.",
  robots: { index: false, follow: false },
};

export default function PublicShopLaunchNoticePage() {
  if (!isPublicShopGateOpen()) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod">← Späť do obchodu</Link>
      </p>
      <h1>Dajte mi vedieť o spustení</h1>
      <PublicShopLaunchNotice />
      <PublicShopFooter />
    </main>
  );
}
