import { notFound } from "next/navigation";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { parsePrivateShopSegments } from "@/lib/shop-private-routes";
import AdminShopPage from "../page";

export const dynamic = "force-dynamic";
export default async function PrivateShopSubpage({
  params,
}: {
  params: Promise<{ shopPath: string[] }>;
}) {
  await requireAdminPageUser("/admin/eshop");
  const { shopPath } = await params;
  if (parsePrivateShopSegments(shopPath).kind === "missing") notFound();
  return <AdminShopPage />;
}
