import { AdminShell } from "@/components/admin-shell";
import { AdminShopDrafts } from "@/components/admin-shop-drafts";
import { requireAdminPageUser } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export default async function AdminShopPage() {
  const user = await requireAdminPageUser("/admin/eshop");
  return (
    <AdminShell
      user={user}
      eyebrow="E-shop · pracovný režim"
      title="Personalizované darčeky"
      description="Pripravuj vlastné produkty a personalizáciu pred spustením samostatného obchodu."
    >
      <AdminShopDrafts />
    </AdminShell>
  );
}
