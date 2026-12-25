import type { Metadata } from "next";
import { ShopSharePreview } from "@/components/shop-share-preview";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Neverejný náhľad e-shopu Psipedia",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};
export default function ShopSharePage() {
  return <ShopSharePreview />;
}
