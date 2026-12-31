import { AdminShell } from "@/components/admin-shell";
import { requireAdminPageUser } from "@/lib/admin-auth";
import { Editor } from "@/components/trainer/editor";
import { database } from "@/lib/trainer/server";
import { catalog, type Proposal } from "@/lib/trainer/editorial";
import { drafts } from "@/lib/trainer/catalog";
export const dynamic = "force-dynamic";
export default async function AdminTrainer() {
  const user = await requireAdminPageUser("/admin/nastavenia/trener");
  const data = await Promise.all([
    catalog(database(), true),
    Promise.resolve().then(() =>
      database()
        .prepare(
          "SELECT day,slug,proposal FROM trainer_queue WHERE handled=0 ORDER BY day DESC LIMIT 50",
        )
        .all<Proposal>(),
    ),
  ]).catch(() => null);
  const rows =
    data?.[0] ?? drafts.map((content) => ({ content, state: "draft", revision: 0, evidence: "" }));
  const queue = data?.[1].results ?? [];
  const available = Boolean(data);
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
