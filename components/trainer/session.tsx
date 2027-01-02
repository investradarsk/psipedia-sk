import Link from "next/link";
import { useEffect, useState } from "react";
import { today, type Entry, type Program } from "../../lib/trainer/model";
import type { plan } from "../../lib/trainer/engine";
import s from "./trainer.module.css";
export function Clock({ duration, label }: { duration: number; label: string }) {
  const [end, start] = useState(0),
    [left, tick] = useState(duration);
  useEffect(() => {
    if (!end) return;
    const id = setInterval(() => {
      const n = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      tick(n);
      if (!n) start(0);
    }, 250);
    return () => clearInterval(id);
  }, [end]);
  return (
    <button
      onClick={() => {
        if (!left) {
          tick(duration);
          return;
        }
        start(end ? 0 : Date.now() + left * 1000);
      }}
    >
      {label + " · "}
      {!left
        ? "Čas vypršal • obnoviť"
        : (end ? "Pozastaviť" : "Spustiť") +
          " • " +
          Math.floor(left / 60) +
          ":" +
          String(left % 60).padStart(2, "0")}
    </button>
  );
}
export function Session({
  slot,
  save,
  close,
}: {
  slot: ReturnType<typeof plan>[number]["slots"][number];
  save: (e: Entry) => void;
  close: () => void;
}) {
  const { item, level, minutes } = slot;
  const l = item.lessons[level];
  const [tries, set] = useState<boolean[]>([]),
    [v, edit] = useState<Entry>({
      date: today(),
      goal: item.slug,
      level,
      exercise: l.name,
      hits: 0,
      tries: 1,
      focus: "dobré",
      mood: "uvoľnený",
      effort: "primerané",
      note: "",
      busy: false,
    });
  const count = tries.filter(Boolean).length;
  return (
    <section>
      <small>
        {item.title} • krok {level + 1}
      </small>
      <h2>{l.name}</h2>
      <p>{item.kit}</p>
      <p>
        Pre ďalší krok • {item.successPercent} % úspešnosť alebo viac. Minimum pokusov v hodnotení
        je {item.minAttempts}, počet úspešných dní je {item.repeatDays}. Nikdy nevynucuj ďalší
        pokus.
      </p>
      <aside>{item.stop}</aside>
      <ol>
        {l.steps.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ol>
      <p>
        <b>Za úspech počítaj</b> • {l.success}
      </p>
      <p>
        {item.tip} {item.mistake}
      </p>
      <div className={s.pills}>
        <Clock label="Cvik" duration={minutes * 60} />
        <Clock label="Pauza" duration={60} />
      </div>
      <p>Druhé hodiny sú na prestávku. Pred ďalšou sériou dopraj aspoň minútu oddychu.</p>
      <h3 aria-live="polite">
        {count} z {tries.length} úspešných
      </h3>
      <div className={s.pills}>
        <button
          className={s.primary}
          disabled={tries.length >= 100}
          onClick={() => set([...tries, true])}
        >
          ✓ Podarilo sa
        </button>
        <button disabled={tries.length >= 100} onClick={() => set([...tries, false])}>
          Nevyšlo
        </button>
        <button disabled={!tries.length} onClick={() => set(tries.slice(0, -1))}>
          Späť o pokus
        </button>
      </div>
      <div className={s.grid}>
        {(
          [
            ["effort", "Náročnosť", ["ľahké", "primerané", "ťažké"]],
            ["focus", "Sústredenie", ["slabé", "dobré", "výborné"]],
            ["mood", "Nálada psa", ["uvoľnený", "unavený", "v strese", "bolesť"]],
          ] as const
        ).map(([k, label, options]) => (
          <label key={k}>
            {label}
            <select aria-label={label} value={v[k]} onChange={(e) => edit({ ...v, [k]: e.target.value })}>
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          checked={v.busy}
          onChange={(e) => edit({ ...v, busy: e.target.checked })}
        />{" "}
        Rušivé podnety zasiahli do tréningu
      </label>
      <label>
        Poznámka
        <textarea
          maxLength={600}
          value={v.note}
          onChange={(e) => edit({ ...v, note: e.target.value })}
        />
      </label>
      {v.mood !== "uvoľnený" && (
        <aside>Ukonči tréning a dopraj pokoj. Pri bolesti kontaktuj veterinára.</aside>
      )}
      <div className={s.pills}>
        <button
          className={s.primary}
          disabled={!tries.length && v.mood === "uvoľnený"}
          onClick={() => save({ ...v, date: today(), hits: count, tries: tries.length })}
        >
          Uložiť tréning
        </button>
        <button onClick={close}>Zrušiť</button>
      </div>
    </section>
  );
}
export function LessonLink({ p }: { p: Program }) {
  return (
    <Link prefetch={false} href={"/trener/" + p.slug}>
      Postup a zdroje
    </Link>
  );
}
