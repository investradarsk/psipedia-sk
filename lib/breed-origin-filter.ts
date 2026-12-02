import { BREED_ORIGIN_COUNTRIES } from "./breed-controlled-fields.mjs";
import { normalizeBreedSearchText } from "./breed-fci.ts";

const countryLabels = new Map(
  [
    ...BREED_ORIGIN_COUNTRIES,
    "Cyprus",
    "Čierna Hora",
    "Grónsko",
    "Mali",
    "Malta",
    "Severné Macedónsko",
  ].map((country) => [normalizeBreedSearchText(country), country]),
);

for (const alias of ["Anglicko", "Škótsko", "Wales", "Veľká Británia", "Spojené kráľovstvo"]) {
  countryLabels.set(normalizeBreedSearchText(alias), "Spojené kráľovstvo");
}
countryLabels.set("macedonsko", "Severné Macedónsko");

function countryLabel(value: string) {
  return countryLabels.get(normalizeBreedSearchText(value));
}

function originSegmentLabels(segment: string): string[] {
  const clean = segment
    .replace(/\s*\([^)]*\)/g, "")
    .split(/\s+[–—]\s+/u)[0]
    .trim();
  const exact = countryLabel(clean);
  if (exact) return [exact];
  return clean.split(/\s+a\s+|\s*\/\s*/u).flatMap((part) => {
    const label = countryLabel(part);
    return label ? [label] : [];
  });
}

/** Structured values take precedence. Legacy notes and FCI patronage remain profile text. */
export function breedOriginFilterLabels(origin: string, countries: readonly string[] = []) {
  const structured = countries.flatMap((country) => {
    const label = countryLabel(country);
    return label ? [label] : [];
  });
  const labels = structured.length
    ? structured
    : origin.split(";")[0].split(",").flatMap(originSegmentLabels);
  return [...new Set(labels)];
}
