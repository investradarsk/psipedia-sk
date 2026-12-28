import { bodyGeometry } from "./dog-communication-motion.ts";
import type { BodyFrame } from "./dog-voice-body-client";

const changes = {
  stand: { sit: "Pes si sadá", lie: "Pes si líha", stand: null },
  sit: { stand: "Pes vstáva zo sedu", lie: "Pes si líha zo sedu", sit: null },
  lie: { stand: "Pes vstáva z ľahu", sit: "Pes sa z ľahu posadí", lie: null },
};

// Use a side view and the torso axis so panning, scale and left/right facing
// do not reverse the sign. This is projected motion, not gaze or intent.
function headPosition(frame: BodyFrame) {
  const dog = frame.dogs[0];
  const aspect = frame.imageAspect;
  if (!aspect || dog.score < 0.55) return null;
  const points = dog.anatomy?.points ?? [];
  if (![2, 3, 4].every((id) => points.some((p) => p.id === id && p.score >= 0.6))) return null;
  const pose = bodyGeometry(dog, aspect);
  if (
    !pose ||
    pose.headAngle === null ||
    !Number.isFinite(pose.headAngle) ||
    Math.abs(pose.headAngle) > 75
  )
    return null;
  const facing = Math.abs(pose.axis) > 90 ? -1 : 1;
  const tilt = pose.axis - (facing === 1 ? 0 : Math.sign(pose.axis) * 180);
  if (Math.abs(tilt) > 35) return null;
  return { facing, tilt, angle: pose.headAngle * facing };
}

/** Require two observations on either side of one change. Only the interval
 * between the last old and first new sample may overlap the requested time. */
export function movementCaption(frames: readonly BodyFrame[], start: number, end: number) {
  const local = frames.filter((f) => f.at >= start - 0.85 && f.at <= end + 0.85);
  const id = local[0]?.dogs[0]?.trackId;
  if (
    !id ||
    local.length < 4 ||
    local.some(
      (f, i) =>
        f.dogs.length !== 1 ||
        f.dogs[0].trackId !== id ||
        !(f.dogs[0].score >= 0.55) ||
        f.imageAspect !== local[0].imageAspect ||
        (i > 0 && (f.cut || f.at <= local[i - 1].at || f.at - local[i - 1].at > 0.55)),
    )
  )
    return null;

  const poses = local.map((f) => f.dogs[0].anatomy?.posture);
  const before = poses[0],
    after = poses.at(-1);
  const overlaps = (i: number) => local[i - 1].at < end && local[i].at > start;
  if (before && after && before !== after) {
    const split = poses.findIndex((p) => p !== before);
    if (
      split >= 2 &&
      split <= poses.length - 2 &&
      overlaps(split) &&
      poses.slice(split).every((p) => p === after) &&
      local[split - 1].at - local[0].at >= 0.1 &&
      local.at(-1)!.at - local[split].at >= 0.1
    )
      return changes[before][after];
    return null;
  }

  if (new Set(poses.filter(Boolean)).size > 1) return null;
  const heads = local.map(headPosition);
  const valid = heads.filter((h) => h !== null);
  if (valid.length !== local.length || valid.some((h) => h.facing !== valid[0].facing)) return null;
  const tilts = valid.map((h) => h.tilt);
  if (Math.max(...tilts) - Math.min(...tilts) > 12) return null;
  const angles = valid.map((h) => h.angle);
  const last = angles.length - 1;
  if (Math.abs(angles[0] - angles[1]) > 10 || Math.abs(angles[last] - angles[last - 1]) > 10)
    return null;
  const delta = (angles[last] + angles[last - 1] - angles[0] - angles[1]) / 2;
  if (Math.abs(delta) < 25) return null;
  let during = 0;
  for (let i = 1; i <= last; i++) {
    const step = (angles[i] - angles[i - 1]) * Math.sign(delta);
    if (step < -8) return null;
    if (overlaps(i)) during += step;
  }
  if (during < 15 || during < Math.abs(delta) / 2) return null;
  return delta > 0 ? "Pes skláňa hlavu" : "Pes dvíha hlavu";
}
