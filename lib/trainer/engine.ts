import {
  findPrograms,
  normalize,
  plus,
  warning,
  type Dog,
  type Entry,
  type Profile,
  type Program,
} from "./model.ts";
export function safety(p: Profile) {
  if (p.health === "neposúdené" || p.risk === "neposúdené")
    return "Pred tréningom vyber zdravotný stav aj prípadné riziká.";
  if (p.health !== "bez obmedzení")
    return "Plán pozastav. O vhodnom pohybe a návrate k tréningu rozhodne veterinár.";
  if (p.risk !== "bez varovných prejavov") return warning("panika");
  return warning(p.problem);
}
export function ready(p: Profile, list: Program[]) {
  const match = p.problem.trim() ? findPrograms(list, p.problem)[0]?.slug : "";
  const suggested = suggestions(p);
  const priority = (a: Program) =>
    (suggested.includes(a.slug) ? -0.5 : 0) +
    (a.slug === match ? -20 : 0) +
    (["privolanie", "nechaj", "pusti"].includes(a.slug) ? -5 : 0) +
    a.difficulty +
    p.goals.indexOf(a.slug) / 100;
  return list
    .filter((a) => p.goals.includes(a.slug) && a.minMonths <= p.months)
    .sort((a, b) => priority(a) - priority(b));
}
export function suggestions(p: Profile) {
  return p.line === "pracovná" && normalize(p.breed).includes("labrador")
    ? ["privolanie", "aport", "odlozenie", "nosework", "miesto"]
    : p.line === "výstavná"
      ? ["vystavy", "hygiena", "miesto"]
      : p.months < 6
        ? ["cistotnost", "socializacia", "hryzenie"]
        : ["pozornost", "vodzka", "miesto"];
}
export function response(e: Entry, p?: Program) {
  if (e.mood !== "uvoľnený") return "pauza";
  if (e.busy || e.hits / e.tries < 0.6 || e.focus === "slabé" || e.effort === "ťažké")
    return "uľahčiť";
  if (
    e.tries >= (p?.minAttempts ?? 3) &&
    e.hits * 100 >= e.tries * (p?.successPercent ?? 80) &&
    e.focus === "výborné"
  )
    return "úspech";
  return "opakovať";
}
export function progress(d: Dog, p: Program) {
  const base = d.profile.baseline[p.slug];
  let level =
    base &&
    base !== "ešte nie" &&
    d.profile.skill !== "začína" &&
    d.profile.owner !== "začínam" &&
    d.profile.months >= 6 &&
    d.profile.nature !== "citlivý" &&
    p.difficulty < 3
      ? 1
      : 0;
  let streak = 0,
    done = false,
    lastDay = "",
    advice = "Začni v pokoji. Sleduj reč tela.";
  let lighter = false;
  for (const e of d.log.filter((e) => e.goal === p.slug)) {
    if (p.lessons[e.level]?.name !== e.exercise) {
      level = 0;
      done = false;
      streak = 0;
      continue;
    }
    level = e.level;
    const r = response(e, p);
    if (r !== "úspech" || level < p.lessons.length - 1) done = false;
    lighter = r === "uľahčiť" || r === "pauza";
    if (r === "úspech") {
      if (done) {
        advice = "Cieľ splnený. Ďalšie opakovanie nie je potrebné.";
        continue;
      }
      if (lastDay !== e.date) streak++;
      lastDay = e.date;
      advice = "Zopakuj rovnaký krok ešte v iný deň.";
      if (streak >= p.repeatDays) {
        done = level === p.lessons.length - 1;
        if (!done) level++;
        advice = done
          ? "Cieľ splnený. Občas ho pripomeň v známom prostredí."
          : "Ďalší krok. Zmeň iba jednu podmienku.";
        streak = 0;
      }
    } else {
      streak = 0;
      if (lighter) level = Math.max(0, level - 1);
      advice =
        r === "pauza"
          ? "Dnes už necvič. Pokračuj až po zotavení."
          : lighter
            ? "Vráť sa k ľahšej verzii bez rušenia. Skráť sériu."
            : "Zopakuj krok v rovnakých podmienkach.";
    }
  }
  return { level, advice, lighter, done };
}
export function hold(d: Dog, date: string) {
  const last = d.reviewed === d.log.length ? undefined : d.log.at(-1);
  return (
    safety(d.profile) ||
    (last?.mood === "bolesť"
      ? "Pri bolesti ukonči tréning. Po veterinárnom posúdení obnov plán v profile."
      : last?.mood === "v strese"
        ? "Tréning pozastavený. Po upokojení znovu posúď riziká v profile."
        : last?.mood === "unavený" && last.date === date
          ? "Dnes už len oddych."
          : "")
  );
}
export function plan(d: Dog, list: Program[]) {
  const p = d.profile,
    pool = ready(p, list);
  const gentle = p.months < 6 || p.months >= 96 || p.nature === "citlivý";
  const start = p.start;
  const recent = d.log.at(-1);
  const states = new Map(pool.map((item) => [item.slug, progress(d, item)]));
  const retry =
    recent &&
    response(
      recent,
      pool.find((a) => a.slug === recent.goal),
    ) !== "úspech"
      ? recent.goal
      : "";
  return Array.from({ length: p.days }, (_, index) => {
    const date = plus(start, index);
    const light = index % 4 === 3;
    const completed = d.log.filter((l) => l.date === date);
    const custom = d.calendar[date];
    const first = custom || (recent && plus(recent.date, 1) === date ? retry : "");
    const offset =
      (Math.floor(index / 2) *
        (gentle || p.minutes < 10 ? 1 : Math.min(3, Math.floor(p.minutes / 5)))) %
      Math.max(1, pool.length);
    const ordered = [...pool.slice(offset), ...pool.slice(0, offset)].sort(
      (a, b) => Number(b.slug === first) - Number(a.slug === first),
    );
    const blocked = hold(d, date);
    const rest = d.breaks.includes(date) || (!custom && index % 7 === 6);
    const slots =
      rest || blocked
        ? []
        : ordered
            .slice(
              0,
              light || gentle || p.minutes < 10 ? 1 : Math.min(3, Math.floor(p.minutes / 5)),
            )
            .map((item) => {
              const state = states.get(item.slug)!;
              const busy = p.place === "vonku medzi ľuďmi" && state.level < 2;
              const easy =
                light ||
                state.lighter ||
                gentle ||
                p.nature === "temperamentný" ||
                busy ||
                (item.difficulty === 3 && p.skill !== "pokročilý");
              const minutes = Math.min(
                Math.max(1, Math.floor(p.minutes / Math.min(3, ordered.length)) - 1),
                easy ? 1 : item.minutes,
              );
              const rounds =
                easy || p.owner === "začínam"
                  ? 1
                  : Math.min(
                      item.frequency,
                      Math.max(
                        1,
                        Math.floor(p.minutes / (Math.min(3, pool.length) * (minutes + 1))),
                      ),
                    );
              const where =
                state.level === 0 ||
                easy ||
                ["auto", "dvere", "samota", "hygiena", "cistotnost"].includes(item.slug)
                  ? "Pokojné miesto podľa postupu"
                  : (index % 2 && state.level > 0 ? "Iný pokojný kút • " : "Známe prostredie • ") +
                    p.place;
              return {
                item,
                ...state,
                minutes,
                rounds,
                where,
                checked: completed.some((e) => e.goal === item.slug),
                completedRounds: completed.filter((e) => e.goal === item.slug).length,
              };
            });
    return { date, rest, light, slots, blocked, completed };
  });
}
