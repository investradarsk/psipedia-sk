import type { Box } from "./dog-voice-lab";
import type { FacePoint } from "./dog-voice-face-client";

// Face motion uses all 30 eye, nose and lower contour points. Spend at
// most one extra mirrored pair on a near miss, never on a sparse face.
export function needsSecondScale(points: readonly FacePoint[]) {
  const stable = points.filter((p) => p.id >= 16 && p.id < 46 && p.agreement <= 0.06);
  return stable.length >= 26 && stable.length < 30;
}

// Both views use source coordinates. Keep the primary detection intact.
// A more stable alternate can replace a borderline point only when the two
// scales also agree spatially. Never fill in missing or occluded landmarks.
export function combineFaceScales(
  primary: readonly FacePoint[],
  extra: readonly FacePoint[],
  box: Box,
) {
  if (!(box.w > 0 && box.h > 0)) return [...primary];
  const map = new Map(extra.map((p) => [p.id, p]));
  const distance = (a: FacePoint, b: FacePoint) =>
    Math.hypot((a.x - b.x) / box.w, (a.y - b.y) / box.h);
  const anchors = primary.filter((p) => p.id >= 16 && p.agreement <= 0.06);
  const matches = anchors.filter((p) => {
    const q = map.get(p.id);
    return q && q.agreement <= 0.06 && distance(p, q) <= 0.035;
  });
  if (matches.length < 24) return [...primary];
  return primary.map((p) => {
    const q = map.get(p.id);
    if (
      p.id < 16 ||
      p.agreement <= 0.06 ||
      !q ||
      !(q.agreement <= 0.04) ||
      !(distance(p, q) <= 0.025)
    )
      return p;
    return { ...q, agreement: Math.max(q.agreement, distance(p, q)) };
  });
}
