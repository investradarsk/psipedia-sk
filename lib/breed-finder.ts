import { isPublicBreedRating } from "./breed-public-ratings.ts";

export type BreedFinderDirectoryLink = { href: string; name: string };
export type BreedFinderItem = {
  slug: string;
  name: string;
  image: string;
  fciGroup: number;
  size: string;
  energy?: number | null;
  trainability?: number | null;
  children?: number | null;
  otherDogs?: number | null;
  apartment?: number | null;
  grooming?: number | null;
  preyDrive?: number | null;
  station?: BreedFinderDirectoryLink;
  club?: BreedFinderDirectoryLink;
};

export const breedFinderQuestions = [
  {
    key: "home", legend: "Kde bude pes žiť?",
    hint: "Dvor nenahrádza prechádzky, výcvik ani kontakt s človekom.",
    options: [
      { value: "apartment", label: "V byte" },
      { value: "house", label: "V dome" },
      { value: "any", label: "Bývanie sa ešte môže zmeniť" },
    ],
  },
  {
    key: "time", legend: "Koľko času denne vieš venovať pohybu, hre a výcviku?",
    hint: "Počítaj bežný pracovný deň. K tomu potrebuje pes každodennú starostlivosť a spoločnosť.",
    options: [
      { value: "little", label: "Menej ako hodinu" },
      { value: "regular", label: "Približne jednu až dve hodiny" },
      { value: "much", label: "Viac ako dve hodiny" },
    ],
  },
  {
    key: "activity", legend: "Ako vyzerá tvoj bežný voľný čas?",
    hint: "Vyber skutočný režim, nie to, ako by si chcel tráviť čas v budúcnosti.",
    options: [
      { value: "calm", label: "Pokojné prechádzky a domáci režim" },
      { value: "moderate", label: "Dlhšie prechádzky, výlety a hry" },
      { value: "sport", label: "Pravidelný šport alebo pracovný výcvik" },
    ],
  },
  {
    key: "experience", legend: "Aké máš skúsenosti so psami?",
    hint: "Vysoká trénovateľnosť sama osebe neznamená nenáročného psa.",
    options: [
      { value: "first", label: "Bude to môj prvý pes" },
      { value: "experienced", label: "Už mám skúsenosti so starostlivosťou a výcvikom" },
    ],
  },
  {
    key: "children", legend: "Bude pes bývať s deťmi?",
    hint: "Dohľad dospelého je potrebný pri každom psovi bez ohľadu na plemeno.",
    options: [
      { value: "yes", label: "Áno, pravidelne" },
      { value: "no", label: "Nie alebo iba príležitostné návštevy" },
    ],
  },
  {
    key: "dogs", legend: "Máš alebo plánuješ ďalšieho psa v domácnosti?",
    hint: "Znášanlivosť ovplyvňuje povaha, socializácia a spôsob zoznámenia.",
    options: [
      { value: "yes", label: "Áno" },
      { value: "no", label: "Nie" },
    ],
  },
  {
    key: "smallAnimals", legend: "Žijú s tebou mačky alebo iné malé zvieratá?",
    hint: "Lovecký inštinkt je len orientačný údaj; bezpečné spolužitie nikdy nie je zaručené.",
    options: [
      { value: "yes", label: "Áno" },
      { value: "no", label: "Nie" },
    ],
  },
  {
    key: "grooming", legend: "Koľko námahy chceš venovať starostlivosti o srsť?",
    options: [
      { value: "low", label: "Uprednostňujem jednoduchšiu údržbu" },
      { value: "medium", label: "Pravidelné česanie mi neprekáža" },
      { value: "any", label: "Rátam aj s náročnou údržbou a salónom" },
    ],
  },
  {
    key: "size", legend: "Aká veľkosť psa ti vyhovuje?",
    options: [
      { value: "small", label: "Malý (vrátane veľmi malého)" },
      { value: "medium", label: "Stredný" },
      { value: "large", label: "Veľký alebo obrí" },
      { value: "any", label: "Na veľkosti mi nezáleží" },
    ],
  },
] as const;

export type BreedFinderQuestionKey = typeof breedFinderQuestions[number]["key"];
export type BreedFinderAnswers = Partial<Record<BreedFinderQuestionKey, string>>;
export type BreedFinderCriterion = {
  label: string;
  status: "match" | "caution" | "unknown";
  reason: string;
};
export type BreedFinderResult = {
  breed: BreedFinderItem;
  criteria: BreedFinderCriterion[];
  matches: number;
  cautions: number;
  unknowns: number;
};

export function isBreedFinderComplete(answers: BreedFinderAnswers) {
  return breedFinderQuestions.every((question) =>
    question.options.some((option) => option.value === answers[question.key]),
  );
}

/** Use controlled atlas bands, with explicit support for older textual ranges.
 * Mixed/unclear values remain unknown; never infer size from a breed's name. */
export function breedFinderSizeBands(raw: string): Array<"small" | "medium" | "large"> {
  const size = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim().replace(/\s+/g, " ");
  const exact: Record<string, Array<"small" | "medium" | "large">> = {
    "velmi male": ["small"], "velmi maly": ["small"], "male": ["small"], "maly": ["small"],
    "stredne": ["medium"], "stredny": ["medium"], "stredne velky": ["medium"],
    "velke": ["large"], "velky": ["large"], "obrie": ["large"], "obri": ["large"],
    "maly az stredne velky": ["small", "medium"],
    "stredne velky az velky": ["medium", "large"],
  };
  return exact[size] ?? [];
}

function rating(
  label: string,
  value: unknown,
  matches: (score: number) => boolean,
  whyMatch: string,
  whyCaution: string,
): BreedFinderCriterion {
  if (!isPublicBreedRating(value)) return { label, status: "unknown", reason: "Atlas tento údaj zatiaľ neuvádza." };
  const match = matches(value);
  return { label, status: match ? "match" : "caution", reason: match ? whyMatch : whyCaution };
}

export function breedFinderTimeNotice(answers: BreedFinderAnswers): string | null {
  if (answers.time === "little") return "Aj pes s nižšou energiou potrebuje každý deň venčenie, spoločnosť, výchovu a starostlivosť. Skôr než si psa zaobstaráš, zváž, či máš na jeho potreby dostatok času.";
  if (answers.time === "regular" && answers.activity === "sport") return "Pravidelný šport s veľmi aktívnym psom môže vyžadovať viac času, než máš v bežný deň. Režim je dôležitejší než výber konkrétneho plemena.";
  return null;
}

export function evaluateBreedFinder(breed: BreedFinderItem, answers: BreedFinderAnswers): BreedFinderResult {
  const criteria: BreedFinderCriterion[] = [];
  if (answers.home === "apartment") criteria.push(rating("Bývanie v byte", breed.apartment, (n) => n >= 4,
    "Atlas uvádza vyššiu vhodnosť do bytu.", "Bývanie v byte si pri tomto plemene môže vyžiadať viac plánovania."));
  if (answers.time && answers.activity) {
    const cap = answers.time === "little" ? 2 : answers.time === "regular" ? 4 : 5;
    const preferredMin = answers.activity === "sport" ? 4 : answers.activity === "moderate" ? 2 : 1;
    const preferredMax = answers.activity === "calm" ? 3 : answers.activity === "moderate" ? 4 : 5;
    const max = Math.min(cap, preferredMax);
    const min = Math.min(preferredMin, max);
    criteria.push(rating("Pohyb a denný režim", breed.energy, (n) => n >= min && n <= max,
      "Úroveň energie v atlase zodpovedá vybranému režimu.",
      isPublicBreedRating(breed.energy) && breed.energy > max
        ? "Vyššia energia môže presiahnuť čas alebo aktivitu, ktorú plánuješ."
        : "Energia podľa atlasu môže byť nižšia, než očakávaš od spoločného športu."));
  }
  if (answers.experience === "first") criteria.push(rating("Trénovateľnosť", breed.trainability, (n) => n >= 4,
    "Atlas uvádza vyššiu trénovateľnosť; výchova bude aj tak potrebná.",
    "Pri prvom psovi bude vhodné počítať s podporou skúseného trénera."));
  if (answers.children === "yes") criteria.push(rating("Vzťah k deťom", breed.children, (n) => n >= 4,
    "Atlas uvádza priaznivejšie hodnotenie vzťahu k deťom; dohľad je nutný.",
    "Spolužitie s deťmi treba posúdiť individuálne a zvlášť dôsledne."));
  if (answers.dogs === "yes") criteria.push(rating("Vzťah k iným psom", breed.otherDogs, (n) => n >= 4,
    "Atlas uvádza priaznivejšie hodnotenie vzťahu k iným psom.",
    "Pri zoznamovaní s iným psom bude vhodné postupovať zvlášť opatrne."));
  if (answers.smallAnimals === "yes") criteria.push(rating("Lovecký inštinkt", breed.preyDrive, (n) => n <= 2,
    "Nižšie hodnotenie loveckého inštinktu je priaznivé, nie však záruka.",
    "Pri malých zvieratách môže byť potrebné prísne oddelenie a individuálne posúdenie."));
  if (answers.grooming === "medium" || answers.grooming === "low") criteria.push(rating(
    "Starostlivosť o srsť", breed.grooming, (n) => n <= (answers.grooming === "low" ? 2 : 3),
    "Atlas uvádza náročnosť údržby v rozsahu, s ktorým počítaš.",
    "Starostlivosť môže byť náročnejšia, než preferuješ."));
  if (answers.size && answers.size !== "any") {
    const bands = breedFinderSizeBands(breed.size);
    const match = bands.some((band) => band === answers.size);
    // A range spanning multiple categories is not a guaranteed exact size.
    criteria.push(!bands.length ? { label: "Veľkosť", status: "unknown", reason: "Veľkostná kategória nie je jednoznačne uvedená." }
      : { label: "Veľkosť", status: match ? "match" : "caution", reason: match
        ? "Uvedená veľkostná kategória zahŕňa tvoju preferenciu."
        : "Uvedená veľkostná kategória je odlišná od tvojej preferencie." });
  }
  return {
    breed, criteria,
    matches: criteria.filter((item) => item.status === "match").length,
    cautions: criteria.filter((item) => item.status === "caution").length,
    unknowns: criteria.filter((item) => item.status === "unknown").length,
  };
}

/** Unknown fields are neither matches nor mismatches. Require positive evidence
 * before returning a breed, and weight known trade-offs more than a match.
 * Scores stay internal; no misleading percentage of "compatibility". */
export function rankBreedFinder(breeds: BreedFinderItem[], answers: BreedFinderAnswers, limit = 6): BreedFinderResult[] {
  if (!isBreedFinderComplete(answers)) return [];
  return breeds
    .map((breed) => evaluateBreedFinder(breed, answers))
    .filter((result) => result.matches >= Math.min(2, result.criteria.length))
    .sort((a, b) =>
      (b.matches - 2 * b.cautions) - (a.matches - 2 * a.cautions)
        || b.matches - a.matches
        || a.cautions - b.cautions
        || a.breed.name.localeCompare(b.breed.name, "sk")
        || a.breed.slug.localeCompare(b.breed.slug))
    .slice(0, Math.max(0, Math.min(12, Math.trunc(limit))));
}
