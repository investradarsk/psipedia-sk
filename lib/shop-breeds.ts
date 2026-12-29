import type { CanonicalBreedOption } from "./breed-options.ts";

export function resolveShopBreeds(
  ids: readonly number[] | undefined,
  names: ReadonlyMap<number, string>,
) {
  return [
    ...new Set(
      (ids ?? []).flatMap((id) => {
        const name = names.get(id);
        return name ? [name] : [];
      }),
    ),
  ];
}

// Legacy clients omit breedIds. An explicit empty list removes all assignments.
export function checkedBreedIds(
  value: unknown,
  previous: number[] | undefined,
  atlas: readonly CanonicalBreedOption[] | null,
) {
  if (value === undefined) return previous;
  if (!Array.isArray(value) || !value.every((id) => Number.isSafeInteger(id) && id > 0))
    throw Error("Neplatný výber plemien.");
  const ids = [...new Set<number>(value)];
  const saved = new Set(previous);
  if (previous !== undefined && ids.length === saved.size && ids.every((id) => saved.has(id))) return previous;
  if (!atlas) throw Error("Atlas plemien sa nepodarilo overiť. Obnovte stránku a skúste znova.");
  const allowed = new Set(atlas.map((b) => b.id));
  if (ids.some((id) => !allowed.has(id)))
    throw Error("Niektoré plemená už nie sú v atlase. Skontrolujte výber.");
  return ids;
}

export function catalogBreeds(products: readonly { breedNames?: readonly string[] }[]) {
  return [...new Set(products.flatMap((p) => p.breedNames ?? []))].sort((a, b) =>
    a.localeCompare(b, "sk"),
  );
}

const synonyms: Record<string, string[]> = {
  "labradorsky retriever": ["labrador retriever", "labrador", "labradorsky retriver"],
  "zlaty retriever": ["golden retriever", "zlaty retriver"],
  "nemecky ovciak": ["german shepherd", "vlciak"],
  jazvecik: ["dachshund"],
  "francuzsky buldocek": ["french bulldog", "francuzsky buldog"],
  "border kolia": ["border collie", "borderska kolia"],
  "sibírsky husky": ["siberian husky", "sibírsky hasky"],
  "australsky ovciak": ["australian shepherd", "aussie"],
  beagle: ["bigl"],
  "bernsky salasnicky pes": ["bernese mountain dog"],
};
export function normalizeShopText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("sk")
    .replace(/[-–]+/g, " ");
}
const searchAliases = new Map<string, string>();
for (const [name, alternatives] of Object.entries(synonyms)) {
  const group = [name, ...alternatives].map(normalizeShopText);
  for (const key of group) searchAliases.set(key, group.join(" "));
}
export function searchableBreed(name: string) {
  const key = normalizeShopText(name);
  return searchAliases.get(key) ?? key;
}

// Catalogue titles are merchant-written labels, not arbitrary supplier tags.
// Derive a filter only from unique canonical names/explicit aliases, never
// from fuzzy substrings or a generic group name such as “retriever” or “corgi”.
const genericBreedWords = new Set(["vyzla", "black tan", "barak", "pes", "psik", "terier", "spic", "ovciak", "retriever", "chrt", "buldocek", "buldog", "corgi", "seter", "krizenec", "adoptovany pes", "spaniel", "pinč", "pinc"]);
const titleAliases = [
  ["labradorsky retriever", "labrador retriever", "labrador", "labradora", "labradorom", "labradorsky retriver"],
  ["zlaty retriever", "golden retriever", "zlateho retrievera", "zlatym retrieverom"],
  ["nemecky ovciak", "german shepherd", "nemeckym ovciakom", "nemeckeho ovciaka"],
  ["jazvecik", "dachshund", "jazvecika", "jazvecikom"],
  ["francuzsky buldocek", "french bulldog", "francuzsky buldog", "francuzskym buldockom", "francuzskeho buldocka"],
  ["anglicky buldog", "english bulldog"],
  ["border kolia", "border collie", "borderska kolia", "border koliou", "border kolie"],
  ["sibirsky husky", "siberian husky", "husky", "huskym", "sibirskym huskym"],
  ["australsky ovciak", "australian shepherd", "aussie", "australskym ovciakom", "australskeho ovciaka"],
  ["beagle", "bigl", "biglom", "bigla"],
  ["bernsky salasnicky pes", "bernese mountain dog", "bernskym salasnickym psom", "bernskeho salasnickeho psa"],
  ["dalmatinsky pes", "dalmatin", "dalmatinec", "dalmatinac", "dalmatincom", "dalmatinca"],
  ["rotvajler", "rottweiler", "rotvajlerom", "rotvajlera"],
  ["nemecky doberman", "doberman", "dobermann"],
  ["shiba", "shiba inu", "shibou"],
  ["akita", "akita inu", "japonska akita"],
  ["pudel", "poodle", "pudlom", "pudla"],
  ["cane corso", "cane corso italiano"],
  ["kavalier king charles spaniel", "cavalier king charles spaniel", "cavalier"],
  ["seltia shetlandsky ovciak", "shetlandsky ovciak", "shetland sheepdog", "seltia", "sheltie"],
  ["yorkshirsky terier", "yorksirsky terier", "yorkshire terier", "yorkshire terrier", "yorksir"],
  ["maltezsky psik", "maltezsky pes", "maltezak", "maltese"],
  ["bison frise", "bisonik", "bison", "bichon frise", "bichon a poil frise"],
  ["lagotto romagnolo", "lagotto", "romansky vodny pes"],
  ["belgicky ovciak", "belgicky ovciak malinois", "malinois", "belgicky ovciak groenendael", "groenendael"],
  ["xoloitzcuintle", "mexicky nahac", "xoloitzcuintli"],
  ["novoskotsky retriever", "nova scotia duck tolling retriever", "nova scotia toller", "toller"],
  ["taliansky stavac", "bracco italiano"],
  ["bourbonsky stavac", "braque du bourbonnais"],
  ["anglicky springerspaniel", "anglicky springer spaniel", "english springer spaniel"],
  ["svatobernardsky pes", "bernardin", "saint bernard"],
  ["cau cau", "chow chow"],
  ["sarpej", "shar pei", "sharpei"],
  ["vipet", "whippet"],
  ["airedalsky terier", "airedale terier", "airedale terrier"],
  ["jack russell terier", "jack russell terrier", "jack russell"],
  ["finsky laponsky pes", "finsky lapphund", "finnish lapphund"],
  ["svedsky vallhund", "svedsky valhund", "vastgotaspets"],
  ["nemecky spic", "nemecky spic trpaslici", "trpaslici spic", "pomeranian", "keeshond"],
  ["baset", "basset hound"],
  ["mops", "pug"],
  ["bloodhound", "svatohubertsky pes"],
  ["stafordsirsky bulterier", "staffordshire bull terrier"],
  ["welsh corgi pembroke", "corgi pembroke"],
  ["welsh corgi cardigan", "corgi cardigan"],
  ["anglicky koker spaniel", "anglicky kokerspaniel", "english cocker spaniel", "anglickeho kokerspaniela", "anglickym kokerspanielom"],
  ["australska kelpia", "australsky kelpie", "australian kelpie"],
  ["azavak", "azawakh"],
  ["nederlandse kooikerhondje", "kooikerhondje"],
  ["hladkosrsty retriever", "flat coated retriever"],
  ["rusky chrt barzoj", "barzoj", "borzoi"],
  ["rodezsky ridgeback", "rhodezsky ridgeback", "rhodesian ridgeback"],
  ["weimarsky stavac", "vajmarsky stavac", "weimaraner"],
  ["bradac", "stredny bradac", "standard schnauzer"],
  ["welsh corgi pembroke", "welsh corgiho pembroke", "welsh corgim pembroke"],
] as const;
function breedWords(value: string) {
  return normalizeShopText(value).replace(/[^a-z0-9]+/g, " ").trim().replace(/ +/g," ");
}
export function shopBreedTitleMatcher(atlas: readonly CanonicalBreedOption[]) {
  const candidates = new Map<string, Set<number>>();
  const add = (name: string, id: number) => {
    const term = breedWords(name);
    if (term.length < 3 || genericBreedWords.has(term)) return;
    const set = candidates.get(term) ?? new Set<number>();set.add(id);candidates.set(term,set);
  };
  for (const breed of atlas) {
    add(breed.name, breed.id);
    const main = breed.name.split("(")[0].trim();
    add(main,breed.id);
    for (const alt of breed.name.matchAll(/\(([^)]+)\)/g)) add(alt[1],breed.id);
    const keys = new Set([breedWords(breed.name),breedWords(main)]);
    for(const group of titleAliases) if(group.some(term=>keys.has(breedWords(term))))
      for(const term of group) add(term,breed.id);
  }
  // Longest names take priority (e.g. American Akita vs Akita); a term
  // mapping to two canonical options is NOT silently assigned to either.
  const terms = [...candidates.entries()].filter(([,ids])=>ids.size===1)
    .sort(([a],[b])=>b.length-a.length);
  return (title: string) => {
    let input = " " + breedWords(title) + " ";
    const seen = new Set<number>();
    for(const [term,ids] of terms) if(input.includes(" "+term+" ")) {
      for(const id of ids) seen.add(id);
      input = input.replaceAll(" "+term+" ", " ");
    }
    return [...seen];
  };
}

export function shopProductBreedSuggestion(
  match: (title: string) => number[], title: string, description: string, photoPersonalization: boolean,
) {
  const exact = match(title);
  if (exact.length || photoPersonalization) return exact;
  const graphicEvidence = description.match(/(?:portr[eé]t|kresb[auy]|ilustr[aá]ci[aeu]|mot[ií]v(?:om)?)(?:\s+plemena)?[^.!?\n]{1,110}/gi) ?? [];
  const candidates = [...new Set(graphicEvidence.flatMap(match))];
  // More than one possible breed from prose needs manual review.
  return candidates.length === 1 ? candidates : [];
}
