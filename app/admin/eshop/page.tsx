import { requireAdminPageUser } from "@/lib/admin-auth";
import { isPublicShopGateOpen } from "@/lib/shop-public-server";
import { AdminShopDeferredWorkspace } from "./eshop-client";
export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  await requireAdminPageUser("/admin/eshop");
  return <AdminShopDeferredWorkspace publicGateOpen={isPublicShopGateOpen()} />;
}
