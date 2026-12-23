import { requireAdminPageUser } from "@/lib/admin-auth";
import { ShopStorefrontPreview } from "@/components/admin-shop-storefront-preview";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  return <ShopStorefrontPreview />;
}
