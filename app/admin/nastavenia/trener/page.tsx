import { AdminShell } from "@/components/admin-shell";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { Editor } from "@/components/trainer/editor";
import { database } from "@/lib/trainer/server";
import { catalog, type Proposal } from "@/lib/trainer/editorial";
import { drafts } from "@/lib/trainer/catalog";
export const dynamic = "force-dynamic";
export default async function AdminTrainer() {
  const user = await requireAdminPageUser("/admin/nastavenia/trener");
  let available = true;
  const rows = await catalog(database(), true).catch(() => {
    available = false;
    return drafts.map((content) => ({ content, state: "draft", revision: 0, evidence: "" }));
  });
  const queue = await database()
    .prepare(
      "SELECT day,slug,proposal FROM trainer_queue WHERE handled=0 ORDER BY day DESC LIMIT 50",
    )
    .all<Proposal>()
    .then((x) => x.results)
    .catch(() => {
      available = false;
      return [];
    });
  return (
    <AdminShell
      user={user}
      eyebrow="Nastavenia"
      title="Interaktívny tréner psa"
      description="Redakcia tréningových programov a kontrola zdrojov."
    >
      <Editor records={rows} queue={queue} available={available} />
    </AdminShell>
  );
}
