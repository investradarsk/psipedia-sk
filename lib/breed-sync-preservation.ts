import type { ManagedBreed, ManagedBreedInput } from "./breed-store";

/**
 * API clients may send only edited fields. Missing keys preserve current D1
 * values; explicit "" / [] in the editor can still intentionally clear values.
 */
export function mergeManagedBreedEdit(existing: ManagedBreed, patch: ManagedBreedInput): ManagedBreedInput {
  return {
    ...existing,
    ...patch,
    seo: patch.seo === undefined ? existing.seo : { ...existing.seo, ...(patch.seo ?? {}) },
    fciStandard: patch.fciStandard === undefined ? existing.fciStandard : { ...existing.fciStandard, ...(patch.fciStandard ?? {}) },
    editorial: patch.editorial === undefined ? existing.editorial : { ...existing.editorial, ...(patch.editorial ?? {}) },
  };
}
