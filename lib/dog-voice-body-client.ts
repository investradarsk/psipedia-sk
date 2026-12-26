import { seekVideo } from "./dog-voice-analysis-client";
import type { Box } from "./dog-voice-lab";
export type BodyDetection = { box: Box; score: number };
export type BodyFrame = { at: number; dogs: BodyDetection[] };
function sourceWidth(media: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement) {
  return media instanceof HTMLImageElement
    ? media.naturalWidth
    : media instanceof HTMLVideoElement
      ? media.videoWidth
      : media.width;
}
function sourceHeight(media: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement) {
  return media instanceof HTMLImageElement
    ? media.naturalHeight
    : media instanceof HTMLVideoElement
      ? media.videoHeight
      : media.height;
}
function sameRegion(a: Box, b: Box) {
  const overlap =
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  // Suppress a clipped tile duplicate as well as a nearly identical box.
  return overlap / Math.max(1e-8, Math.min(a.w * a.h, b.w * b.h)) > 0.7;
}
export async function inspectBodyMedia(
  media: HTMLImageElement | HTMLVideoElement,
  signal: AbortSignal,
  progress: (value: number) => void,
  offset = 0,
  maxDuration = 30,
): Promise<BodyFrame[]> {
  const { ObjectDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const fileset = await FilesetResolver.forVisionTasks("/models/dog-lab/runtime/vision");
  const detector = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: "/models/dog-lab/efficientdet_lite0_int8.tflite",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    categoryAllowlist: ["dog"],
    scoreThreshold: 0.35,
    maxResults: 5,
  });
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
      const collect = (
        source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
        sw: number,
        xOffset: number,
      ) =>
        detector.detect(source).detections.flatMap((d) => {
          const b = d.boundingBox;
          if (!b) return [];
          const x = Math.max(0, (xOffset + (b.originX * sw) / sourceWidth(source)) / width);
          const y = Math.max(0, b.originY / sourceHeight(source));
          const w = Math.min(1 - x, (b.width * sw) / sourceWidth(source) / width);
          const h = Math.min(1 - y, b.height / sourceHeight(source));
          if (w <= 0 || h <= 0) return [];
          return [{ box: { x, y, w, h }, score: d.categories[0]?.score ?? 0 }];
        });
      const candidates = collect(media, width, 0);
      if (width / height > 2.2 && candidates.length < 2) {
        const tile = document.createElement("canvas");
        const sw = Math.ceil(width * 0.55);
        tile.width = Math.min(640, sw);
        tile.height = Math.round((tile.width * height) / sw);
        const ctx = tile.getContext("2d");
        if (ctx) {
          for (const x of [0, width - sw]) {
            ctx.drawImage(media, x, 0, sw, height, 0, 0, tile.width, tile.height);
            candidates.push(...collect(tile, sw, x));
          }
        }
      }
      const dogs: BodyDetection[] = [];
      for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
        if (dogs.some((d) => sameRegion(d.box, candidate.box))) continue;
        dogs.push(candidate);
        if (dogs.length === 5) break;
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
