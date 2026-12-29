import {trainingQuery, trainingStats, type TrainingRow} from "@/lib/dog-voice-training";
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
  let versions:ReturnType<typeof trainingStats>|null=null;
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
    if(db)versions=trainingStats((await db.prepare(trainingQuery).all<TrainingRow>()).results);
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
        <details style={{marginBottom:20}}>
          <summary>Tréningové centrum · výsledky a opravy</summary>
          <h3>Pomocné rozpoznávanie psieho zvuku</h3>
          <p>Na rovnakých testovacích vzorkách zachytil pôvodný model 34 zo 40 psích nahrávok a chybne označil 6 z 90 ostatných. Model AV6 zachytil 33 zo 40 a chybne označil 5 z 90. AV6 preto beží iba na porovnanie v admine.</p>
          <p>Skóre oboch modelov nájdeš pod rozpoznanými zvukmi. Nevyjadruje presnosť prekladu. Na zistenie chýbajúcich titulkov prever aj nahrávky bez rozpoznaných zvukov.</p>
          <h3>Spätná väzba podľa verzie</h3>
          <p>Podiel odpovedí „Sedí“ z hodnotení Sedí, Čiastočne a Nesedí. Jeden príspevok je jedna nahrávka. Najčastejšie opravy sú zoradené podľa počtu. Staršie záznamy nemajú spoľahlivo určenú verziu.</p>
          {!versions && <p>Štatistiky zatiaľ nie sú dostupné.</p>}
          {versions?.map(v=><section key={v.edition}>
            <h4>{v.edition} · {v.rated} hodnotení</h4>
            <p>Sedí {v.fits} · Čiastočne {v.partial} · Nesedí {v.wrong} · Podiel zhody {v.share===null?"—":v.share+" %"}</p>
            {v.issues.map(([label,n])=><p key={label}>{label} · {n}×</p>)}
          </section>)}
        </details>
        <AdminDogVoiceLab breeds={options} includeBody />
      </div>
    </AdminShell>
  );
}
