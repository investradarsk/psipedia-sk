import { AdminShell } from "@/components/admin-shell";
import { AdminDogVoiceLab } from "@/components/admin-dog-voice-lab";
import { requireAdminPageUser } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function DogVoiceLabPage() {
  const user = await requireAdminPageUser("/admin/nastroje/psi-hlas");
  return (
    <AdminShell
      user={user}
      eyebrow="Admin · Nástroje · Experiment"
      title="Psí hlas"
      description="Neverejná analýza psích zvukov a pohybu v zázname."
    >
      <div data-admin-content-module="dog-voice-lab">
        <AdminDogVoiceLab />
      </div>
    </AdminShell>
  );
}
