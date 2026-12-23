import { PublicShopInfoPage, shopInfoMetadata } from "@/components/public-shop-info-page";

export const dynamic = "force-dynamic";
export const metadata = shopInfoMetadata("kontakt");

export default function Page() {
  return <PublicShopInfoPage slug="kontakt" />;
}
