import { useState } from "react";
import { today, plus, type Dog, type Program } from "../../lib/trainer/model";
import { progress, ready } from "../../lib/trainer/engine";
import s from "./trainer.module.css";
function reminder(weekly: boolean, time: string, start: string, days: number) {
  if (!time) return;
  const id = crypto.randomUUID();
  const date = plus(start, weekly ? 6 : 0).replaceAll("-", "") + "T" + time.replace(":", "") + "00";
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Psipedia//Trener//SK",
    "BEGIN:VEVENT",
    "UID:" + id + "@psipedia.sk",
    "DTSTAMP:" + new Date().toISOString().replace(/[-:]|\.\d{3}/g, ""),
    "DTSTART:" + date,
    "DURATION:PT10M",
    "RRULE:FREQ=" +
      (weekly ? "WEEKLY" : "DAILY") +
      ";COUNT=" +
      (weekly ? Math.floor(days / 7) : days),
    "SUMMARY:" + (weekly ? "Týždenný prehľad tréningu" : "Denný plán so psom"),
    "URL:https://psipedia.sk/trener",
    "BEGIN:VALARM",
    "TRIGGER:PT0S",
    "ACTION:DISPLAY",
    "DESCRIPTION:Psipedia",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
  a.download = "psipedia-" + (weekly ? "tyzden" : "den") + ".ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
export function Diary({ dog, items }: { dog: Dog; items: Program[] }) {
  const [time, set] = useState("17:00");
  const days = Array.from({ length: 7 }, (_, i) => plus(today(), i - 6));
  const week = dog.log.filter((e) => days.includes(e.date));
  const hits = week.reduce((n, e) => n + e.hits, 0),
    total = week.reduce((n, e) => n + e.tries, 0);
  const done = ready(dog.profile, items).filter((p) => progress(dog, p).done);
  return (
    <section>
      <small>Posledných 7 dní</small>
      <h2>Tréningový denník</h2>
      <p>
        {week.length} záznamov • {hits} z {total} pokusov{" "}
        {total ? "• " + Math.round((hits / total) * 100) + " %" : ""}
      </p>
      <div className={s.chart}>
        {days.map((day) => {
          const log = week.filter((e) => e.date === day);
          const attempts = log.reduce((n, e) => n + e.tries, 0);
          const rate = attempts
            ? Math.round((log.reduce((n, e) => n + e.hits, 0) / attempts) * 100)
            : null;
          return (
            <div key={day}>
              {rate === null ? "–" : rate + "%"}
              <div style={{ height: (rate ?? 0) + 2 }} />
              {day.slice(-2)}.
            </div>
          );
        })}
      </div>
      <p>Splnené ciele • {done.map((x) => x.title).join(", ") || "zatiaľ žiadne"}</p>
      <details>
        <summary>Všetky záznamy ({dog.log.length})</summary>
        {dog.log
          .slice()
          .reverse()
          .map((e, i) => (
            <p key={i}>
              <b>
                {e.date} • {e.exercise}
              </b>
              <br />
              {e.hits}/{e.tries} · {e.effort} · {e.focus} sústredenie · {e.mood}{" "}
              {e.busy ? "· rušenie" : ""}
              <br />
              {e.note}
            </p>
          ))}
      </details>
      <details>
        <summary>Dobrovoľné pripomienky</summary>
        <p>
          Stiahni a potvrď import do svojho kalendára. Upozornenia spravuješ aj rušíš v kalendári.
          Súbor neobsahuje profil ani poznámky.
        </p>
        <label>
          Čas na zariadení
          <input type="time" value={time} onChange={(e) => set(e.target.value)} />
        </label>
        <div className={s.pills}>
          {[false, true].map((w) => (
            <button
              key={String(w)}
              onClick={() => reminder(w, time, dog.profile.start, dog.profile.days)}
            >
              {w ? "Týždenné zhrnutie" : "Denný tréning"} (.ics)
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
