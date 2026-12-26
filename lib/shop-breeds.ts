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
  if (ids.length === saved.size && ids.every((id) => saved.has(id))) return previous;
  if (!atlas) throw Error("Atlas plemien sa nepodarilo overiť. Obnovte stránku a skúste znova.");
  const allowed = new Set(atlas.map((b) => b.id));
  if (ids.some((id) => !allowed.has(id)))
    throw Error("Niektoré plemená už nie sú v atlase. Skontrolujte výber.");
  return ids.length ? ids : undefined;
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
