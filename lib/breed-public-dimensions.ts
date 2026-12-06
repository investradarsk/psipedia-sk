import { combinedFciMeasurement, publicBreedMeasurement, type FciStandard } from "./breed-fci.ts";
import { resolvePublicBreedFacts } from "./breed-public-facts.mjs";
import { parseBreedControlledValues } from "./breed-workcopy-controlled.mjs";

export function visibleBreedMeasurements(
  row: { height?: string; weight: string; lifespan?: string; controlled_values_json: string | null },
  standard: FciStandard,
) {
  const cleanFallback = (text: string) => text.replace(/^\s*podľa\s+fci\b\s*:?\s*/iu, "");
  const height = cleanFallback(publicBreedMeasurement(
    row.height, "height", combinedFciMeasurement([standard.vyska_pes_cm, standard.vyska_suka_cm], "cm"),
  ));
  const weight = cleanFallback(publicBreedMeasurement(
    row.weight, "weight", combinedFciMeasurement([standard.hmotnost_pes_kg, standard.hmotnost_suka_kg], "kg"),
  ));
  // Same verified sidecar as the profile. A malformed receipt must not
  // prevent the public atlas from rendering all the other profiles.
  let controlled: ReturnType<typeof parseBreedControlledValues> | null = null;
  try {
    if (row.controlled_values_json) controlled = parseBreedControlledValues(row.controlled_values_json);
  } catch {
    // Use the published fallback until the receipt can be repaired.
  }
  const lifespan = publicBreedMeasurement(row.lifespan, "lifespan");
  const facts = resolvePublicBreedFacts({ height, weight, lifespan }, controlled);
  return { height: facts.height, weight: facts.weight, lifespan: facts.lifespan };
}

export function visibleBreedDimensions(
  row: Parameters<typeof visibleBreedMeasurements>[0],
  standard: FciStandard,
) {
  const { height, weight } = visibleBreedMeasurements(row, standard);
  return { height, weight };
}
