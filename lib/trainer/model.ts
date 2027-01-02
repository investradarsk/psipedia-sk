import { z } from "zod";
export const key = z.string().regex(/^[a-z][a-z0-9-]{1,63}$/);
const short = z.string().trim().min(1).max(120);
const copy = z.string().trim().min(8).max(1200);
export const source = z
  .url({ protocol: /^https$/ })
  .max(500)
  .refine((link) => {
    try {
      const u = new URL(link);
      return !u.username && !u.password && !!u.hostname;
    } catch {
      return false;
    }
  });
export const lesson = z
  .object({ name: short, steps: z.array(copy).min(2).max(10), success: copy })
  .strict();
export const program = z
  .object({
    slug: key,
    title: short,
    category: short,
    terms: short,
    goal: copy,
    kit: short,
    minutes: z.int().min(1).max(5),
    frequency: z.int().min(1).max(3),
    rank: z.int().min(0).max(9999),
    minMonths: z.int().min(2).max(240),
    minAttempts: z.int().min(1).max(5),
    successPercent: z.int().min(75).max(100),
    repeatDays: z.int().min(2).max(5),
    difficulty: z.int().min(1).max(3),
    tip: copy,
    mistake: copy,
    stop: copy,
    question: short,
    article: short,
    media: z.string().regex(/^\/images\/[a-zA-Z0-9_-]+\.(webp|jpg|png|mp4)$/),
    sources: z.array(source).min(1).max(12),
    lessons: z.array(lesson).min(3).max(30),
  })
  .strict()
  .refine(
    (p) => new Set(p.lessons.map((l) => l.name.trim().toLowerCase())).size === p.lessons.length,
    "Duplicitný cvik",
  );
export type Program = z.infer<typeof program>;
const day = z.iso.date();
const score = z.enum(["slabé", "dobré", "výborné"]);
export const entry = z
  .object({
    date: day,
    goal: key,
    level: z.int().min(0).max(29),
    exercise: short,
    hits: z.int().min(0),
    tries: z.int().min(0).max(100),
    focus: score,
    mood: z.enum(["uvoľnený", "unavený", "v strese", "bolesť"]),
    effort: z.enum(["ľahké", "primerané", "ťažké"]),
    note: z.string().max(600),
    busy: z.boolean(),
  })
  .strict()
  .refine((v) => v.hits <= v.tries && (v.tries > 0 || v.mood !== "uvoľnený"));
export type Entry = z.infer<typeof entry>;
export const profile = z
  .object({
    name: short,
    breed: short,
    months: z.int().min(2).max(300),
    line: z.enum(["neviem", "pracovná", "výstavná"]),
    skill: z.enum(["začína", "pozná základy", "pokročilý"]),
    nature: z.enum(["pokojný", "citlivý", "temperamentný"]),
    reward: z.enum(["maškrta", "hračka", "pochvala", "čuchanie"]),
    place: z.enum(["doma", "v záhrade", "vonku medzi ľuďmi"]),
    owner: z.enum(["začínam", "mám skúsenosti"]),
    health: z.enum([
      "neposúdené",
      "bez obmedzení",
      "bolesť alebo choroba",
      "po zákroku alebo obmedzený pohyb",
    ]),
    risk: z.enum([
      "neposúdené",
      "bez varovných prejavov",
      "agresia alebo stráženie",
      "výrazný strach",
      "panika pri samote",
    ]),
    problem: z.string().max(240),
    goals: z
      .array(key)
      .min(1)
      .max(30)
      .refine((a) => new Set(a).size === a.length),
    baseline: z.record(key, z.enum(["ešte nie", "zvláda doma", "aj vonku"])),
    minutes: z.int().min(1).max(90),
    days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
    start: day.refine((v) => v >= "2020-01-01" && v <= "2099-12-31"),
  })
  .strict();
export type Profile = z.infer<typeof profile>;
export const dog = z
  .object({
    id: z.uuid(),
    reviewed: z.int().min(0),
    profile,
    log: z.array(entry).max(2500),
    calendar: z.record(day, key),
    breaks: z.array(day).max(366),
  })
  .strict()
  .refine((d) => d.reviewed <= d.log.length);
export type Dog = z.infer<typeof dog>;
export const pack = z
  .array(dog)
  .max(20)
  .refine((a) => new Set(a.map((d) => d.id)).size === a.length);
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(now);
export function plus(date: string, n: number) {
  return new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
}
export const initial = (): Profile => ({
  name: "",
  breed: "Kríženec",
  months: 12,
  line: "neviem",
  skill: "začína",
  nature: "pokojný",
  reward: "maškrta",
  place: "doma",
  owner: "začínam",
  health: "neposúdené",
  risk: "neposúdené",
  problem: "",
  goals: [],
  baseline: {},
  minutes: 10,
  days: 7,
  start: today(),
});
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export function warning(input: string) {
  const s = normalize(input);
  if (
    /kriva|krivanie|zvrac|vracia potravu|bolest|boli |kasel|kasle|teplot|horuck|bezvedom|nechodi|nepostavi|nadut|nafuk|krv v|uraz|zlomen|opuch|krc[e o]|nechuten|vyrazk|svrb|parazit|po zakroku|hnisa|siti[e a]|sitou|ochorel|veterinar|bolava|bolavy|nechce chodit|unaveny|chory|priznak|dusnost|nejedol|nepije|prehlto|nezer|nechce jest|nechce pit|hna[c k]|dus[i e]|krvac|zran|operac|nevl[a]dz|apatick|dycha|chor[ey]|ran[au] |prehlto|otrav|zachvat|ochrn|labk.*bol/.test(
      s,
    )
  )
    return "Tréning odlož a kontaktuj veterinára. Pri ťažkostiach s dýchaním, otrave alebo vážnom úraze volaj pohotovosť ihneď.";
  if (
    /agres|vyje|zavija|vrci|vrca|hryzie ma do krvi|bojazliv|reaktiv|zautoc|kusol|hryzie dieta|hryzie navstev|seba zran|sebaposkod|znasa samotu zle|nezvlada samotu|pohry|uhryz|hryzie (det|ludi|do krvi)|utoci|napada|vybieha po|strazi|panik|separac|uzkost|trasie|boji|strach|sam.*(zav[y i]|nic[i a]|steka)|zuri/.test(
      s,
    )
  )
    return "Preruš situáciu, bezpečne zväčši odstup a nevyvolávaj reakciu znova. Obráť sa na veterinára a kvalifikovaného odborníka na správanie.";
  return "";
}
export function findPrograms(list: Program[], query: string) {
  if (warning(query)) return [];
  const tokens = normalize(query)
    .split(" ")
    .filter(
      (t) =>
        t.length > 2 &&
        ![
          "pes",
          "moj",
          "ked",
          "pri",
          "ako",
          "vie",
          "neviem",
          "stale",
          "stenia",
          "steniatko",
          "doma",
          "chcem",
        ].includes(t),
    );
  return list
    .map((p) => {
      const words = normalize([p.title, p.terms, p.article].join(" ")).split(" ");
      return {
        p,
        score: tokens.reduce(
          (n, t) =>
            n +
            (words.some((w) => w === t)
              ? 3
              : words.some((w) => w.startsWith(t.slice(0, 5)))
                ? 1
                : 0),
          0,
        ),
      };
    })
    .filter((x) => !tokens.length || x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.rank - b.p.rank)
    .map((x) => x.p);
}
