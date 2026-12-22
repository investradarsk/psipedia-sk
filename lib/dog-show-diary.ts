/** Local-only exhibition journal and indicative SKJ checklist (sources verified 22.12.2026).
 * The SKJ, not this calculator, confirms eligibility and awards championships.
 */
export const SHOW_DIARY_KEY = "psipedia-show-diary-v1";
export const SHOW_DIARY_HREF = "/podujatia/vystavny-dennik";
export const SHOW_DIARY_SOURCES = {
  junior: "https://skj.sk/sk/sampionaty/sampion-mladych/",
  adult: "https://skj.sk/sk/sampionaty/sampion-sr/",
  breeder: "https://skj.sk/sk/trieda-chovatelov-bred-by-exhibitor/",
  forms: "https://skj.sk/sk/skj-sekretariat/tlaciva/",
} as const;
export const SHOW_TYPES = {
  international: "Medzinárodná s udeľovaním CACIB", national: "Národná",
  allstate: "Celoštátna", club: "Klubová", special: "Špeciálna",
  other: "Oblastná, zahraničná alebo iná",
} as const;
export const SHOW_CLASSES = {
  baby: "Mladší dorast", puppy: "Dorast", junior: "Mladých", intermediate: "Stredná",
  open: "Otvorená", breeder: "Chovateľov", working: "Pracovná", champion: "Šampiónov",
  veteran: "Veteránov", honour: "Čestná", other: "Iná",
} as const;
export const SHOW_GRADES = ["VN1", "VN2", "VN3", "VN4", "V1", "V2", "V3", "V4", "V", "VD", "D", "DSt", "Diskvalifikovaný", "Nemožno posúdiť", "Bez známky"] as const;
export const SHOW_AWARDS = { none: "Bez čakateľstva", CAJC: "CAJC", CAC: "CAC", reserve: "Reserve CAC" } as const;
export type ShowType = keyof typeof SHOW_TYPES;
export type ShowClass = keyof typeof SHOW_CLASSES;
export type ShowGrade = typeof SHOW_GRADES[number];
export type ShowAward = keyof typeof SHOW_AWARDS;
export type ShowAssignment = "default" | "junior" | "other";
export type ShowDog = { id: string; name: string; birthDate: string; workingBreed: boolean; workingCertificate: boolean };
export type ShowResult = {
  id: string; dogId: string; date: string; show: string; judge: string; type: ShowType;
  showClass: ShowClass; grade: ShowGrade; award: ShowAward; skj: boolean;
  assignment: ShowAssignment; extraTitles: string; notes: string; eventHref: string;
};
export type ShowDiaryData = { dogs: ShowDog[]; results: ShowResult[] };
export const SHOW_DIARY_MAX_DOGS = 30;
export const SHOW_DIARY_MAX_RESULTS = 2000;
export const emptyShowDiary = (): ShowDiaryData => ({ dogs: [], results: [] });

export function dateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
export function validShowDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01" || value > "2099-12-31") return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
/** Strictly before the 24-month birthday (conservative for the SKJ substitution). */
function monthAnniversary(birth: string, months: number): string {
  const [year, month, day] = birth.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetYear = target.getUTCFullYear(), targetMonth = target.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return [targetYear, String(targetMonth).padStart(2, "0"), String(Math.min(day, lastDay)).padStart(2, "0")].join("-");
}
export function before24Months(birth: string, eventDate: string) {
  return validShowDate(birth) && validShowDate(eventDate) && eventDate >= birth && eventDate < monthAnniversary(birth, 24);
}
function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function validId(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value); }
function clean(value: unknown, length: number) { return typeof value === "string" ? value.trim().slice(0, length) : ""; }
function normalize(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
function judgeKey(value: string) { return normalize(value).split(" ").sort().join(" "); }
export function showFingerprint(result: Pick<ShowResult, "dogId" | "date" | "show">) {
  return [result.dogId, result.date, normalize(result.show)].join("|");
}
export function safeShowEventHref(value: unknown): string {
  const cleaned = clean(value, 300).replace(/^https:\/\/psipedia\.sk(?=\/)/i, "");
  return /^\/podujatia\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(cleaned) && !["/podujatia/vystavny-dennik", "/podujatia/pridat-podujatie"].includes(cleaned.replace(/\/$/, ""))
    ? cleaned.replace(/\/$/, "") : "";
}
export function parseShowDiary(raw: string | null | undefined): ShowDiaryData {
  try {
    if (typeof raw === "string" && raw.length > 5_000_000) return emptyShowDiary();
    const source = record(JSON.parse(raw ?? "{}"));
    if (!source) return emptyShowDiary();
    const dogs: ShowDog[] = [], results: ShowResult[] = [];
    const dogIds = new Set<string>(), resultIds = new Set<string>(), fingerprints = new Set<string>();
    for (const value of Array.isArray(source.dogs) ? source.dogs.slice(0, SHOW_DIARY_MAX_DOGS) : []) {
      const dog = record(value);
      if (!dog || !validId(dog.id) || dogIds.has(dog.id)) continue;
      const name = clean(dog.name, 60);
      if (!name || !validShowDate(dog.birthDate)) continue;
      dogs.push({ id: dog.id, name, birthDate: dog.birthDate, workingBreed: dog.workingBreed === true, workingCertificate: dog.workingCertificate === true });
      dogIds.add(dog.id);
    }
    for (const value of Array.isArray(source.results) ? source.results.slice(0, SHOW_DIARY_MAX_RESULTS) : []) {
      const row = record(value);
      if (!row || !validId(row.id) || resultIds.has(row.id) || !validId(row.dogId) || !dogIds.has(row.dogId) || !validShowDate(row.date)) continue;
      if (typeof row.type !== "string" || !Object.hasOwn(SHOW_TYPES, row.type) || typeof row.showClass !== "string" || !Object.hasOwn(SHOW_CLASSES, row.showClass) ||
        typeof row.award !== "string" || !Object.hasOwn(SHOW_AWARDS, row.award) || !SHOW_GRADES.includes(row.grade as ShowGrade)) continue;
      const show = clean(row.show, 120), judge = clean(row.judge, 90);
      if (!normalize(show) || !judgeKey(judge)) continue;
      const award = row.award as ShowAward;
      const assignment = award === "none" ? "default" : row.assignment === "other" ? "other" : row.assignment === "junior" && award === "CAC" ? "junior" : "default";
      const result: ShowResult = {
        id: row.id, dogId: row.dogId, date: row.date, show, judge, type: row.type as ShowType, showClass: row.showClass as ShowClass,
        grade: row.grade as ShowGrade, award, skj: row.skj === true, assignment, extraTitles: clean(row.extraTitles, 180),
        notes: clean(row.notes, 500), eventHref: safeShowEventHref(row.eventHref),
      };
      const fingerprint = showFingerprint(result);
      if (fingerprints.has(fingerprint)) continue;
      resultIds.add(result.id); fingerprints.add(fingerprint); results.push(result);
    }
    return { dogs, results };
  } catch { return emptyShowDiary(); }
}
export function removeShowDog(data: ShowDiaryData, id: string): ShowDiaryData {
  return { dogs: data.dogs.filter(dog => dog.id !== id), results: data.results.filter(result => result.dogId !== id) };
}
function adultClass(result: ShowResult) {
  return ["intermediate", "open", "working", "champion"].includes(result.showClass) ||
    (result.showClass === "breeder" && result.date >= "2027-01-01");
}
/** Explains why a stored award is not included in the indicative championship calculations. */
export function showAwardExclusion(dog: ShowDog, result: ShowResult, today = dateKey()): string | null {
  if (result.award === "none") return "Bez čakateľstva.";
  if (result.date < dog.birthDate || result.date > today) return "Dátum výstavy mimo obdobia života psa alebo v budúcnosti.";
  if (!result.skj || result.type === "other") return "Nejde o potvrdenú slovenskú výstavu SKJ s čakateľstvami.";
  if (result.assignment === "other") return "Použité na iný šampionát.";
  if (result.award === "CAJC" && (result.showClass !== "junior" || result.grade !== "V1")) return "CAJC: vyžaduje sa trieda mladých a známka V1.";
  if (result.award === "CAC" && (!adultClass(result) || result.grade !== "V1")) return "CAC: vyžaduje sa oprávnená dospelá trieda a známka V1.";
  if (result.award === "reserve" && (!adultClass(result) || result.grade !== "V2")) return "Reserve CAC: vyžaduje sa oprávnená dospelá trieda a známka V2.";
  if (result.award === "CAJC" && (result.date < monthAnniversary(dog.birthDate, 9) || result.date > monthAnniversary(dog.birthDate, 18))) return "CAJC: dátum nezodpovedá bežnému veku triedy mladých (9 – 18 mesiacov). Over v SKJ.";
  if ((result.award === "CAC" || result.award === "reserve") && result.date < monthAnniversary(dog.birthDate, 15)) return "CAC/Reserve CAC: dospelé triedy začínajú od 15 mesiacov.";
  if (result.assignment === "junior" && !before24Months(dog.birthDate, result.date)) return "CAC pridelený mladým musí byť získaný pred dovŕšením 24 mesiacov.";
  return null;
}
const countInternational = (rows: ShowResult[]) => rows.filter(row => row.type === "international").length;
const countJudges = (rows: ShowResult[]) => new Set(rows.map(row => judgeKey(row.judge))).size;
const countSeasons = (rows: ShowResult[]) => new Set(rows.map(row => row.date.slice(0, 4))).size;
export function calculateShowProgress(dog: ShowDog, results: ShowResult[], today = dateKey()) {
  const seen = new Set<string>();
  const eligible = results.filter(row => {
    if (row.dogId !== dog.id || showAwardExclusion(dog, row, today)) return false;
    const fingerprint = showFingerprint(row);
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    return true;
  });
  const cajcs = eligible.filter(row => row.award === "CAJC");
  // A CAC reserved for juniors never contributes to adult routes.
  const substitutions = eligible.filter(row => row.award === "CAC" && row.assignment === "junior").sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const junior = [...cajcs, ...substitutions.slice(0, 1)];
  const cacs = eligible.filter(row => row.award === "CAC" && row.assignment === "default");
  const reserves = eligible.filter(row => row.award === "reserve" && row.assignment === "default");
  const cacInternational = countInternational(cacs), reserveInternational = countInternational(reserves);
  const judges = countJudges(cacs), seasons = countSeasons(cacs);
  const reserveReplacement = reserves.length >= 3 ? 1 : 0;
  const internationalReplacement = reserveInternational >= 3 ? 1 : 0;
  const juniorInternational = countInternational(junior), juniorJudges = countJudges(junior);
  return {
    junior: {
      cajc: cajcs.length, substitution: substitutions.length ? 1 : 0, reservedCount: substitutions.length,
      count: junior.length, international: juniorInternational, judges: juniorJudges,
      ready: junior.length >= 3 && juniorInternational >= 2 && juniorJudges >= 2,
    },
    adult: {
      cac: cacs.length, international: cacInternational, judges, seasons, reserves: reserves.length,
      reserveInternational, reserveReplacement, internationalReplacement,
      // Conservative: the judge & season criteria are established on the actual CACs.
      // If they only become true using reserve cards, the owner should ask SKJ.
      ready: cacs.length + reserveReplacement >= 4 && cacInternational + internationalReplacement >= 2 && judges >= 2 && seasons >= 2,
    },
    working: { count: cacs.length, international: cacInternational, judges, seasons,
      ready: dog.workingBreed && dog.workingCertificate && cacs.length >= 2 && cacInternational >= 1 && judges >= 2 && seasons >= 2 },
  };
}
