import { useState } from "react";
import {
  profile,
  initial,
  type Profile,
  type Program,
  findPrograms,
  today,
  normalize,
} from "../../lib/trainer/model";
import { safety, suggestions, ready } from "../../lib/trainer/engine";
import { Support } from "./guide";
import s from "./trainer.module.css";
export function Setup({
  items,
  breeds,
  existing,
  goal,
  save,
}: {
  items: Program[];
  breeds: string[];
  existing?: Profile;
  goal: string;
  save: (p: Profile) => void;
}) {
  const [p, set] = useState<Profile>(
    () => existing ?? { ...initial(), goals: items.some((a) => a.slug === goal) ? [goal] : [] },
  );
  const [step, page] = useState(0),
    [error, show] = useState("");
  const [category, filterCategory] = useState("Všetky"),
    [query, filterQuery] = useState("");
  const change = (v: Partial<Profile>) => {
    set({ ...p, ...v });
    show("");
  };
  const select = (key: keyof Profile, title: string, values: string[]) => (
    <label>
      {title}
      <select aria-label={title} value={String(p[key])} onChange={(e) => change({ [key]: e.target.value })}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  const risk = safety(p);
  const recommended = suggestions(p);
  const possible = ready(p, items);
  const matches = p.problem.trim() ? findPrograms(items, p.problem).slice(0, 3) : [];
  const queryWords = normalize(query).split(" ").filter(Boolean);
  const visible = items.filter((a) => {
    const haystack = normalize(`${a.title} ${a.terms} ${a.category}`);
    return (category === "Všetky" || a.category === category) && queryWords.every((word) => haystack.includes(word));
  });
  return (
    <section id="nastavenie">
      <small>Vlastný plán • {step + 1} z 3</small>
      <h2>{["S kým cvičíš?", "Čo chcete zvládnuť?", "Váš tréningový rytmus"][step]}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (risk) return;
          if (step === 1 && !possible.length) {
            show("Vyber aspoň jeden vhodný cieľ.");
            return;
          }
          if (step < 2) {
            page(step + 1);
            return;
          }
          const result = profile.safeParse({ ...p, goals: possible.map((x) => x.slug) });
          if (!result.success) return show("Skontroluj údaje v profile psa.");
          save(result.data);
        }}
      >
        {step === 0 && (
          <>
            <div className={s.grid}>
              <label>
                Meno psa
                <input
                  required
                  maxLength={50}
                  value={p.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <label>
                Plemeno
                <input
                  list="plemena-trener"
                  required
                  maxLength={100}
                  value={p.breed}
                  onChange={(e) => change({ breed: e.target.value })}
                />
                <datalist id="plemena-trener">
                  {["Kríženec", "Labradorský retriever", ...breeds].map((b, i) => (
                    <option key={i} value={b} />
                  ))}
                </datalist>
              </label>
              <label>
                Vek v mesiacoch
                <input
                  type="number"
                  required
                  min={2}
                  max={300}
                  value={p.months || ""}
                  onChange={(e) => change({ months: +e.target.value })}
                />
              </label>
              {select("line", "Línia", ["neviem", "pracovná", "výstavná"])}
              {select("health", "Zdravie", [
                "neposúdené",
                "bez obmedzení",
                "bolesť alebo choroba",
                "po zákroku alebo obmedzený pohyb",
              ])}
              {select("risk", "Správanie a bezpečnosť", [
                "neposúdené",
                "bez varovných prejavov",
                "agresia alebo stráženie",
                "výrazný strach",
                "panika pri samote",
              ])}
            </div>
            <p>
              Pri vrčaní, uhryznutí, únikových pokusoch alebo panike pri odchode najskôr vyhľadaj
              pomoc. Záznamy zostávajú v tomto prehliadači, kým ich sám neodošleš na účet.
            </p>
          </>
        )}
        {step === 1 && (
          <>
            <label>
              Čo sa deje?
              <input
                maxLength={240}
                placeholder="Pes ma vonku ignoruje"
                value={p.problem}
                onChange={(e) => change({ problem: e.target.value })}
              />
            </label>
            {!risk && (
              <>
                <p>Vyber aj viac cieľov. Hviezdička označuje tip podľa profilu a problému.</p>
                <div className={s.grid}>
                  <label>
                    Vyhľadaj tréning
                    <input type="search" value={query} onChange={(e) => filterQuery(e.target.value)} placeholder="Napr. píšťalka" />
                  </label>
                  <label>
                    Kategória tréningu
                    <select aria-label="Kategória tréningu" value={category} onChange={(e) => filterCategory(e.target.value)}>
                      {["Všetky", ...new Set(items.map((item) => item.category))].map((name) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                </div>
                <p aria-live="polite">Vybrané ciele: {p.goals.length} / 30 • zobrazené: {visible.length}</p>
                {p.goals.length > 0 && <div className={s.pills} aria-label="Vybrané ciele">
                  {items.filter((a) => p.goals.includes(a.slug)).map((a) => (
                    <button type="button" key={a.slug} onClick={() => change({ goals: p.goals.filter((key) => key !== a.slug) })}>Odobrať: {a.title}</button>
                  ))}
                </div>}
                <div className={s.pills}>
                  {visible.map((a) => (
                    <button
                      type="button"
                      disabled={p.months < a.minMonths || (p.goals.length >= 30 && !p.goals.includes(a.slug))}
                      key={a.slug}
                      aria-pressed={p.goals.includes(a.slug)}
                      onClick={() =>
                        change({
                          goals: p.goals.includes(a.slug)
                            ? p.goals.filter((k) => k !== a.slug)
                            : [...p.goals, a.slug],
                        })
                      }
                    >
                      {recommended.includes(a.slug) || matches.includes(a) ? "★ " : ""}
                      {a.title}
                      {p.months < a.minMonths ? " od " + a.minMonths + " mes." : ""}
                    </button>
                  ))}
                </div>
                {!visible.length && <p>Žiadny tréning nezodpovedá vyhľadávaniu.</p>}
                {possible.map((a) => (
                  <label key={a.slug}>
                    {a.question}
                    <select
                      aria-label={a.question}
                      value={p.baseline[a.slug] ?? "ešte nie"}
                      onChange={(e) =>
                        change({
                          baseline: {
                            ...p.baseline,
                            [a.slug]: e.target.value as Profile["baseline"][string],
                          },
                        })
                      }
                    >
                      <option>ešte nie</option>
                      <option>zvláda doma</option>
                      <option>aj vonku</option>
                    </select>
                  </label>
                ))}
                {possible.some((a) => a.slug === "samota") && (
                  <aside>
                    Pri zavýjaní, výraznom slinení alebo poškodzovaní dverí sa vráť k bezpečnostnému
                    posúdeniu. Nenechávaj psa osamote na skúšku.
                  </aside>
                )}
              </>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <div className={s.grid}>
              {select("skill", "Výcvik psa", ["začína", "pozná základy", "pokročilý"])}
              {select("owner", "Moje skúsenosti", ["začínam", "mám skúsenosti"])}
              {select("nature", "Povaha", ["pokojný", "citlivý", "temperamentný"])}
              {select("reward", "Najlepšia odmena", ["maškrta", "hračka", "pochvala", "čuchanie"])}
              {select("place", "Prostredie", ["doma", "v záhrade", "vonku medzi ľuďmi"])}
              <label>
                Začiatok
                <input
                  type="date"
                  required
                  min="2020-01-01"
                  max="2099-12-31"
                  value={p.start}
                  onChange={(e) => change({ start: e.target.value })}
                />
              </label>
              <label>
                Počet dní
                <select
                  aria-label="Počet dní"
                  value={p.days}
                  onChange={(e) => change({ days: Number(e.target.value) as Profile["days"] })}
                >
                  {[7, 14, 30].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Denný limit v minútach
                <input
                  type="number"
                  min={1}
                  max={90}
                  required
                  value={p.minutes || ""}
                  onChange={(e) => change({ minutes: +e.target.value })}
                />
              </label>
            </div>
            <div className={s.pills}>
              {[5, 10, 15, 20, 30].map((m) => (
                <button
                  type="button"
                  key={m}
                  aria-pressed={m === p.minutes}
                  onClick={() => change({ minutes: m })}
                >
                  {m} min
                </button>
              ))}
            </div>
            <p>
              Prvá priorita • {possible[0]?.title}. Dĺžka plánu nezaručuje zvládnutie cieľa.
              Nevyužitý čas patrí oddychu.
            </p>
            {existing && (
              <button type="button" onClick={() => change({ start: today() })}>
                Nové obdobie od dnes
              </button>
            )}
          </>
        )}
        {risk && !risk.startsWith("Pred tréningom") && <Support message={risk} />}
        <p role="status">{error || risk}</p>
        <div className={s.pills}>
          {step > 0 && (
            <button type="button" onClick={() => page(step - 1)}>
              Späť
            </button>
          )}
          <button disabled={!!risk} className={s.primary}>
            {step < 2 ? "Pokračovať" : existing ? "Uložiť plán" : "Vytvoriť plán"}
          </button>
        </div>
      </form>
    </section>
  );
}
