/**
 * An anatomical observation is not an emotion. AP-10K's 17 landmarks are
 * documented by Yu et al. (2021). Extension landmarks require independent
 * labels and validation. Missing parts stay explicitly unknown.
 */
export const ap10kDogLandmarks = [
  "left_eye",
  "right_eye",
  "nose",
  "neck",
  "root_of_tail",
  "left_shoulder",
  "left_elbow",
  "left_front_paw",
  "right_shoulder",
  "right_elbow",
  "right_front_paw",
  "left_hip",
  "left_knee",
  "left_back_paw",
  "right_hip",
  "right_knee",
  "right_back_paw",
] as const;
export const extendedDogLandmarks = [
  "left_ear_base",
  "left_ear_tip",
  "right_ear_base",
  "right_ear_tip",
  "upper_lip",
  "lower_lip",
  "jaw",
  "tail_mid",
  "tail_tip",
] as const;
export type DogLandmarkName =
  | (typeof ap10kDogLandmarks)[number]
  | (typeof extendedDogLandmarks)[number];
export type DogLandmark = {
  x: number;
  y: number;
  score: number;
  visible: boolean;
  source: "validated-model" | "human";
};
export type DogLandmarkMap = Partial<Record<DogLandmarkName, DogLandmark>>;
export const anatomyRegions = [
  { id: "eyes", name: "Oči a orientácia hlavy", keys: ["left_eye", "right_eye", "nose", "neck"] },
  {
    id: "ears",
    name: "Uši",
    keys: ["left_ear_base", "left_ear_tip", "right_ear_base", "right_ear_tip"],
  },
  { id: "mouth", name: "Papuľa a čeľusť", keys: ["nose", "upper_lip", "lower_lip", "jaw"] },
  {
    id: "trunk",
    name: "Krk, trup a bedrá",
    keys: ["neck", "left_shoulder", "right_shoulder", "left_hip", "right_hip"],
  },
  {
    id: "forelegs",
    name: "Predné končatiny",
    keys: [
      "left_shoulder",
      "left_elbow",
      "left_front_paw",
      "right_shoulder",
      "right_elbow",
      "right_front_paw",
    ],
  },
  {
    id: "hindlegs",
    name: "Zadné končatiny",
    keys: ["left_hip", "left_knee", "left_back_paw", "right_hip", "right_knee", "right_back_paw"],
  },
  { id: "tail", name: "Chvost", keys: ["root_of_tail", "tail_mid", "tail_tip"] },
] as const satisfies readonly { id: string; name: string; keys: readonly DogLandmarkName[] }[];

function valid(point: DogLandmark | undefined, minScore: number): point is DogLandmark {
  return (
    !!point &&
    point.visible &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    point.x >= 0 &&
    point.x <= 1 &&
    point.y >= 0 &&
    point.y <= 1 &&
    (point.source === "human" ||
      (point.source === "validated-model" &&
        Number.isFinite(point.score) &&
        point.score >= minScore))
  );
}

export function inspectAnatomy(points: DogLandmarkMap, minScore: number) {
  // The caller must calibrate the per-model score gate on holdout data.
  if (!Number.isFinite(minScore) || minScore < 0 || minScore > 1)
    throw new RangeError("Invalid landmark score threshold");
  return anatomyRegions.map((region) => {
    const visible: DogLandmarkName[] = region.keys.filter((key) => valid(points[key], minScore));
    return {
      id: region.id,
      label: region.name,
      visible,
      missing: region.keys.filter((key) => !visible.includes(key)),
      completeness:
        visible.length === region.keys.length ? "complete" : visible.length ? "partial" : "unknown",
    };
  });
}
