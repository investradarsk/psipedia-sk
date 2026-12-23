import { PublicShopInfoPage, shopInfoMetadata } from "@/components/public-shop-info-page";

export const dynamic = "force-dynamic";
export const metadata = shopInfoMetadata("vratenie-tovaru");

export default function Page() {
  return <PublicShopInfoPage slug="vratenie-tovaru" />;
}
