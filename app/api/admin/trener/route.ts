import { requireAdminMutation } from "@/lib/admin-auth";
import { change, saveVersion } from "@/lib/trainer/editorial";
import { database, json, body } from "@/lib/trainer/server";
import { z } from "zod";
import { key } from "@/lib/trainer/model";
export async function POST(request: Request) {
  const auth = await requireAdminMutation(request, { strictProvenance: true });
  if (auth.response) return auth.response;
  const raw = await body(request, 90000);
  try {
    const history = z.object({ history: key }).strict().safeParse(raw);
    if (history.success)
      return json(
        (
          await database()
            .prepare(
              "SELECT revision,state,created,payload,evidence FROM trainer_versions WHERE slug=? ORDER BY revision DESC LIMIT 30",
            )
            .bind(history.data.history)
            .all()
        ).results,
      );
    const handled = z.object({ handled: z.iso.date() }).strict().safeParse(raw);
    if (handled.success) {
      await database()
        .prepare("UPDATE trainer_queue SET handled=1 WHERE day=?")
        .bind(handled.data.handled)
        .run();
      return json({ ok: true });
    }
    const result = change.safeParse(raw);
    if (!result.success)
      return json(
        { error: "Skontroluj polia a zdroje. " + result.error.issues[0].path.join(" / ") },
        400,
      );
    if (!(await saveVersion(database(), result.data, auth.user.email ?? "admin")))
      return json({ error: "Verzia alebo stav sa zmenili. Obnov stránku a over podklady." }, 409);
    return json({ ok: true });
  } catch {
    return json({ error: "Redakčné dáta nie sú dostupné." }, 503);
  }
}
