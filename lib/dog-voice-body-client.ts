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
    for (let i = 0; i < count; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      const at = offset + i / 2;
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
      progress(Math.round((100 * (i + 1)) / count));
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
