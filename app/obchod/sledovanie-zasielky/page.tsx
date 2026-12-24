import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShopFooter } from "@/components/public-shop-footer";
import { PublicShopTracking } from "@/components/public-shop-tracking";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import styles from "../obchod.module.css";

export const dynamic = "force-dynamic";
// Tracking is a pre-launch draft; keep it out of search indexes.
export const metadata: Metadata = {
  title: "Sledovanie zásielky | Obchod Psipedia.sk",
  description:
    "Sledovanie zásielky obchodu Psipedia.sk pripravujeme. Po spustení predaja tu uvidíte stav výroby u Printify a Printful aj doručenia.",
  robots: { index: false, follow: false },
};

export default function PublicShopTrackingPage() {
  if (!isPublicShopGateOpen()) notFound();
  return (
    <main className={styles.page}>
      <p>
        <Link href="/obchod">← Späť do obchodu</Link>
      </p>
      <h1>Sledovanie zásielky</h1>
      <PublicShopTracking />
      <PublicShopFooter />
    </main>
  );
}
