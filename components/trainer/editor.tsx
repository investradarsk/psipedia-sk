"use client";
import { z } from "zod";
import { useState } from "react";
import { program, lesson, type Program } from "../../lib/trainer/model";
import type { RecordView, Proposal } from "../../lib/trainer/editorial";
import { Guide } from "./guide";
import { Workspace } from "./workspace";
import s from "./trainer.module.css";
const states: Record<string, string> = {
  draft: "Koncept",
  verified: "Odborne overené",
  approved: "Schválené",
  published: "Zverejnené",
  withdrawn: "Stiahnuté",
};
const fields = {
  slug: "Adresa bez diakritiky",
  title: "Názov",
  category: "Kategória",
  terms: "Výrazy vyhľadávania",
  article: "Téma článkov",
  goal: "Cieľ",
  kit: "Pomôcky",
  question: "Vstupná otázka",
  tip: "Rada",
  mistake: "Častá chyba",
  stop: "Bezpečnosť",
  media: "Fotografia alebo video v /images/",
  minutes: "Minúty na sériu (1 až 5)",
  frequency: "Série denne (1 až 3)",
  minMonths: "Minimálny vek v mesiacoch",
  difficulty: "Náročnosť (1 až 3)",
  minAttempts: "Pokusy na hodnotenie (1 až 5)",
  successPercent: "Úspešnosť v % (75 až 100)",
  repeatDays: "Počet úspešných dní (2 až 5)",
  rank: "Poradie",
};
type History = {
  revision: number;
  state: string;
  created: string;
  payload: string;
  evidence: string;
};
export function Editor({
  records,
  queue,
  available,
}: {
  records: RecordView[];
  queue: Proposal[];
  available: boolean;
}) {
  const [row, pick] = useState(records[0]),
    [p, set] = useState(row.content),
    [evidence, proof] = useState(""),
    [msg, tell] = useState(""),
    [busy, lock] = useState(false),
    [versions, history] = useState<History[]>([]),
    [demo, show] = useState(false);
  const validation = program.safeParse(p);
  function open(r: RecordView) {
    pick(r);
    set(r.content);
    proof("");
    history([]);
    tell("");
  }
  function duplicate(blank: boolean) {
    const content = { ...p, slug: "", title: blank ? "" : p.title + " – kópia" };
    if (blank) {
      for (const k of [
        "terms",
        "goal",
        "article",
        "question",
        "kit",
        "tip",
        "mistake",
        "stop",
      ] as const)
        content[k] = "";
      content.sources = [""];
      content.lessons = Array.from({ length: 3 }, () => ({
        name: "",
        steps: ["", ""],
        success: "",
      }));
    }
    open({ revision: 0, state: "draft", evidence: "", content });
  }
  async function request(data: object) {
    lock(true);
    try {
      const r = await fetch("/api/admin/trener", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await r.json();
      if (!r.ok) {
        tell(z.object({ error: z.string() }).parse(result).error);
        return;
      }
      if (Array.isArray(result)) {
        history(
          z
            .array(
              z.object({
                revision: z.int(),
                state: z.string(),
                created: z.string(),
                payload: z.string(),
                evidence: z.string(),
              }),
            )
            .parse(result),
        );
        if (!result.length) tell("Bez starších verzií.");
        return;
      }
      location.reload();
    } catch {
      tell("Spojenie zlyhalo. Pred opakovaním over verziu.");
    } finally {
      lock(false);
    }
  }
  function send(action: string) {
    if (
      action === "draft" &&
      row.content.slug === "" &&
      records.some((r) => r.content.slug === p.slug)
    ) {
      tell("Vyber novú jedinečnú adresu.");
      return;
    }
    if (action !== "draft" && !confirm("Potvrdiť zmenu stavu na „" + states[action] + "“?")) return;
    void request({ content: p, revision: row.revision, action, evidence });
  }
  const clean = JSON.stringify(row.content) === JSON.stringify(p);
  return (
    <div className={s.wrap}>
      {!available && (
        <aside>
          D1 ešte nemá pripravené tabuľky alebo je nedostupná. Náhľad funguje bez zápisu do D1.
        </aside>
      )}
      <button onClick={() => show(!demo)}>
        {demo ? "Späť do redakcie" : "Vyskúšať trénera s konceptmi"}
      </button>
      {demo ? (
        <Workspace items={records.map((r) => r.content)} breeds={[]} preview />
      ) : (
        <>
          <details>
            <summary>Denné návrhy ({queue.length})</summary>
            {queue.map((q) => {
              const parsed = JSON.parse(q.proposal);
              const l = lesson.parse(parsed.lesson);
              return (
                <article key={q.day}>
                  <b>
                    {q.day} • {q.slug} • {l.name}
                  </b>
                  <p>{l.steps.join(" ")}</p>
                  <p>{l.success}</p>
                  <p>{parsed.sources.join(" ")}</p>
                  <button
                    disabled={p.slug !== q.slug || p.lessons.some((x) => x.name === l.name)}
                    onClick={() => set({ ...p, lessons: [...p.lessons, l] })}
                  >
                    Pridať do otvoreného programu
                  </button>
                  <button
                    onClick={() => {
                      if (confirm("Uzavrieť návrh? Najskôr ulož prijaté úpravy."))
                        void request({ handled: q.day });
                    }}
                  >
                    Uzavrieť
                  </button>
                </article>
              );
            })}
          </details>
          <label>
            Program
            <select
              value={row.content.slug}
              onChange={(e) => {
                const next = records.find((r) => r.content.slug === e.target.value);
                if (next && (clean || confirm("Zahodiť neuložené zmeny?"))) open(next);
              }}
            >
              <option value="" disabled>
                Nový koncept
              </option>
              {records.map((r) => (
                <option key={r.content.slug} value={r.content.slug}>
                  {r.content.title} • {states[r.state]}
                </option>
              ))}
            </select>
          </label>
          <div className={s.pills}>
            <button onClick={() => duplicate(true)}>Nový program</button>
            <button onClick={() => duplicate(false)}>Kopírovať</button>
            <button disabled={!row.revision} onClick={() => request({ history: p.slug })}>
              História verzií
            </button>
          </div>
          {versions.map((v) => (
            <p key={v.revision}>
              v{v.revision} • {states[v.state]} • {v.created} {v.evidence}
              <button onClick={() => set(program.parse(JSON.parse(v.payload)))}>
                Načítať ako koncept
              </button>
            </p>
          ))}
          <h2>
            {states[row.state]} • v{row.revision}
          </h2>
          <p>{row.evidence}</p>
          <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
            <div className={s.grid}>
              {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
                <label key={k}>
                  {fields[k]}
                  <input
                    disabled={k === "slug" && !!row.content.slug}
                    type={typeof p[k] === "number" ? "number" : "text"}
                    value={p[k]}
                    onChange={(e) =>
                      set({
                        ...p,
                        [k]: typeof p[k] === "number" ? Number(e.target.value) : e.target.value,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <label>
              Odborné zdroje • jedna HTTPS adresa na riadok
              <textarea
                value={p.sources.join("\n")}
                onChange={(e) => set({ ...p, sources: e.target.value.split("\n") })}
              />
            </label>
            {p.lessons.map((l, i) => {
              const change = (v: Partial<typeof l>) =>
                set({ ...p, lessons: p.lessons.map((a, j) => (i === j ? { ...l, ...v } : a)) });
              return (
                <details key={i}>
                  <summary>
                    {i + 1}. {l.name || "Nový cvik"}
                  </summary>
                  <label>
                    Cvik
                    <input value={l.name} onChange={(e) => change({ name: e.target.value })} />
                  </label>
                  <label>
                    Postup • každý krok na samostatný riadok
                    <textarea
                      rows={5}
                      value={l.steps.join("\n")}
                      onChange={(e) => change({ steps: e.target.value.split("\n") })}
                    />
                  </label>
                  <label>
                    Kritérium úspechu
                    <textarea
                      value={l.success}
                      onChange={(e) => change({ success: e.target.value })}
                    />
                  </label>
                  <div className={s.pills}>
                    <button
                      disabled={!i}
                      onClick={() => {
                        const lessons = p.lessons.slice();
                        lessons.splice(i, 1);
                        lessons.splice(i - 1, 0, l);
                        set({ ...p, lessons });
                      }}
                    >
                      Vyššie
                    </button>
                    <button
                      onClick={() =>
                        set({ ...p, lessons: [...p.lessons, { ...l, name: l.name + " – kópia" }] })
                      }
                    >
                      Kopírovať cvik
                    </button>
                    <button
                      onClick={() => set({ ...p, lessons: p.lessons.filter((_, j) => j !== i) })}
                    >
                      Odstrániť
                    </button>
                  </div>
                </details>
              );
            })}
            <button
              onClick={() =>
                set({ ...p, lessons: [...p.lessons, { name: "", steps: ["", ""], success: "" }] })
              }
            >
              + Cvik
            </button>
            {!validation.success ? (
              <aside>
                Skontroluj údaje •{" "}
                {validation.error.issues.map((x) => x.path.join(" / ")).join(", ")}
              </aside>
            ) : (
              <details>
                <summary>Náhľad programu</summary>
                <Guide item={validation.data} />
              </details>
            )}
            {row.state === "draft" && row.revision > 0 && (
              <label>
                Záznam odborného overenia • kto, kvalifikácia, dátum a doklad
                <textarea value={evidence} onChange={(e) => proof(e.target.value)} />
              </label>
            )}
            <div className={s.pills}>
              <button disabled={!available || !validation.success} onClick={() => send("draft")}>
                Uložiť nový koncept
              </button>
              {row.revision > 0 && clean && available && (
                <>
                  {row.state === "draft" && (
                    <button disabled={evidence.trim().length < 15} onClick={() => send("verified")}>
                      Potvrdiť odborné overenie
                    </button>
                  )}
                  {row.state === "verified" && (
                    <button onClick={() => send("approved")}>Schváliť</button>
                  )}
                  {row.state === "approved" && (
                    <button onClick={() => send("published")}>Publikovať</button>
                  )}
                  <button onClick={() => send("withdrawn")}>Stiahnuť z webu</button>
                </>
              )}
            </div>
          </fieldset>
          <p role="status">{msg}</p>
        </>
      )}
    </div>
  );
}
