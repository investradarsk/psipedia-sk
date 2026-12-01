import { AdminShell } from "@/components/admin-shell";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { AdminMediaLibrary } from "@/components/admin-media-library";
export const dynamic = "force-dynamic";
export default async function AdminMediaPage() {
  const user = await requireAdminPageUser("/admin/media");
  return <AdminShell user={user} eyebrow="Redakcia" title="Knižnica médií" description="Všetky fotografie a vlastné galérie na jednom mieste.">
    <AdminMediaLibrary />
  </AdminShell>;
}
