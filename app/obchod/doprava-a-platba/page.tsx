import { PublicShopInfoPage, shopInfoMetadata } from "@/components/public-shop-info-page";

export const dynamic = "force-dynamic";
export const metadata = shopInfoMetadata("doprava-a-platba");

export default function Page() {
  return <PublicShopInfoPage slug="doprava-a-platba" />;
}
