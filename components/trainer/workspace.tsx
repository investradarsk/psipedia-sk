"use client";
import { z } from "zod";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  findPrograms,
  warning,
  today,
  pack,
  type Dog,
  type Program,
  type Profile,
  type Entry,
} from "../../lib/trainer/model";
import { plan, ready, progress } from "../../lib/trainer/engine";
import { Setup } from "./setup";
import { Guide, Support } from "./guide";
import { Session, LessonLink } from "./session";
import { Diary } from "./diary";
import s from "./trainer.module.css";
const localKey = "psipedia.trener.v1";
function format(date: string) {
  return date.slice(5).split("-").reverse().join(". ") + ".";
}
function Finder({
  items,
  choose,
  preview,
}: {
  items: Program[];
  choose: (slug: string) => void;
  preview: boolean;
}) {
  const [q, set] = useState(""),
    [category, filter] = useState("Všetky"),
    [open, show] = useState("");
  const results = findPrograms(items, q).filter(
    (p) => category === "Všetky" || p.category === category,
  );
  return (
    <section id="programy">
      <h2>S čím potrebuješ pomôcť?</h2>
      <input
        aria-label="Hľadať problém"
        placeholder="Šteniatko mi hryzie ruky"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      <div className={s.pills}>
        {["Všetky", ...new Set(items.map((p) => p.category))].map((c) => (
          <button key={c} aria-pressed={c === category} onClick={() => filter(c)}>
            {c}
          </button>
        ))}
      </div>
      {warning(q) ? (
        <Support message={warning(q)} />
      ) : (
        <>
          <p>
            {results.length} programov ·{" "}
            <Link prefetch={false} href="/adresar/treneri">
              Nájsť trénera
            </Link>{" "}
            ·{" "}
            <Link prefetch={false} href="/clanky">
              Magazín
            </Link>
          </p>
          <div className={s.grid}>
            {results.map((p) => (
              <article key={p.slug}>
                <small>
                  {p.category} • {p.minutes} min
                </small>
                <h3>
                  {preview ? (
                    p.title
                  ) : (
                    <Link prefetch={false} href={"/trener/" + p.slug}>
                      {p.title}
                    </Link>
                  )}
                </h3>
                <p>{p.goal}</p>
                <button onClick={() => choose(p.slug)}>Pridať do plánu</button>
                {preview ? (
                  <button onClick={() => show(p.slug)}>Náhľad</button>
                ) : (
                  <p>
                    <Link prefetch={false} href={"/clanky?hladat=" + encodeURIComponent(p.article)}>
                      Súvisiace čítanie
                    </Link>
                  </p>
                )}
              </article>
            ))}
          </div>
          {preview &&
            items.filter((a) => a.slug === open).map((a) => <Guide key={a.slug} item={a} />)}
        </>
      )}
    </section>
  );
}
function Sync({ dogs, replace }: { dogs: Dog[]; replace: (v: Dog[]) => void }) {
  const [rev, revision] = useState<string | null | undefined>(),
    [busy, lock] = useState(false),
    [msg, notify] = useState("");
  async function run(action: string) {
    if (action === "delete" && !confirm("Vymazať všetky tréningové údaje z účtu?")) return;
    if (
      action === "save" &&
      !confirm(
        "Odoslať všetky miestne profily vrátane zdravia a poznámok do účtu Partner a nahradiť jeho kópiu?",
      )
    )
      return;
    lock(true);
    try {
      const r = await fetch("/api/trener", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          revision: action === "read" ? undefined : rev,
          dogs: action === "save" ? dogs : undefined,
        }),
      });
      const raw: unknown = await r.json();
      if (!r.ok) {
        notify(z.object({ error: z.string() }).parse(raw).error);
        return;
      }
      const data = z.object({ revision: z.uuid().nullable(), dogs: pack.optional() }).parse(raw);
      revision(data.revision);
      if (
        action === "read" &&
        data.revision &&
        confirm(
          "Nahradiť miestne údaje kópiou z účtu? Zrušením ponecháš toto zariadenie bez zmeny.",
        )
      )
        replace(pack.parse(data.dogs));
      notify(
        action === "read"
          ? data.revision
            ? "Kópia na účte je dostupná."
            : "Na účte nie je kópia."
          : action === "save"
            ? "Uložené na účte."
            : "Kópia na účte bola vymazaná.",
      );
    } catch {
      notify("Prenos sa nepodaril. Skontroluj pripojenie.");
    } finally {
      lock(false);
    }
  }
  return (
    <details>
      <summary>Prenos medzi zariadeniami cez účet Partner</summary>
      <p>
        Manuálna synchronizácia. Najprv skontroluj účet. Pred prenosom sa prihlás na rovnaký účet na
        oboch zariadeniach. Zmazanie lokálnych údajov neodstráni kópiu na účte.
      </p>
      <div className={s.pills}>
        <button disabled={busy} onClick={() => run("read")}>
          Skontrolovať a načítať
        </button>
        <button disabled={busy || rev === undefined || !dogs.length} onClick={() => run("save")}>
          Uložiť na účet
        </button>
        <button disabled={busy || !rev} onClick={() => run("delete")}>
          Vymazať z účtu
        </button>
      </div>
      <p role="status">{msg}</p>
    </details>
  );
}
export function Workspace({
  items,
  breeds,
  preview = false,
}: {
  items: Program[];
  breeds: { name: string; href: string }[];
  preview?: boolean;
}) {
  const [dogs, setDogs] = useState<Dog[]>([]),
    [index, pick] = useState(0),
    [mode, view] = useState("loading"),
    [goal, select] = useState(""),
    [date, setDate] = useState(today()),
    [running, run] = useState(""),
    [notice, tell] = useState(""),
    [storage, alert] = useState("");
  const dog = dogs[index];
  const key = preview ? localKey + ".preview" : localKey;
  useEffect(() => {
    const load = window.setTimeout(() => {
      let saved: Dog[] = [];
      try {
        saved = pack.parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
        setDogs(saved);
      } catch {
        alert("Dáta sa nedajú bezpečne načítať. Pred ďalším ukladaním skontroluj úložisko.");
        view("error");
        return;
      }
      const params = new URLSearchParams(location.search);
      const requested = params.get("ciel") ?? "";
      select(requested);
      view(saved.length && !requested ? "plan" : saved.length ? "edit" : "new");
    }, 0);
    let previous = today();
    const timer = setInterval(() => {
      const now = today();
      if (now !== previous) {
        const prior = previous;
        setDate((d) => (d === prior ? now : d));
        previous = now;
      }
    }, 30000);
    return () => {
      clearInterval(timer);
      clearTimeout(load);
    };
  }, [key]);
  function replace(next: Dog[], active = 0) {
    const valid = pack.safeParse(next);
    if (!valid.success) {
      alert("Údaje nemožno uložiť. Skontroluj profil a limity denníka.");
      return;
    }
    try {
      if (next.length) localStorage.setItem(key, JSON.stringify(valid.data));
      else localStorage.removeItem(key);
      alert("");
    } catch {
      alert("Úložisko je plné alebo vypnuté. Zmeny zostávajú iba v otvorenej karte.");
    }
    setDogs(valid.data);
    pick(active);
    view(next.length ? "plan" : "new");
    run("");
    select("");
  }
  function update(value: Dog) {
    replace(
      dogs.map((d, i) => (i === index ? value : d)),
      index,
    );
  }
  function save(p: Profile) {
    if (
      mode === "edit" &&
      dog.reviewed < dog.log.length &&
      ["bolesť", "v strese"].includes(dog.log.at(-1)?.mood ?? "") &&
      !confirm("Je pes už v poriadku a pri bolesti veterinár súhlasil s návratom k aktivite?")
    )
      return;
    if (mode === "new")
      replace(
        [
          ...dogs,
          { profile: p, id: crypto.randomUUID(), reviewed: 0, log: [], breaks: [], calendar: {} },
        ],
        dogs.length,
      );
    else
      update({
        ...dog,
        profile: p,
        reviewed: dog.log.length,
        calendar: dog.profile.start === p.start ? dog.calendar : {},
        breaks: dog.profile.start === p.start ? dog.breaks : [],
      });
    setDate(mode === "edit" && dog.profile.start === p.start ? today() : p.start);
    tell("");
  }
  function record(e: Entry) {
    const next = { ...dog, log: [...dog.log, e] };
    const item = items.find((a) => a.slug === e.goal)!;
    update(next);
    tell(progress(next, item).advice);
  }
  const rows = dog ? plan(dog, items) : [];
  const day = rows.find((x) => x.date === date) ?? rows[0];
  const active = day?.slots.find((x) => x.item.slug === running);
  const breed = breeds.find((b) => b.name === dog?.profile.breed);
  const existing =
    mode === "edit" && dog
      ? { ...dog.profile, goals: [...new Set([...dog.profile.goals, ...(goal ? [goal] : [])])] }
      : undefined;
  return (
    <div className={s.wrap}>
      <header>
        <small>Psipedia / {preview ? "Redakčný náhľad" : "Interaktívny tréner psa"}</small>
        <h1>
          {dog && mode === "plan" ? dog.profile.name + " • váš plán" : "Každý pes má svoje tempo"}
        </h1>
        <p>Krátke lekcie, čas na oddych a ďalší krok podľa toho, čo sa vám podarilo.</p>
        <Link prefetch={false} href="#programy">
          Prejsť na programy ↓
        </Link>
      </header>
      {storage && <aside role="alert">{storage}</aside>}
      {mode === "error" ? (
        <button
          onClick={() => {
            if (confirm("Zmazať nečitateľnú miestnu kópiu?")) replace([]);
          }}
        >
          Vymazať poškodenú kópiu
        </button>
      ) : mode === "loading" ? (
        <p>Načítavam plán…</p>
      ) : (
        <>
          {dogs.length > 0 && (
            <div className={s.pills}>
              {dogs.map((d, i) => (
                <button
                  key={d.id}
                  aria-pressed={mode === "plan" && index === i}
                  onClick={() => {
                    pick(i);
                    view("plan");
                    run("");
                    select("");
                    tell("");
                    setDate(today());
                  }}
                >
                  {d.profile.name}
                </button>
              ))}
              <button
                disabled={dogs.length >= 20}
                onClick={() => {
                  view("new");
                  select("");
                  run("");
                }}
              >
                + Ďalší pes
              </button>
            </div>
          )}
          {mode !== "plan" && items.length > 0 && (
            <Setup
              key={mode + index + goal}
              items={items}
              breeds={breeds.map((b) => b.name)}
              existing={existing}
              goal={goal}
              save={save}
            />
          )}
          {mode === "plan" && dog && day && (
            <>
              <div className={s.pills}>
                <button
                  onClick={() => {
                    view("edit");
                    run("");
                  }}
                >
                  Upraviť plán a zdravie
                </button>
                <button onClick={() => window.print()}>Tlačiť / PDF</button>
                <button
                  onClick={() => {
                    if (confirm("Odstrániť tento profil a celý jeho denník zo zariadenia?")) {
                      replace(dogs.filter((d) => d.id !== dog.id));
                      tell("");
                    }
                  }}
                >
                  Vymazať zo zariadenia
                </button>
              </div>
              {breed && (
                <Link prefetch={false} href={breed.href}>
                  {breed.name} v atlase
                </Link>
              )}
              {notice && <aside role="status">{notice}</aside>}
              {!ready(dog.profile, items).length && (
                <aside>Vybrané programy nie sú dostupné. Uprav ciele.</aside>
              )}
              {!rows.some((d) => d.date === today()) && (
                <p>Dnes je mimo plánu. Začiatok môžeš zmeniť v úprave plánu.</p>
              )}
              {active && day.date === today() ? (
                <Session slot={active} save={record} close={() => run("")} />
              ) : (
                <>
                  <section>
                    <small>
                      {day.date === today() ? "Dnes" : "Vybraný deň"} • {format(day.date)} • limit{" "}
                      {dog.profile.minutes} min
                    </small>
                    <h2>
                      {day.rest ? "Deň oddychu" : day.light ? "Ľahší deň" : "Spoločný tréning"}
                    </h2>
                    {day.blocked ? (
                      <Support message={day.blocked} />
                    ) : (
                      <>
                        {day.rest ? (
                          <p>Bez úloh. Nechaj psa oddychovať vlastným tempom.</p>
                        ) : (
                          <p>
                            Odmena • {dog.profile.reward}. Medzi sériami aspoň minúta voľna. Kratší
                            tréning úplne stačí.
                          </p>
                        )}
                        {day.slots.map(
                          ({
                            item,
                            level,
                            minutes,
                            rounds,
                            where,
                            checked,
                            completedRounds,
                            advice,
                            lighter,
                          }) => (
                            <article key={item.slug}>
                              <small>
                                {checked
                                  ? "✓ " + completedRounds + " z " + rounds + " sérií • "
                                  : ""}
                                {item.title} • {rounds} × {minutes} min
                              </small>
                              <h3>{item.lessons[level].name}</h3>
                              <p>
                                {where} · {advice}
                              </p>
                              {lighter && (
                                <p>Odmeň už náznak, skráť vzdialenosť a odstráň rušenie.</p>
                              )}
                              <p>{item.lessons[level].success}</p>
                              {day.date === today() && completedRounds < rounds && (
                                <button className={s.primary} onClick={() => run(item.slug)}>
                                  {checked ? "Ďalšia séria po pauze" : "Začať tréning"}
                                </button>
                              )}{" "}
                              {checked &&
                                day.date === today() &&
                                rows.some((r) => r.date > day.date && !r.rest) && (
                                  <button
                                    onClick={() => {
                                      const target = rows.find((r) => r.date > day.date && !r.rest);
                                      if (target) {
                                        update({
                                          ...dog,
                                          calendar: { ...dog.calendar, [target.date]: item.slug },
                                        });
                                        tell("Opakovanie v pláne na " + format(target.date));
                                      }
                                    }}
                                  >
                                    Zopakovať najbližší tréningový deň
                                  </button>
                                )}
                              {preview ? (
                                <details>
                                  <summary>Postup</summary>
                                  <Guide item={item} />
                                </details>
                              ) : (
                                <LessonLink p={item} />
                              )}
                            </article>
                          ),
                        )}
                        {day.date >= today() && (
                          <div className={s.pills}>
                            <button
                              onClick={() =>
                                update({
                                  ...dog,
                                  breaks: dog.breaks.includes(day.date)
                                    ? dog.breaks.filter((d) => d !== day.date)
                                    : [...dog.breaks, day.date],
                                  calendar: {
                                    ...dog.calendar,
                                    ...(day.rest && ready(dog.profile, items)[0]
                                      ? { [day.date]: ready(dog.profile, items)[0].slug }
                                      : {}),
                                  },
                                })
                              }
                            >
                              {day.rest ? "Obnoviť cvičenie" : "Dnes oddych"}
                            </button>
                            {!day.rest && day.slots.length > 0 && (
                              <label>
                                Presunúť hlavnú úlohu
                                <select
                                  value=""
                                  onChange={(e) => {
                                    if (!e.target.value) return;
                                    update({
                                      ...dog,
                                      calendar: {
                                        ...dog.calendar,
                                        [e.target.value]: day.slots[0].item.slug,
                                      },
                                      breaks: [
                                        ...dog.breaks.filter((d) => d !== e.target.value),
                                        day.date,
                                      ],
                                    });
                                    setDate(e.target.value);
                                  }}
                                >
                                  <option value="">Vyber deň</option>
                                  {rows
                                    .filter((x) => x.date >= today() && x.date !== day.date)
                                    .map((x) => (
                                      <option key={x.date} value={x.date}>
                                        {format(x.date)}
                                      </option>
                                    ))}
                                </select>
                              </label>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </section>
                  <section>
                    <h2>Kalendár</h2>
                    <p>
                      Ďalšie dni sú predbežné. Do ďalšieho kroku postupuj až pri výbornom sústredení
                      bez rušenia. Pri únave skonči skôr.
                    </p>
                    <div className={s.calendar}>
                      {rows.map((r) => (
                        <button
                          key={r.date}
                          aria-pressed={r === day}
                          onClick={() => setDate(r.date)}
                        >
                          <b>
                            {format(r.date)} {r.completed.length ? "✓" : ""}
                          </b>
                          <br />
                          {r.completed.length
                            ? r.completed.map((l) => l.exercise).join(", ")
                            : r.blocked
                              ? "Pauza"
                              : r.rest
                                ? "Oddych"
                                : r.slots
                                    .map(
                                      (x) => x.item.title + " · " + x.minutes * x.rounds + " min",
                                    )
                                    .join(", ")}
                        </button>
                      ))}
                    </div>
                  </section>
                  <Diary dog={dog} items={items} />
                </>
              )}
            </>
          )}
          {!preview && <Sync dogs={dogs} replace={replace} />}
        </>
      )}
      {items.length === 0 ? (
        <aside>
          Prvé programy čakajú na overenie. Zatiaľ si pozri{" "}
          <Link prefetch={false} href="/aktivity">
            Výcvik a aktivity
          </Link>
          .
        </aside>
      ) : (
        <Finder
          items={items}
          preview={preview}
          choose={(slug) => {
            select(slug);
            view(dog ? "edit" : "new");
            run("");
            window.scrollTo(0, 0);
          }}
        />
      )}
    </div>
  );
}
