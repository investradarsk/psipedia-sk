import type { Box } from "./dog-voice-lab";

export type CanineDetection = { box: Box; score: number };
export type Candidate = CanineDetection & { view: number };
export type Tile = [number, number, number, number];
export const sceneClasses = [
  "person",
  "horse",
  "cat",
  "sheep",
  "cow",
  "bird",
  "bicycle",
  "car",
  "motorcycle",
  "truck",
  "bus",
  "sports ball",
  "frisbee",
  "bowl",
  "bench",
  "chair",
  "backpack",
] as const;
export type SceneClass = (typeof sceneClasses)[number] | "large-animal";
export type SceneObject = { kind: SceneClass; box: Box; score: number };

export type SceneCandidate = SceneObject & { view: number };


function overlap(a: Box, b: Box) {
  const area =
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return area / Math.max(1e-8, Math.min(a.w * a.h, b.w * b.h));
}

/**
 * Merge full-frame and tiled-crop candidates. A weak detection (below 0.45,
 * e.g. a dog partly hidden behind a fence) is accepted only when an
 * independent overlapping view corroborates it; a lone weak hit is dropped
 * so lowering the rescue threshold does not invent dogs.
 */
export function mergeCanineCandidates(candidates: Candidate[]): CanineDetection[] {
  const selected: CanineDetection[] = [];
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score)) {
    if (selected.some((other) => overlap(other.box, candidate.box) > 0.7)) continue;
    const supported = candidates.some(
      (other) =>
        other.view !== candidate.view &&
        other.score >= 0.3 &&
        overlap(other.box, candidate.box) > 0.65,
    );
    if (candidate.score < 0.45 && !supported) continue;
    selected.push({ box: candidate.box, score: candidate.score });
    if (selected.length === 5) break;
  }
  return selected;
}

/** Rescue tiling runs whenever the full frame has no confident dog. */
export function needsOccludedRescue(full: CanineDetection[]): boolean {
  return !full.some((x) => x.score >= 0.65);
}

export function tilePlan(width: number, height: number, detailed: boolean): Tile[] {
  if (height > width * 1.25)
    return [
      [0, 0, 1, 0.65],
      [0, 0.35, 1, 0.65],
      [0, 0.22, 0.7, 0.54],
      [0.3, 0.22, 0.7, 0.54],
      [0, 0.4, 0.6, 0.35],
      [0.4, 0.4, 0.6, 0.35],
    ];
  if (width > height * 1.75)
    return [
      [0, 0, 0.6, 1],
      [0.4, 0, 0.6, 1],
      [0.2, 0, 0.6, 1],
      [0, 0, 0.5, 0.75],
      [0.5, 0.25, 0.5, 0.75],
    ];
  return detailed
    ? [
        [0, 0, 0.65, 0.65],
        [0.35, 0, 0.65, 0.65],
        [0, 0.35, 0.65, 0.65],
        [0.35, 0.35, 0.65, 0.65],
        [0.175, 0.175, 0.65, 0.65],
      ]
    : [
        [0, 0, 0.75, 0.75],
        [0.25, 0.25, 0.75, 0.75],
        [0.25, 0, 0.75, 0.75],
        [0, 0.25, 0.75, 0.75],
      ];
}

/** Distinct candidate boxes can cover one dog's head and body after crop rescue.
 * Confirm duplicate anatomy using the nose plus a second coincident head point
 * in original-image coordinates, not overlap alone. Do not invent missing
 * landmarks, blend poses, or merge nearby dogs with distinct noses.
 */
export function reconcileCanineAnatomy<
  T extends CanineDetection & {
    anatomy?: { points: readonly { id: number; x: number; y: number; score: number }[] };
  },
>(detections: readonly T[], aspect: number): T[] {
  if (!Number.isFinite(aspect) || aspect <= 0) return [...detections];
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const diagonal = (box: Box) => Math.hypot(box.w * aspect, box.h);
  function sameHead(a: T, b: T) {
    if (overlap(a.box, b.box) < 0.35) return false;
    const scale = Math.min(diagonal(a.box), diagonal(b.box));
    if (!Number.isFinite(scale) || scale <= 0) return false;
    const point = (dog: T, id: number) =>
      dog.anatomy?.points.find(
        (p) => p.id === id && p.score >= 0.55 && Number.isFinite(p.x) && Number.isFinite(p.y),
      );
    const near = (id: number, ratio: number) => {
      const first = point(a, id);
      const second = point(b, id);
      return Boolean(first && second && distance(first, second) <= scale * ratio);
    };
    return near(2, 0.12) && [0, 1, 3].some((id) => near(id, 0.15));
  }
  const retained: T[] = [];
  for (const candidate of [...detections].sort((a, b) => b.score - a.score)) {
    if (!retained.some((other) => sameHead(other, candidate))) retained.push(candidate);
  }
  return retained;
}

/** Map crop-local object geometry back to original image coordinates. */
export function projectSceneCandidate(
  object: SceneObject, tile: Tile, view: number,
): SceneCandidate {
  const [x, y, w, h] = tile;
  const b = object.box;
  return { ...object, view, box: { x: x + b.x * w, y: y + b.y * h, w: b.w * w, h: b.h * h } };
}

/** Keep full-frame evidence; add crop-only actors only when independent
 * overlapping views corroborate their location. Never promote a weak or
 * conflicting livestock label into a definite species. Scores are original
 * detector scores, not calibrated probabilities.
 */
export function mergeSceneCandidates(candidates: readonly SceneCandidate[]): SceneObject[] {
  const livestock = (kind: SceneClass) => ["horse", "cow", "sheep", "large-animal"].includes(kind);
  const sameObject = (a: SceneCandidate, b: SceneCandidate) =>
    overlap(a.box, b.box) >= 0.65 &&
    Math.min(a.box.w * a.box.h, b.box.w * b.box.h) /
      Math.max(1e-8, a.box.w * a.box.h, b.box.w * b.box.h) >= 0.3;
  const compatible = (a: SceneCandidate, b: SceneCandidate) =>
    a.kind === b.kind || (livestock(a.kind) && livestock(b.kind));
  const selected: SceneCandidate[] = [];
  for (const candidate of [...candidates].sort((a, b) => b.score - a.score)) {
    if (selected.some((other) => compatible(other, candidate) && sameObject(other, candidate)))
      continue;
    const matches = candidates.filter(
      (other) => other !== candidate && compatible(other, candidate) && sameObject(other, candidate),
    );
    const independent = matches.filter((other) => other.view !== candidate.view);
    if (candidate.view !== 0 && !independent.length) continue;
    if (candidate.score < (candidate.kind === "large-animal" ? 0.4 : 0.55)) continue;
    const ambiguous =
      livestock(candidate.kind) &&
      (candidate.kind === "large-animal" ||
        matches.some((m) => m.kind !== candidate.kind && m.kind !== "large-animal") ||
        (candidate.view !== 0 &&
          !independent.some((m) => m.kind === candidate.kind && m.score >= 0.55)));
    selected.push({ ...candidate, kind: ambiguous ? "large-animal" : candidate.kind });
  }
  return selected.slice(0, 20).map(({ kind, box, score }) => ({ kind, box, score }));
}
