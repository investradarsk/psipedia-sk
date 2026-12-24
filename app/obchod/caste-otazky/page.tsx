import { PublicShopInfoPage, shopInfoMetadata } from "@/components/public-shop-info-page";

export const dynamic = "force-dynamic";
export const metadata = shopInfoMetadata("caste-otazky");

export default function Page() {
  return <PublicShopInfoPage slug="caste-otazky" />;
}
