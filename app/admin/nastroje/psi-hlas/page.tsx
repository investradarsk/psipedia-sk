import { DogVoiceBody } from "@/components/dog-voice-body";
import { env } from "cloudflare:workers";
import { readCanonicalBreedOptions } from "@/lib/breed-options";
import { AdminShell } from "@/components/admin-shell";
import { AdminDogVoiceLab } from "@/components/admin-dog-voice-lab";
import { requireAdminPageUser } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function DogVoiceLabPage() {
  const user = await requireAdminPageUser("/admin/nastroje/psi-hlas");
  const db = (env as unknown as { DB?: D1Database }).DB;
  const { options } = await readCanonicalBreedOptions(db);
  let stats: { total: number; fits: number; partial: number; wrong: number } | null = null;
  try {
    stats =
      (await db
        ?.prepare(
          `SELECT COUNT(*) AS total,
      COALESCE(SUM(json_extract(payload_json, '$.profile.rating')='fits'),0) AS fits,
      COALESCE(SUM(json_extract(payload_json, '$.profile.rating')='partial'),0) AS partial,
      COALESCE(SUM(json_extract(payload_json, '$.profile.rating')='wrong'),0) AS wrong
      FROM dog_voice_feedback`,
        )
        .first<{ total: number; fits: number; partial: number; wrong: number }>()) ?? null;
  } catch {
    /* The locally usable beta must still work before migration or during an outage. */
  }
  return (
    <AdminShell
      user={user}
      eyebrow="Admin · Nástroje · Experiment"
      title="Psí hlas"
      description="Experimentálna analýza psích zvukov a pohybu v zázname."
    >
      <div data-admin-content-module="dog-voice-lab">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginBottom: 16 }}>
          {/* Native document navigation preserves the beta page security headers. */}
          <a href="/autorizacia/psi-hlas" target="_blank" rel="noreferrer">
            Otvoriť verejný beta odkaz
          </a>
          <a href="/api/admin/dog-voice-feedback" target="_blank" rel="noreferrer">
            Stiahnuť dobrovoľné pozorovania (JSON)
          </a>
        </div>
        <p style={{ marginBottom: 16 }}>
          {stats
            ? `Dobrovoľné príspevky: ${stats.total} · Sedí ${stats.fits} · Čiastočne ${stats.partial} · Nesedí ${stats.wrong} · Neviem alebo bez hodnotenia ${stats.total - stats.fits - stats.partial - stats.wrong}.`
            : "Databáza dobrovoľných príspevkov zatiaľ nie je dostupná."}{" "}
          Hodnotenia nie sú odborne overené.
        </p>
        <AdminDogVoiceLab breeds={options} />
        <DogVoiceBody />
      </div>
    </AdminShell>
  );
}
