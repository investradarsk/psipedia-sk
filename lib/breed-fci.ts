import { cleanBreedEditorialList } from "./breed-long-description.ts";

export const FCI_STANDARD_TEXT_KEYS = [
  "status_fci",
  "historicky_suhrn", "celkovy_vzhlad", "dolezite_proporcie", "povaha_temperament",
  "hlava_lebecna_cast", "hlava_tvarova_cast", "oci", "usi", "krk", "telo", "chvost",
  "predne_koncatiny", "zadne_koncatiny", "pohyb", "koza", "srst", "farba",
  "vyska_pes_cm", "vyska_suka_cm", "hmotnost_pes_kg", "hmotnost_suka_kg",
  "velkost_hmotnost_poznamka", "chyby", "zavazne_chyby", "diskvalifikacne_chyby",
  "poznamka_chov", "vyuzitie", "fci_skupina_nazov", "fci_sekcia_nazov",
  "zdroj_poznamka",
] as const;

export type FciStandardTextKey = (typeof FCI_STANDARD_TEXT_KEYS)[number];

export type FciStandard = Partial<Record<FciStandardTextKey, string>> & {
  fci_nomenklatura_url?: string;
  fci_standard_pdf?: string;
};

const FCI_SECTION_SK_LABELS: Readonly<Record<string, string>> = {
  "1:1": "Ovčiarske psy",
  "1:2": "Pastierske psy okrem švajčiarskych salašníckych psov",
  "2:1": "Pinče a bradáče",
  "2:2": "Molosoidné plemená",
  "4:": "Jazvečíky",
  "4:1": "Jazvečíky",
  "6:1": "Duriče",
  "7:1": "Kontinentálne stavače",
  "7:2": "Britské a írske stavače a setre",
  "9:1": "Bišóny a príbuzné plemená",
  "9:3": "Malé belgické psy",
  "2:1.1": "Pinče",
  "2:1.2": "Bradáče",
  "2:1.3": "Holandské smoushondy",
  "2:1.4": "Čierny ruský teriér",
  "2:2.1": "Molosoidné plemená – mastifový typ",
  "2:2.2": "Molosoidné plemená – horský typ",
  "2:3": "Švajčiarske salašnícke a pastierske psy",
  "3:1": "Veľké a stredné teriéry",
  "3:2": "Malé teriéry",
  "3:3": "Teriéry typu bull",
  "3:4": "Toy teriéry",
  "5:1": "Severské záprahové psy",
  "5:2": "Severské poľovné psy",
  "5:3": "Severské strážne a pastierske psy",
  "5:4": "Európske špice",
  "5:5": "Ázijské špice a príbuzné plemená",
  "5:6": "Primitívne plemená",
  "5:7": "Primitívne plemená – poľovné psy",
  "6:1.1": "Duriče veľkých plemien",
  "6:1.2": "Duriče stredných plemien",
  "6:1.3": "Duriče malých plemien",
  "6:2": "Farbiare",
  "6:3": "Príbuzné plemená",
  "7:1.1": "Kontinentálne stavače – typ braka",
  "7:1.2": "Kontinentálne stavače – typ španiela",
  "7:1.3": "Kontinentálne stavače – typ grifóna",
  "7:2.1": "Britské a írske stavače a setre – pointer",
  "7:2.2": "Britské a írske stavače a setre – seter",
  "8:1": "Retrievery",
  "8:2": "Sliediče",
  "8:3": "Vodné psy",
  "9:1.1": "Bišóny",
  "9:1.2": "Coton de Tuléar",
  "9:1.3": "Levíček",
  "9:2": "Pudle",
  "9:3.1": "Grifóny",
  "9:3.2": "Petit Brabançon",
  "9:4": "Bezsrsté psy",
  "9:5": "Tibetské plemená",
  "9:6": "Čivava",
  "9:7": "Anglické spoločenské španiele",
  "9:8": "Japonský chin a pekinský palácový psík",
  "9:9": "Kontinentálny spoločenský španiel a ďalšie plemená",
  "9:10": "Kromfohrländer",
  "9:11": "Malé molosoidné psy",
  "10:1": "Dlhosrsté alebo strapcovité chrty",
  "10:2": "Hrubosrsté chrty",
  "10:3": "Krátkosrsté chrty",
};

export function publicFciSectionName(group: number, section: string, fallback = "") {
  const number=section.trim().replace(',', '.');
  const known=FCI_SECTION_SK_LABELS[`${group}:${number}`];
  if(known)return known;
  // Unknown classifications must not leak raw English labels into public cards.
  if(!Number.isInteger(group)||group<1||group>10)return "Nezaradená sekcia";
  return "Sekcia sa overuje";
}

/**
 * The editor/sync must read the literal D1 fci_section value it writes.
 * Public pages intentionally show the canonical FCI group/section label.
 * Comparing the public label against Notion's editorial wording makes a
 * successful one-shot write appear FAILED and can trigger repeated rewrites.
 */
export function breedSectionForView(
  group:number,sectionNumber:string,storedLabel:string,publicView=false,
):string{
  return publicView
    ?publicFciSectionName(group,sectionNumber,storedLabel)
    :storedLabel;
}

export function fciMeasurement(value: string | undefined, unit: "cm" | "kg") {
  const normalized = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!normalized) return "";
  return new RegExp(`\\b${unit}\\b`, "i").test(normalized) ? normalized : `${normalized} ${unit}`;
}

export function combinedFciMeasurement(values: Array<string | undefined>, unit: "cm" | "kg") {
  const numbers: number[] = [];
  for (const value of values) {
    const matches = value?.match(/\d+(?:[.,]\d+)?/g) ?? [];
    if (matches.length > 2) return "";
    for (const match of matches) numbers.push(Number(match.replace(",", ".")));
  }
  if (!numbers.length || numbers.some((value) => !Number.isFinite(value))) return "";
  const format = (value: number) => String(value).replace(".", ",");
  const minimum = Math.min(...numbers); const maximum = Math.max(...numbers);
  return `${format(minimum)}${minimum === maximum ? "" : `–${format(maximum)}`} ${unit}`;
}

/** Exact public height/weight fallback with a source receipt for Admin.
 * The website and editor use this function; it never changes canonical data. */
export function publicBreedMeasurementWithSource(
  legacy: string | null | undefined,
  kind: "height" | "weight",
  fciSexValues: Array<string | undefined>,
): { value: string; source: "legacy" | "fci" | "none"; legacy: string; fci: string } {
  // A sex-specific FCI text must be individually validated before combining.
  const unit = kind === "height" ? "cm" : "kg";
  const fci = combinedFciMeasurement(
    fciSexValues.map(value => publicBreedMeasurement(value, kind)), unit);
  const legacyValue = publicBreedMeasurement(legacy, kind);
  const value = publicBreedMeasurement(legacy, kind, fci);
  return {
    value,
    source: legacyValue ? "legacy" : value ? "fci" : "none",
    legacy: legacyValue,
    fci: publicBreedMeasurement(fci, kind),
  };
}

export type BreedMeasurementKind = "height" | "weight" | "lifespan";
export type BreedMeasurementIssue = {
  code: "missing-number" | "out-of-range" | "reversed-range" | "glued-number" | "repeated-number" | "missing-unit";
  severity: "error" | "warning";
  message: string;
};

const BREED_MEASUREMENT_RULES: Record<BreedMeasurementKind,{minimum:number;maximum:number;unit:RegExp;unitLabel:string}> = {
  height:{minimum:8,maximum:130,unit:/\bcm\b/i,unitLabel:"cm"},
  weight:{minimum:0.5,maximum:150,unit:/\bkg\b/i,unitLabel:"kg"},
  lifespan:{minimum:3,maximum:30,unit:/\b(?:rok|roky|rokov|r\.)\b/i,unitLabel:"rokov"},
};

export function inspectBreedMeasurement(value:unknown,kind:BreedMeasurementKind,{requireUnit=true}:{requireUnit?:boolean}={}):BreedMeasurementIssue[]{
  const text=typeof value==="number"&&Number.isFinite(value)?String(value):typeof value==="string"?value.replace(/\s+/g," ").trim():"";
  if(!text)return [];
  const rule=BREED_MEASUREMENT_RULES[kind];
  // Tolerances are ancillary (e.g. "56–62 (tolerancia ±1 cm)"). The
  // +/-1 cm is NOT the dog's height; otherwise it wrongly becomes the only
  // unit-bearing number and rejects a valid FCI range as "1 cm".
  const primaryText=text.replace(/\(\s*(?:tolerancia|odchýlka|tolerance)\b[^)]*\)/gi,"").trim();
  // Editorial descriptions can contain FCI numbers, publication years and sample sizes.
  // Only interpret numbers attached to the measurement unit when one is present.
  const measured=/(\d+(?:[.,]\d+)?)(?:\s*(?:[–—-]|až)\s*(\d+(?:[.,]\d+)?))?\s*(cm|kg|rokov|roky|roka|rok|r\.)(?![a-zA-Z])/gi;
  const spans=[...primaryText.matchAll(measured)].filter(match=>{
    const unit=match[3].toLowerCase();
    return kind==="height"?unit==="cm":kind==="weight"?unit==="kg":unit!=="cm"&&unit!=="kg";
  });
  const number=(raw:string)=>Number(raw.replace(",","."));
  const parsed=spans.length
    ? spans.flatMap(match=>[number(match[1]),...(match[2]?[number(match[2])]:[])])
    : [...primaryText.matchAll(/\d+(?:[.,]\d+)?/g)].map(match=>number(match[0]));
  const issues:BreedMeasurementIssue[]=[];
  if(!parsed.length)issues.push({code:"missing-number",severity:"error",message:"Hodnota neobsahuje použiteľné číslo."});
  if(parsed.some(value=>!Number.isFinite(value)||value<rule.minimum||value>rule.maximum))
    issues.push({code:"out-of-range",severity:"error",message:`Hodnota je mimo bezpečného rozsahu ${rule.minimum}–${rule.maximum} ${rule.unitLabel}.`});
  const reversed=spans.length?spans.some(match=>match[2]&&number(match[1])>number(match[2]))
    : parsed.length>=2&&/\d\s*[–—-]\s*\d/.test(primaryText)&&parsed[0]>parsed[1];
  if(reversed)issues.push({code:"reversed-range",severity:"error",message:"Minimum rozsahu nesmie byť vyššie než maximum."});
  if(parsed.some(value=>Math.trunc(Math.abs(value)).toString().length>=4))
    issues.push({code:"glued-number",severity:"error",message:"Hodnota vyzerá ako zlepené alebo opakované čísla."});
  if(parsed.length>=3&&parsed.every(value=>value===parsed[0]))
    issues.push({code:"repeated-number",severity:"error",message:"Hodnota obsahuje rovnaké číslo opakované viackrát."});
  if(requireUnit&&parsed.length&&!spans.length&&!rule.unit.test(text))
    issues.push({code:"missing-unit",severity:"warning",message:`Doplňte jednotku ${rule.unitLabel}.`});
  return [...new Map(issues.map(issue=>[issue.code,issue])).values()];
}

export function publicBreedMeasurement(value:unknown,kind:BreedMeasurementKind,fallback=""):string{
  const text=typeof value==="string"?value.replace(/\s+/g," ").trim():typeof value==="number"&&Number.isFinite(value)?String(value):"";
  if(!text)return fallback?publicBreedMeasurement(fallback,kind):"";
  const issues=inspectBreedMeasurement(text,kind);
  if(issues.some((issue)=>issue.severity==="error"))return fallback?publicBreedMeasurement(fallback,kind):"";
  const rule=BREED_MEASUREMENT_RULES[kind];
  return issues.some((issue)=>issue.code==="missing-unit")?`${text} ${rule.unitLabel}`:text;
}

export function publicBreedSize(value:unknown):string {
  const text=typeof value==="string"?value.replace(/\s+/g," ").trim():"";
  if(!text || /^\d[\d\s.,–—-]*$/.test(text) || /\d{4,}/.test(text))return "";
  return text;
}

export function publicFciDate(value: string | null | undefined) {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value?.trim() ?? "";
  const [, year, month, day] = match;
  const monthNumber = Number(month); const dayNumber = Number(day);
  if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > 31) return value?.trim() ?? "";
  return `${dayNumber}. ${monthNumber}. ${year}`;
}

export type PreparedFciBreed = {
  sourceIndex: number;
  statusFci: string;
  name: string;
  officialFciName: string;
  fciNumber: number;
  origin: string;
  validStandardDate: string | null;
  fciGroup: number;
  fciSectionNumber: string;
  workingTrial: string;
  slug: string;
  importKey: string;
  status: "published" | "draft";
  standard: FciStandard;
  searchText: string;
  profile: PreparedBreedProfile | null;
};

export type PreparedBreedProfile = {
  intro?: string; overview?: string; character?: string; history?: string; exercise?: string; training?: string; health?: string; needs?: string;
  coatCare?: string; familyLife?: string; otherDogsLife?: string; curiosities?: string; commonOwnerMistakes?: string;
  exerciseTip?: string; trainingTip?: string; healthTip?: string; coatTip?: string;
  height?: string; weight?: string; lifespan?: string; coat?: string;
  healthRisks?: string[]; goodFor?: string[]; consider?: string[];
  heroTraits?: Array<{label:string;rating:number}>; sports?: Array<{key:string;label:string;rating:number;note?:string}>;
  ratings?: Partial<Record<"energy"|"trainability"|"children"|"otherDogs"|"apartment"|"grooming"|"shedding"|"preyDrive",number>>;
  editorialComplete?: boolean;
};

export type FciImportIssue = { index: number; field: string; message: string };

export type PreparedFciImport = {
  total: number;
  records: PreparedFciBreed[];
  errors: FciImportIssue[];
  duplicateFciNumbers: number[];
  duplicateImportKeys: string[];
  duplicateSlugs: string[];
};

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Záznam plemena nie je objekt.");
  return value as JsonRecord;
}

function cleanText(value: unknown, max = 30_000) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalText(row:JsonRecord,key:string,max=8_000){return Object.hasOwn(row,key)?cleanText(row[key],max):undefined;}
/** Editorial lists share the store guard: up to 2000 characters per item,
 * with an error instead of silent truncation (see #1365). A non-array
 * value keeps the previous behaviour and stays unset. */
function cleanEditorialList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return cleanBreedEditorialList(value);
}
function cleanRating(value:unknown){const rating=Number(value);return Number.isFinite(rating)&&rating>=1&&rating<=5?Math.round(rating):undefined;}
function cleanEditorialProfile(value:unknown):PreparedBreedProfile|null{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const row=value as JsonRecord;const profile:PreparedBreedProfile={};
  const textFields:Record<string,keyof PreparedBreedProfile>={
    uvod:"intro",prehlad_plemena:"overview",povaha:"character",historia:"history",pohyb_a_denne_potreby:"exercise",vycvik_a_vychova:"training",zdravie_a_starostlivost:"health",kazdodenne_potreby:"needs",srst_a_udrzba:"coatCare",zivot_s_rodinou_a_detmi:"familyLife",vztah_k_inym_psom:"otherDogsLife",zaujimavosti:"curiosities",caste_chyby_majitelov:"commonOwnerMistakes",odporucanie_pohyb:"exerciseTip",odporucanie_vycvik:"trainingTip",zdravotna_poznamka:"healthTip",odporucanie_srst:"coatTip",vyska:"height",hmotnost:"weight",dlzka_zivota:"lifespan",srst:"coat",
  };
  for(const [source,target] of Object.entries(textFields)){const result=optionalText(row,source,target==="intro"?1_200:8_000);if(result!==undefined)(profile as Record<string,unknown>)[target]=result;}
  for(const [source,target] of [["zdravotne_rizika","healthRisks"],["vhodny_pre","goodFor"],["na_co_si_dat_pozor","consider"]] as const){if(Object.hasOwn(row,source)){const list=cleanEditorialList(row[source]);if(list)(profile as Record<string,unknown>)[target]=list;}}
  if(Array.isArray(row.hlavne_vlastnosti))profile.heroTraits=row.hlavne_vlastnosti.map((item)=>{if(!item||typeof item!=="object"||Array.isArray(item))return null;const trait=item as JsonRecord;const label=cleanText(trait.nazov??trait.label,80);const rating=cleanRating(trait.hodnotenie??trait.rating);return label&&rating?{label,rating}:null;}).filter((item):item is {label:string;rating:number}=>Boolean(item)).slice(0,3);
  if(Array.isArray(row.sporty))profile.sports=row.sporty.map((item)=>{if(!item||typeof item!=="object"||Array.isArray(item))return null;const sport=item as JsonRecord;const key=cleanText(sport.kluc??sport.key,80);const label=cleanText(sport.nazov??sport.label,120);const rating=cleanRating(sport.hodnotenie??sport.rating);const note=cleanText(sport.poznamka??sport.note,500);return key&&label&&rating?{key,label,rating,...(note?{note}: {})}:null;}).filter((item):item is {key:string;label:string;rating:number;note?:string}=>Boolean(item)).slice(0,30);
  const ratingSources={energia:"energy",cvicitelnost:"trainability",deti:"children",ine_psy:"otherDogs",byt:"apartment",starostlivost:"grooming",plznutie:"shedding",lovecky_instinkt:"preyDrive"} as const;const ratings:PreparedBreedProfile["ratings"]={};
  for(const [source,target] of Object.entries(ratingSources) as Array<[keyof typeof ratingSources,typeof ratingSources[keyof typeof ratingSources]]>){if(Object.hasOwn(row,source)){const rating=cleanRating(row[source]);if(rating)ratings[target]=rating;}}
  if(Object.keys(ratings).length)profile.ratings=ratings;
  if(typeof row.redakcny_profil_skontrolovany==="boolean")profile.editorialComplete=row.redakcny_profil_skontrolovany;
  return Object.keys(profile).length?profile:null;
}

function cleanUrl(value: unknown) {
  const result = cleanText(value, 1_500);
  if (!result) return "";
  try {
    const url = new URL(result);
    return url.protocol === "http:" || url.protocol === "https:" ? result : "";
  } catch {
    return "";
  }
}

export function cleanFciStandard(value: unknown): FciStandard {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const row=value as JsonRecord;const standard:FciStandard={};
  for(const key of FCI_STANDARD_TEXT_KEYS){const text=cleanText(row[key]);if(text)standard[key]=text;}
  for(const key of ["fci_nomenklatura_url","fci_standard_pdf"] as const){const url=cleanUrl(row[key]);if(url)standard[key]=url;}
  return standard;
}

function fciNumber(value: unknown) {
  const parsed = typeof value === "number" ? value : Number.parseInt(cleanText(value).replace(/\D/g, ""), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 9999 ? parsed : null;
}

function duplicates<T extends string | number>(values: T[]) {
  const seen = new Set<T>();
  const repeated = new Set<T>();
  for (const value of values) (seen.has(value) ? repeated : seen).add(value);
  return [...repeated];
}

export function normalizeBreedSearchText(value: string) {
  return value.toLocaleLowerCase("sk").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ").trim();
}

export function prepareFciBreedImport(value: unknown, maxRecords = 500): PreparedFciImport {
  const source = Array.isArray(value) ? value : object(value).breeds;
  if (!Array.isArray(source)) throw new Error("JSON musí obsahovať top-level pole breeds.");
  if (!source.length || source.length > maxRecords) throw new Error(`Import musí obsahovať 1 až ${maxRecords} plemien.`);

  const records: PreparedFciBreed[] = [];
  const errors: FciImportIssue[] = [];
  for (const [sourceIndex, raw] of source.entries()) {
    try {
      const row = object(raw);
      const name = cleanText(row.nazov_sk, 160);
      const officialFciName = cleanText(row.nazov_fci, 200);
      const number = fciNumber(row.fci_cislo);
      const group = Number(row.fci_skupina);
      const slug = cleanText(row.slug, 120).toLowerCase();
      const importKey = cleanText(row.import_key, 120);
      if (!name) throw new Error("Chýba nazov_sk.");
      if (!officialFciName) throw new Error("Chýba nazov_fci.");
      if (!number) throw new Error("Chýba alebo je neplatné fci_cislo.");
      if (!Number.isInteger(group) || group < 1 || group > 10) throw new Error("fci_skupina musí byť číslo 1 až 10.");
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Slug má neplatný formát.");
      if (!/^plemena:fci-\d{4}$/.test(importKey)) throw new Error("import_key musí mať formát plemena:fci-####.");
      if (importKey !== `plemena:fci-${String(number).padStart(4,"0")}`) throw new Error("import_key nezodpovedá fci_cislo.");

      const standard: FciStandard = {};
      for (const key of FCI_STANDARD_TEXT_KEYS) {
        const text = cleanText(row[key]);
        if (text) standard[key] = text;
      }
      for (const key of ["fci_nomenklatura_url", "fci_standard_pdf"] as const) {
        const rawUrl = cleanText(row[key]);
        const url = cleanUrl(row[key]);
        if (rawUrl && !url) throw new Error(`${key} musí byť platná http/https URL.`);
        if (url) standard[key] = url;
      }

      const origin = cleanText(row.krajina_povodu, 200);
      const profile = cleanEditorialProfile(row.redakcny_profil);
      for(const [key,kind] of [["vyska_pes_cm","height"],["vyska_suka_cm","height"],["hmotnost_pes_kg","weight"],["hmotnost_suka_kg","weight"]] as const){
        const issue=inspectBreedMeasurement(standard[key],kind,{requireUnit:false}).find((item)=>item.severity==="error");
        if(issue)throw new Error(`${key}: ${issue.message}`);
      }
      for(const [key,kind] of [["height","height"],["weight","weight"],["lifespan","lifespan"]] as const){
        const issue=inspectBreedMeasurement(profile?.[key],kind).find((item)=>item.severity==="error");
        if(issue)throw new Error(`redakcny_profil.${key}: ${issue.message}`);
      }
      records.push({
        sourceIndex,
        statusFci: cleanText(row.status_fci, 100),
        name,
        officialFciName,
        fciNumber: number,
        origin,
        validStandardDate: cleanText(row.datum_platneho_standardu, 40) || null,
        fciGroup: group,
        fciSectionNumber: cleanText(row.fci_sekcia, 80),
        workingTrial: cleanText(row.pracovna_skuska, 160),
        slug,
        importKey,
        status: cleanText(row.status).toLowerCase() === "published" ? "published" : "draft",
        standard,
        searchText: normalizeBreedSearchText([name, officialFciName, origin, standard.fci_skupina_nazov, standard.fci_sekcia_nazov].filter(Boolean).join(" ")),
        profile,
      });
    } catch (error) {
      errors.push({ index: sourceIndex + 1, field: "record", message: error instanceof Error ? error.message : "Neplatný záznam." });
    }
  }

  const duplicateFciNumbers = duplicates(records.map((record) => record.fciNumber));
  const duplicateImportKeys = duplicates(records.map((record) => record.importKey));
  const duplicateSlugs = duplicates(records.map((record) => record.slug));
  for (const value of duplicateFciNumbers) errors.push({ index: 0, field: "fci_cislo", message: `Duplicitné FCI číslo: ${value}.` });
  for (const value of duplicateImportKeys) errors.push({ index: 0, field: "import_key", message: `Duplicitný import key: ${value}.` });
  for (const value of duplicateSlugs) errors.push({ index: 0, field: "slug", message: `Duplicitný slug: ${value}.` });

  return { total:source.length,records, errors, duplicateFciNumbers, duplicateImportKeys, duplicateSlugs };
}


/** Public FCI standard: combine sex-specific measurements only when both
 * height and weight are present and equal. Never infer missing measurements. */
export type FciMeasurementFact = { label: string; value: string };
export type FciSexMeasurementGroup = { label: string; facts: FciMeasurementFact[] };

export function fciSexMeasurementGroups(
  dogFacts: FciMeasurementFact[],
  bitchFacts: FciMeasurementFact[],
): FciSexMeasurementGroup[] {
  const required = ["Výška", "Hmotnosť"];
  const comparable = required.every((label) => {
    const dog = dogFacts.find((fact) => fact.label === label)?.value.trim();
    const bitch = bitchFacts.find((fact) => fact.label === label)?.value.trim();
    return Boolean(dog && bitch && dog === bitch);
  });
  if (comparable && dogFacts.length === 2 && bitchFacts.length === 2) {
    return [{ label: "Pes aj suka", facts: dogFacts }];
  }
  return [
    ...(dogFacts.length ? [{ label: "Pes", facts: dogFacts }] : []),
    ...(bitchFacts.length ? [{ label: "Suka", facts: bitchFacts }] : []),
  ];
}
