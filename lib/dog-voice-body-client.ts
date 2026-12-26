import { seekVideo } from "./dog-voice-analysis-client";
import type { Box } from "./dog-voice-lab";
import { createCanineDetector } from "./dog-voice-detector-client";
import type { PostureFeatures } from "./dog-voice-body";
export type BodyDetection = { box: Box; score: number; posture?: PostureFeatures | null };
export type BodyFrame = { at: number; dogs: BodyDetection[] };
function sameRegion(a: Box, b: Box) {
  const overlap =
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  // Suppress a clipped tile duplicate as well as a nearly identical box.
  return overlap / Math.max(1e-8, Math.min(a.w * a.h, b.w * b.h)) > 0.7;
}
/**
 * Silhouette features of one detected dog, measured locally on a small
 * canvas. The background colour model comes from the crop border; when the
 * dog does not separate cleanly, maskQuality stays low and the interpreter
 * refuses to guess a posture.
 */
export function measurePosture(
  media: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  box: Box,
): PostureFeatures | null {
  const sx = Math.max(0, (box.x - box.w * 0.04) * width);
  const sy = Math.max(0, (box.y - box.h * 0.04) * height);
  const sw = Math.min(width - sx, box.w * 1.08 * width);
  const sh = Math.min(height - sy, box.h * 1.08 * height);
  if (sw < 24 || sh < 24) return null;
  const scale = Math.min(1, 128 / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(media, sx, sy, sw, sh, 0, 0, w, h);
  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
  // Two-means colour clustering: a varied background (grass, floor) defeats
  // a single border-colour threshold, while the dog usually forms the
  // cluster that touches the crop border least.
  const count = w * h;
  const byLuminance = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) =>
      pixels[a * 4] +
      pixels[a * 4 + 1] +
      pixels[a * 4 + 2] -
      (pixels[b * 4] + pixels[b * 4 + 1] + pixels[b * 4 + 2]),
  );
  const centers = [
    byLuminance[Math.floor(count / 10)],
    byLuminance[Math.floor((9 * count) / 10)],
  ].map((i) => [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]]);
  const assign = new Uint8Array(count);
  for (let iteration = 0; iteration < 10; iteration++) {
    const sums = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (let i = 0; i < count; i++) {
      const distance = centers.map(
        (center) =>
          (pixels[i * 4] - center[0]) ** 2 +
          (pixels[i * 4 + 1] - center[1]) ** 2 +
          (pixels[i * 4 + 2] - center[2]) ** 2,
      );
      const cluster = distance[0] <= distance[1] ? 0 : 1;
      assign[i] = cluster;
      sums[cluster][0] += pixels[i * 4];
      sums[cluster][1] += pixels[i * 4 + 1];
      sums[cluster][2] += pixels[i * 4 + 2];
      sums[cluster][3]++;
    }
    for (let cluster = 0; cluster < 2; cluster++)
      if (sums[cluster][3])
        centers[cluster] = [0, 1, 2].map((channel) => sums[cluster][channel] / sums[cluster][3]);
  }
  const borderIndexes: number[] = [];
  for (let x = 0; x < w; x++) borderIndexes.push(x, w + x, (h - 2) * w + x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) borderIndexes.push(y * w, y * w + 1, y * w + w - 2, y * w + w - 1);
  const borderShare = [0, 1].map(
    (cluster) =>
      borderIndexes.filter((i) => assign[i] === cluster).length / Math.max(1, borderIndexes.length),
  );
  const foregroundCluster = borderShare[0] <= borderShare[1] ? 0 : 1;
  const separation = Math.hypot(
    centers[0][0] - centers[1][0],
    centers[0][1] - centers[1][1],
    centers[0][2] - centers[1][2],
  );
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
  const mask = new Uint8Array(count);
  let foreground = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (assign[y * w + x] === foregroundCluster) {
        mask[y * w + x] = 1;
        foreground++;
        sumX += x;
        sumY += y;
      }
    }
  if (!foreground) return null;
  const rowExtent = (y: number) => {
    let left = -1;
    let right = -1;
    let count = 0;
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (left < 0) left = x;
        right = x;
        count++;
      }
    return count >= Math.max(2, w * 0.02) ? { left, right, width: (right - left + 1) / w } : null;
  };
  const bandWidth = (from: number, to: number) => {
    const widths: number[] = [];
    for (let y = Math.floor(h * from); y < Math.ceil(h * to); y++) {
      const extent = rowExtent(y);
      if (extent) widths.push(extent.width);
    }
    return widths.length ? median(widths) : 0;
  };
  const centroidX = sumX / foreground / w;
  const centroidY = sumY / foreground / h;
  let headSumX = 0;
  let headCount = 0;
  for (let y = 0; y < h * 0.25; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        headSumX += x;
        headCount++;
      }
  let legGap = 0;
  {
    let left = w;
    let right = -1;
    const columnHas = new Uint8Array(w);
    for (let y = Math.floor(h * 0.78); y < h; y++)
      for (let x = 0; x < w; x++)
        if (mask[y * w + x]) {
          columnHas[x] = 1;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
    if (right > left) {
      let empty = 0;
      for (let x = left; x <= right; x++) if (!columnHas[x]) empty++;
      legGap = empty / (right - left + 1);
    }
  }
  let tailReach = 0;
  let tailY = 0.5;
  {
    const coreLefts: number[] = [];
    const coreRights: number[] = [];
    for (let y = Math.floor(h * 0.4); y < Math.ceil(h * 0.6); y++) {
      const extent = rowExtent(y);
      if (extent) {
        coreLefts.push(extent.left);
        coreRights.push(extent.right);
      }
    }
    if (coreLefts.length) {
      const coreLeft = median(coreLefts);
      const coreRight = median(coreRights);
      for (let y = Math.floor(h * 0.3); y < Math.ceil(h * 0.9); y++) {
        const extent = rowExtent(y);
        if (!extent) continue;
        const reach = Math.max(coreLeft - extent.left, extent.right - coreRight) / w;
        if (reach > tailReach) {
          tailReach = reach;
          tailY = y / h;
        }
      }
    }
  }
  const fill = foreground / (w * h);
  const maskQuality = Math.max(
    0,
    Math.min(1, Math.min(1, separation / 160) * 0.7 + (1 - borderShare[foregroundCluster]) * 0.3),
  );
  return {
    aspect: (box.h * height) / Math.max(box.w * width, 1e-6),
    fill,
    topWidth: bandWidth(0.08, 0.28),
    midWidth: bandWidth(0.4, 0.6),
    baseWidth: bandWidth(0.72, 0.92),
    centroidX,
    centroidY,
    headOffsetX: headCount ? headSumX / headCount / w - centroidX : 0,
    legGap,
    tailReach: Math.max(0, tailReach),
    tailY,
    maskQuality,
  };
}

export async function inspectBodyMedia(
  media: HTMLImageElement | HTMLVideoElement,
  signal: AbortSignal,
  progress: (value: number) => void,
  offset = 0,
  maxDuration = 30,
): Promise<BodyFrame[]> {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const detector = await createCanineDetector();
  const result: BodyFrame[] = [];
  try {
    const isVideo = media instanceof HTMLVideoElement;
    const duration = isVideo ? Math.min(media.duration - offset, 30, maxDuration) : 0;
    const width = isVideo ? media.videoWidth : media.naturalWidth;
    const height = isVideo ? media.videoHeight : media.naturalHeight;
    if (!width || !height || !Number.isFinite(duration))
      throw new Error("Záznam sa nepodarilo načítať.");
    const count = isVideo ? Math.max(1, Math.ceil(duration * 2)) : 1;
    for (let i = 0; i < count; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const at = offset + i / 2;
      if (isVideo) await seekVideo(media, at, signal);
      // Wide clips often contain dogs far apart. An additional overlapping
      // two-tile pass preserves more detail than shrinking the full scene.
      const collect = async (
        source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
        sw: number,
        xOffset: number,
      ) =>
        (await detector.detect(source)).map(({ box, score }) => ({
          box: { x: (xOffset + box.x * sw) / width, y: box.y, w: (box.w * sw) / width, h: box.h },
          score,
        }));
      const candidates = await collect(media, width, 0);
      if (width / height > 2.2 && candidates.length < 2) {
        const tile = document.createElement("canvas");
        const sw = Math.ceil(width * 0.55);
        tile.width = Math.min(640, sw);
        tile.height = Math.round((tile.width * height) / sw);
        const ctx = tile.getContext("2d");
        if (ctx) {
          for (const x of [0, width - sw]) {
            ctx.drawImage(media, x, 0, sw, height, 0, 0, tile.width, tile.height);
            candidates.push(...(await collect(tile, sw, x)));
          }
        }
      }
      const dogs: BodyDetection[] = [];
      for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
        if (dogs.some((d) => sameRegion(d.box, candidate.box))) continue;
        dogs.push(candidate);
        if (dogs.length === 5) break;
      }
      for (const dog of dogs) dog.posture = measurePosture(media, width, height, dog.box);
      const previous = result.at(-1);
      if (previous && dogs.length === 1 && previous.dogs.length === 1 && dogs[0].posture) {
        const a = previous.dogs[0].box;
        const b = dogs[0].box;
        dogs[0].posture.movement = Math.hypot(
          a.x + a.w / 2 - b.x - b.w / 2,
          a.y + a.h / 2 - b.y - b.h / 2,
        );
      }
      result.push({ at, dogs });
      progress(Math.round((100 * (i + 1)) / count));
    }
    return result;
  } finally {
    try {
      detector.close();
    } catch {
      /* failed graphics context */
    }
  }
}
