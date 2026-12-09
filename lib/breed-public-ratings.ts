/** Public breed ratings share labels, scale and missing-value handling. */
export const BREED_SUMMARY_RATINGS = [
  ["energy", "Energia"],
  ["trainability", "Trénovateľnosť"],
  ["family", "Rodina"],
] as const;

export const BREED_DETAIL_RATINGS = [
  ...BREED_SUMMARY_RATINGS,
  ["children", "Vzťah k deťom"],
  ["otherDogs", "Vzťah k iným psom"],
  ["apartment", "Vhodnosť do bytu"],
  ["grooming", "Náročnosť starostlivosti"],
  ["shedding", "Pĺznutie"],
  ["preyDrive", "Lovecký inštinkt"],
] as const;

type RatingDefinition = (typeof BREED_DETAIL_RATINGS)[number];
type RatingKey = RatingDefinition[0];

export function isPublicBreedRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

export function publicBreedRatings(
  breed: Partial<Record<RatingKey, unknown>>,
  definitions: readonly RatingDefinition[] = BREED_DETAIL_RATINGS,
): [string, number][] {
  return definitions.flatMap(([key, label]): [string, number][] => {
    const value = breed[key];
    return isPublicBreedRating(value) ? [[label, value]] : [];
  });
}
