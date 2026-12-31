import { env } from "cloudflare:workers";
import { encryptPii, decryptPii } from "@/lib/pii-crypto";
import { getPartnerSession } from "@/lib/partner-auth";
import { assertPartnerJsonMutation } from "@/lib/partner-security";
import { database, json, body } from "@/lib/trainer/server";
import { pack } from "@/lib/trainer/model";
import { z } from "zod";
const operation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read") }).strict(),
  z.object({ action: z.literal("save"), dogs: pack, revision: z.uuid().nullable() }).strict(),
  z.object({ action: z.literal("delete"), revision: z.uuid() }).strict(),
]);
export async function POST(request: Request) {
  try {
    assertPartnerJsonMutation(request);
  } catch {
    return json({ error: "Neplatný pôvod požiadavky." }, 403);
  }
  try {
    const user = await getPartnerSession({ cookieHeader: request.headers.get("cookie") });
    if (!user) return json({ error: "Prihlás sa do účtu Partner a zopakuj akciu." }, 401);
    const input = operation.safeParse(await body(request));
    if (!input.success) return json({ error: "Neplatné alebo príliš veľké údaje." }, 400);
    const db = database(),
      id = user.accountId;
    const op = input.data;
    const secret = (env as unknown as { PII_ENCRYPTION_KEY: string }).PII_ENCRYPTION_KEY;
    if (op.action === "read") {
      const row = await db
        .prepare("SELECT revision,payload FROM trainer_accounts WHERE account=?")
        .bind(id)
        .first<{ revision: string; payload: string }>();
      return json(
        row
          ? {
              revision: row.revision,
              dogs: pack.parse(JSON.parse(await decryptPii(row.payload, secret))),
            }
          : { revision: null, dogs: [] },
      );
    }
    const revision = crypto.randomUUID();
    const result =
      op.action === "delete"
        ? await db
            .prepare("DELETE FROM trainer_accounts WHERE account=? AND revision=?")
            .bind(id, op.revision)
            .run()
        : op.revision
          ? await db
              .prepare(
                "UPDATE trainer_accounts SET payload=?,revision=? WHERE account=? AND revision=?",
              )
              .bind(await encryptPii(JSON.stringify(op.dogs), secret), revision, id, op.revision)
              .run()
          : await db
              .prepare(
                "INSERT OR IGNORE INTO trainer_accounts(account,payload,revision) VALUES(?,?,?)",
              )
              .bind(id, await encryptPii(JSON.stringify(op.dogs), secret), revision)
              .run();
    return result.meta.changes === 1
      ? json({ revision: op.action === "delete" ? null : revision })
      : json({ error: "Kópia na účte sa zmenila. Najprv načítaj aktuálnu verziu." }, 409);
  } catch {
    return json({ error: "Účet alebo úložisko nie je dostupné." }, 503);
  }
}
