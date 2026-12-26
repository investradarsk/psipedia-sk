import type { BodyFrame, BodyDetection } from "./dog-voice-body-client";
import type { Box, VocalEvent } from "./dog-voice-lab";
import { sceneNames } from "./dog-voice-body.ts";

function iou(a: Box, b: Box) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

// A track is only a locally unambiguous chain of overlapping detections.
// Competing candidates, gaps and scene cuts break the link in both directions.
export function trackDogs(samples: readonly BodyFrame[]): BodyFrame[] {
  let next = 1;
  const result: BodyFrame[] = [];
  for (const sample of samples) {
    const last = result.at(-1);
    const prev =
      last && !sample.cut && sample.at > last.at && sample.at - last.at <= 0.55 ? last.dogs : [];
    const matches = sample.dogs.map((d) => prev.filter((p) => iou(p.box, d.box) >= 0.25));
    const dogs = sample.dogs.map((dog, i) => {
      const candidate = matches[i][0];
      const clear =
        candidate &&
        matches[i].length === 1 &&
        matches.filter((list) => list.includes(candidate)).length === 1 &&
        !sample.dogs.some((other) => other !== dog && iou(other.box, dog.box) > 0.15) &&
        !prev.some((other) => other !== candidate && iou(other.box, candidate.box) > 0.15);
      return { ...dog, trackId: clear ? candidate.trackId : next++ };
    });
    result.push({ ...sample, dogs });
  }
  return result;
}

export function changedScene(previous: Uint8ClampedArray | undefined, current: Uint8ClampedArray) {
  if (!previous || previous.length !== current.length || !current.length) return false;
  let delta = 0;
  for (let i = 0; i < current.length; i += 4)
    for (let c = 0; c < 3; c++) delta += Math.abs(previous[i + c] - current[i + c]);
  return delta / (current.length * 0.75) > 43;
}

function relativeDistance(dogs: BodyDetection[]) {
  const [a, b] = dogs.map((d) => d.box);
  const scale = Math.sqrt((a.w * a.h + b.w * b.h) / 2);
  return Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) / scale;
}
export function pairTrend(frames: readonly BodyFrame[]) {
  if (frames.length < 3 || frames.some((f) => f.dogs.length !== 2)) return null;
  const ids = frames[0].dogs.map((d) => d.trackId);
  if (!ids[0] || !ids[1] || frames.some((f) => f.dogs.some((d) => !ids.includes(d.trackId))))
    return null;
  const distances = frames.map((f) => relativeDistance(f.dogs));
  if (!distances.every(Number.isFinite) || distances[0] <= 0) return null;
  const ratio = distances.at(-1)! / distances[0];
  const change = distances.slice(1).map((v, i) => v - distances[i]);
  if (ratio < 0.8 && change.every((d) => d <= 0.01)) return "Rozostup v obraze klesá";
  if (ratio > 1.25 && change.every((d) => d >= -0.01)) return "Rozostup v obraze rastie";
  return null;
}

// Coordinates expressed in the dog's own trunk frame remove common translation,
// roll and uniform zoom. Perspective and occlusion still matter.
export function bodyGeometry(dog: BodyDetection, aspect = 1) {
  const points = new Map(dog.anatomy?.points.map((p) => [p.id, p]));
  const neck = points.get(3),
    root = points.get(4);
  if (!neck || !root || !Number.isFinite(aspect) || aspect <= 0) return null;
  const dx = (neck.x - root.x) * aspect,
    dy = neck.y - root.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.03) return null;
  const local = (id: number) => {
    const p = points.get(id);
    if (!p) return null;
    const x = (p.x - neck.x) * aspect,
      y = p.y - neck.y;
    return {
      along: (x * dx + y * dy) / (length * length),
      across: (y * dx - x * dy) / (length * length),
    };
  };
  const nose = local(2);
  return {
    headAngle:
      nose && Math.hypot(nose.along, nose.across) > 0.08
        ? Math.round((Math.atan2(nose.across, nose.along) * 180) / Math.PI)
        : null,
    paws: [7, 10, 13, 16].map(local),
    axis: Math.round((Math.atan2(dy, dx) * 180) / Math.PI),
  };
}

export function poseChange(a: BodyDetection, b: BodyDetection, aspect = 1) {
  if (!a.trackId || a.trackId !== b.trackId) return null;
  const start = bodyGeometry(a, aspect),
    end = bodyGeometry(b, aspect);
  if (!start || !end) return null;
  const angle =
    start.headAngle !== null && end.headAngle !== null
      ? Math.abs(((end.headAngle - start.headAngle + 540) % 360) - 180)
      : null;
  const paws = start.paws.map((p, i) => {
    const q = end.paws[i];
    return p && q
      ? Math.round(100 * Math.hypot(p.along - q.along, p.across - q.across)) / 100
      : null;
  });
  return { angle, paws };
}

export function intervalSummary(frames: readonly BodyFrame[], start: number, end: number) {
  const group = frames.filter((f) => f.at >= start && f.at < end);
  if (!group.length) return "Bez vzorky";
  const visible = group.filter((f) => f.dogs.length);
  const names = [
    ...new Set(
      group.flatMap(
        (f) =>
          f.scene?.filter((s) => s.score >= 0.55 && s.kind !== "large-animal").map((s) => s.kind) ??
          [],
      ),
    ),
  ]
    .filter(
      (kind) =>
        group.filter((f) => f.scene?.some((o) => o.kind === kind && o.score >= 0.55)).length >= 2,
    )
    .map((kind) => sceneNames[kind]);
  const parts = [
    visible.length ? "Detekcia psa " + visible.length + "/" + group.length : "Pes nezachytený",
    ...names,
  ];
  const trend = pairTrend(group);
  if (trend) parts.push(trend);
  if (!group.some((f) => f.scene)) parts.push("okolie neoverené");
  return parts.join(" · ");
}

export function eventContext(frames: readonly BodyFrame[], event: VocalEvent, offset: number) {
  const start = offset + event.start,
    end = offset + event.end;
  return [
    intervalSummary(frames, start - 2, start),
    intervalSummary(frames, start, end),
    intervalSummary(frames, end, end + 2),
  ];
}

export function visualTimeline(frames: readonly BodyFrame[], offset: number, aspect: number) {
  return frames.map((f, i) => {
    const nearby = frames.slice(Math.max(0, i - 3), i + 1);
    const dogs = f.dogs.map((d) => {
      const previous = frames[i - 1]?.dogs.find((p) => p.trackId === d.trackId);
      return {
        track: d.trackId,
        posture: d.anatomy?.posture ?? null,
        points: d.anatomy?.points.map((p) => p.id) ?? [],
        geometry: bodyGeometry(d, aspect),
        change: previous ? poseChange(previous, d, aspect) : null,
      };
    });
    return {
      time: Math.max(0, f.at - offset),
      dogs,
      cut: Boolean(f.cut),
      trend: pairTrend(nearby),
      scene:
        f.scene?.filter((o) => o.kind !== "large-animal" && o.score >= 0.55).map((o) => o.kind) ??
        null,
    };
  });
}

// Compare equal-size, locally centred patches. Keep at most one patch in memory.
// Brightness fluctuations, tongue, rotation and occlusion can all change the patch.
export function patchDifference(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  if (a.length !== b.length || !a.length) return null;
  let mean = 0;
  for (let i = 0; i < a.length; i += 4) mean += a[i + 1] - b[i + 1];
  mean /= a.length / 4;
  let delta = 0;
  for (let i = 0; i < a.length; i += 4) delta += Math.abs(a[i + 1] - b[i + 1] - mean);
  return Math.round((delta / (a.length / 4)) * 10) / 10;
}

export function muzzleOverlap(frames: readonly BodyFrame[], start: number, end: number) {
  const windows = frames.filter(
    (f) =>
      f.at >= start &&
      f.at < end &&
      f.noseDelta != null &&
      f.deltaStart != null &&
      f.deltaStart >= start,
  );
  if (!windows.length) return null;
  return { intervals: windows.length, change: Math.max(...windows.map((f) => f.noseDelta!)) };
}
