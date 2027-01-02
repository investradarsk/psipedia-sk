import { drafts } from "./catalog.ts";
import { today, normalize, program, type Program } from "./model.ts";
import { z } from "zod";
export const change = z
  .object({
    content: program,
    revision: z.int().nonnegative(),
    action: z.enum(["draft", "verified", "approved", "published", "withdrawn"]),
    evidence: z.string().max(400),
  })
  .strict();
type Version = { revision: number; state: string; evidence: string; payload: string; slug: string };
export type RecordView = { revision: number; state: string; evidence: string; content: Program };
export type Proposal = { day: string; slug: string; proposal: string };
function parse(row: Version): RecordView {
  return {
    revision: row.revision,
    state: row.state,
    evidence: row.evidence,
    content: program.parse(JSON.parse(row.payload)),
  };
}
export async function catalog(db: D1Database, admin = false, slug?: string) {
  const filter = admin ? "" : "WHERE state IN ('published','withdrawn')";
  const query = db.prepare(
    `SELECT v.* FROM trainer_versions v JOIN (SELECT slug,MAX(revision) revision FROM trainer_versions ${filter} GROUP BY slug) t ON v.slug=t.slug AND v.revision=t.revision ${slug ? "WHERE v.slug=?" : ""}`,
  );
  const rows = (await (slug ? query.bind(slug) : query).all<Version>()).results;
  const result = rows.filter((r) => admin || r.state === "published").map(parse);
  if (admin)
    for (const content of drafts)
      if ((!slug || slug === content.slug) && !rows.some((r) => r.slug === content.slug))
        result.push({ content, revision: 0, state: "draft", evidence: "" });
  return result.sort((a, b) => a.content.rank - b.content.rank);
}
// A withdrawal of the latest public revision must also remove the launch banner.
export async function hasPublished(db: D1Database) {
  const row = await db.prepare(`SELECT 1 AS available FROM trainer_versions v
    WHERE v.state='published' AND v.revision=(SELECT MAX(t.revision) FROM trainer_versions t
      WHERE t.slug=v.slug AND t.state IN ('published','withdrawn')) LIMIT 1`).first();
  return Boolean(row);
}
export async function saveVersion(db: D1Database, data: z.infer<typeof change>, actor: string) {
  const { content, action, revision } = data;
  const current = await db
    .prepare("SELECT * FROM trainer_versions WHERE slug=? ORDER BY revision DESC LIMIT 1")
    .bind(content.slug)
    .first<Version>();
  if ((current?.revision ?? 0) !== revision) return false;
  const next: Record<string, string> = {
    draft: "verified",
    verified: "approved",
    approved: "published",
  };
  if (
    action !== "draft" &&
    action !== "withdrawn" &&
    (!current || next[current.state] !== action || current.payload !== JSON.stringify(content))
  )
    return false;
  if (action === "verified" && data.evidence.trim().length < 15) return false;
  if (action === "withdrawn" && !current) return false;
  const evidence =
    action === "draft"
      ? ""
      : action === "verified"
        ? data.evidence.trim()
        : (current?.evidence ?? "");
  const result = await db
    .prepare(
      "INSERT OR IGNORE INTO trainer_versions(slug,revision,state,payload,evidence,actor) VALUES(?,?,?,?,?,?)",
    )
    .bind(
      content.slug,
      revision + 1,
      action,
      action === "withdrawn" ? current!.payload : JSON.stringify(content),
      evidence,
      actor,
    )
    .run();
  return result.meta.changes === 1;
}
export async function daily(db: D1Database, now: Date) {
  const day = today(now);
  if (await db.prepare("SELECT 1 FROM trainer_queue WHERE day=?").bind(day).first()) return;
  const records = await catalog(db, true);
  const seen = new Set(
    (
      await db.prepare("SELECT fingerprint FROM trainer_queue").all<{ fingerprint: string }>()
    ).results.map((x) => x.fingerprint),
  );
  const names = new Set(records.flatMap((r) => r.content.lessons.map((l) => normalize(l.name))));
  for (const [title, step] of [
    [
      "Prvý pokus",
      "Po bežnej pauze priprav pôvodné podmienky bez nápovedy navyše. Zaznamenaj zvlášť prvý pokus, ďalší nepridávaj pri váhaní.",
    ],
    [
      "Kontrola rušenia",
      "Odstráň jeden rušivý podnet a ostatné podmienky ponechaj. Porovnaj uvoľnenie tela s predchádzajúcim záznamom.",
    ],
    [
      "Návrat k základu",
      "Po dni voľna použi najľahšiu známu verziu. Sleduj, či pes dobrovoľne začne. Ak odchádza, skonči.",
    ],
    [
      "Odmena pod lupou",
      "Vopred vyber známu bezpečnú odmenu. Sleduj, či ju pes pokojne prijme, a zaznač čas návratu k činnosti.",
    ],
  ]) {
    for (const { content: p } of records) {
      const base = p.lessons[0];
      const name = title + " • " + base.name;
      const fingerprint = normalize(name + " " + base.steps.join(" "));
      if (
        seen.has(fingerprint) ||
        names.has(normalize(name)) ||
        name.length > 120 ||
        base.steps.length >= 10
      )
        continue;
      const proposed = { name, steps: [step, ...base.steps], success: base.success };
      await db
        .prepare(
          "INSERT OR IGNORE INTO trainer_queue(day,fingerprint,slug,proposal) VALUES(?,?,?,?)",
        )
        .bind(day, fingerprint, p.slug, JSON.stringify({ lesson: proposed, sources: p.sources }))
        .run();
      return;
    }
  }
}
