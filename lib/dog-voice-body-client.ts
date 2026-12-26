import { seekVideo } from "./dog-voice-analysis-client";
import type { Box } from "./dog-voice-lab";
import { createCanineDetector, type SceneObject } from "./dog-voice-detector-client";
import { createAnatomyAnalyzer, type Anatomy } from "./dog-voice-anatomy-client";
export type BodyDetection = { box: Box; score: number; anatomy?: Anatomy };
export type BodyFrame = { at: number; dogs: BodyDetection[]; scene?: SceneObject[] | null };
export async function inspectBodyMedia(
  media: HTMLImageElement | HTMLVideoElement,
  signal: AbortSignal,
  progress: (value: number) => void,
  offset = 0,
  maxDuration = 30,
  soundTimes: readonly number[] = [],
): Promise<BodyFrame[]> {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const detector = await createCanineDetector(true);
  const result: BodyFrame[] = [];
  let anatomy: Awaited<ReturnType<typeof createAnatomyAnalyzer>> | null = null;
  let anatomyFailed = false;
  try {
    const isVideo = media instanceof HTMLVideoElement;
    const duration = isVideo ? Math.min(media.duration - offset, 30, maxDuration) : 0;
    const width = isVideo ? media.videoWidth : media.naturalWidth;
    const height = isVideo ? media.videoHeight : media.naturalHeight;
    if (!width || !height || !Number.isFinite(duration))
      throw new Error("Záznam sa nepodarilo načítať.");
    const count = isVideo ? Math.max(1, Math.ceil(duration * 2)) : 1;
    const times = Array.from({ length: count }, (_, i) => i / 2);
    // Keep the regular samples and add a bounded number at short calls between them.
    for (const t of soundTimes.slice(0, 12)) {
      if (isVideo && t >= 0 && t < duration - 0.03 && times.every((at) => Math.abs(at - t) > 0.1))
        times.push(t);
    }
    times.sort((a, b) => a - b);
    for (let i = 0; i < times.length; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const at = offset + times[i];
      if (isVideo) await seekVideo(media, at, signal);
      const dogs: BodyDetection[] = await detector.detect(media);
      const scene = detector.scene?.() ?? null;
      if (dogs.length && !anatomy && !anatomyFailed) {
        try {
          anatomy = await createAnatomyAnalyzer();
        } catch {
          anatomyFailed = true;
        }
      }
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      // Analyze each detected dog separately. No inferred identity between frames.
      if (anatomy)
        for (const dog of dogs) {
          if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
          try {
            dog.anatomy = await anatomy.analyze(media, dog.box);
          } catch {
            /* do not fabricate anatomy when inference fails */
          }
        }
      result.push({ at, dogs, scene });
      progress(Math.round((100 * (i + 1)) / times.length));
    }
    return result;
  } finally {
    try {
      await anatomy?.close();
    } catch {
      /* released runtime */
    }
    try {
      detector.close();
    } catch {
      /* failed graphics context */
    }
  }
}
