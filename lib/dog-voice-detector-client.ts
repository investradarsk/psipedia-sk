import type { Box } from "./dog-voice-lab";
import {
  mergeCanineCandidates,
  needsOccludedRescue,
  tilePlan,
  type Candidate,
  type CanineDetection,
  sceneClasses,
  type SceneClass,
  type SceneObject,
  type SceneCandidate,
  mergeSceneCandidates,
  projectSceneCandidate,
} from "./dog-voice-detector.ts";

export { mergeCanineCandidates, type CanineDetection };
export { sceneClasses, type SceneClass, type SceneObject } from "./dog-voice-detector.ts";
type Media = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
export type CanineDetector = {
  detect: (media: Media) => Promise<CanineDetection[]>;
  close: () => void;
  /** Other objects from the last inference; null means unavailable. */
  scene?: () => SceneObject[] | null;
};

const ROOT = "/models/dog-lab";
function size(media: Media) {
  return media instanceof HTMLVideoElement
    ? [media.videoWidth, media.videoHeight]
    : media instanceof HTMLImageElement
      ? [media.naturalWidth, media.naturalHeight]
      : [media.width, media.height];
}

function normalizedBox(x: number, y: number, w: number, h: number, width: number, height: number) {
  if (![x, y, w, h, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const left = Math.max(0, Math.min(1, x / width));
  const top = Math.max(0, Math.min(1, y / height));
  const right = Math.max(left, Math.min(1, (x + w) / width));
  const bottom = Math.max(top, Math.min(1, (y + h) / height));
  return right > left && bottom > top
    ? { x: left, y: top, w: right - left, h: bottom - top }
    : null;
}


function sceneObject(kind: string, box: Box, score: number): SceneObject | null {
  const weakLivestock = ["horse", "cow", "sheep"].includes(kind) && score >= 0.4 && score < 0.55;
  if (!weakLivestock && (score < 0.55 || !sceneClasses.includes(kind as (typeof sceneClasses)[number])))
    return null;
  return { kind: weakLivestock ? "large-animal" : kind as SceneClass, box, score };
}

function supportsVisionTexture() {
  const probe = document.createElement("canvas");
  try {
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

async function createMediaPipeDetector(): Promise<CanineDetector> {
  if (!supportsVisionTexture()) throw new Error("WebGL unavailable");
  const { ObjectDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(ROOT + "/runtime/vision");
  const detector = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: ROOT + "/efficientdet_lite0_int8.tflite", delegate: "CPU" },
    runningMode: "IMAGE",
    categoryAllowlist: ["dog", ...sceneClasses],
    scoreThreshold: 0.35,
    maxResults: 25,
  });
  let lastScene: SceneObject[] = [];
  return {
    scene: () => lastScene,
    async detect(media) {
      const [width, height] = size(media);
      const dogs: CanineDetection[] = [];
      lastScene = [];
      for (const d of detector.detect(media).detections) {
        const b = d.boundingBox;
        const box = b && normalizedBox(b.originX, b.originY, b.width, b.height, width, height);
        const category = d.categories[0];
        if (!box || !category) continue;
        const { categoryName: kind, score } = category;
        if (kind === "dog") dogs.push({ box, score });
        else {
          const object = sceneObject(kind, box, score);
          if (object) lastScene.push(object);
        }
      }
      return dogs.slice(0, 5);
    },
    close() {
      try {
        detector.close();
      } catch {
        /* Context may already have been lost. */
      }
    },
  };
}

/** Avoid spending the whole analysis waiting for a broken browser backend. */
export async function withDogRuntimeDeadline<T>(
  work: Promise<T>,
  milliseconds: number,
  disposeLate?: (value: T) => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  try {
    return await Promise.race([
      work.then((value) => {
        if (expired) disposeLate?.(value);
        return value;
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new Error("Dog vision runtime timed out"));
        }, milliseconds);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

let backendReady: Promise<void> | null = null;
async function createCocoDetector(): Promise<CanineDetector> {
  const tf = await import("@tensorflow/tfjs-core");
  if (!backendReady) {
    backendReady = (async () => {
      const wasm = await import("@tensorflow/tfjs-backend-wasm");
      wasm.setWasmPaths(ROOT + "/runtime/tfjs/");
      wasm.setThreadsCount(1);
      // setThreadsCount(1) alone still selects the threaded WASM binary.
      // Its blob importScripts workers can fail under production CSP (and stall
      // initialization forever). Use single-thread SIMD, without weakening CSP.
      tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
      try {
        if (!(await withDogRuntimeDeadline(tf.setBackend("wasm"), 15000)))
          throw new Error("WASM backend unavailable");
      } catch {
        // TFJS invalidates a pending asynchronous backend when it is removed.
        // A late WASM completion must not replace the CPU backend.
        try {
          tf.removeBackend("wasm");
        } catch {
          /* not registered */
        }
        await import("@tensorflow/tfjs-backend-cpu");
        if (!(await tf.setBackend("cpu"))) throw new Error("CPU backend unavailable");
      }
      await tf.ready();
    })().catch((error) => {
      backendReady = null;
      throw error;
    });
  }
  await backendReady;
  const { load } = await import("@tensorflow-models/coco-ssd");
  const model = await withDogRuntimeDeadline(
    load({
      base: "lite_mobilenet_v2",
      modelUrl: ROOT + "/coco-ssd/model.json",
    }),
    40000,
    (late) => late.dispose(),
  );
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    model.dispose();
    throw new Error("Canvas unavailable");
  }
  let lastScene: SceneObject[] = [];
  return {
    scene: () => lastScene,
    async detect(media) {
      const [width, height] = size(media);
      if (!width || !height) throw new Error("Image unavailable");
      // Bound the pixel input before running inference on older phones.
      const scale = Math.min(1, 512 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
      const detections = await model.detect(canvas, 20, 0.3);
      // The unfiltered model also classifies nearby people/animals.
      lastScene = detections.flatMap((d) => {
        const box = normalizedBox(...d.bbox, canvas.width, canvas.height);
        const object = box && sceneObject(d.class, box, d.score);
        return object ? [object] : [];
      });
      return detections
        .filter((d) => d.class === "dog")
        .flatMap((d) => {
          const box = normalizedBox(...d.bbox, canvas.width, canvas.height);
          return box ? [{ box, score: d.score }] : [];
        })
        .slice(0, 5);
    },
    close() {
      model.dispose();
    },
  };
}

// A graphics-context failure can occur on initialisation OR the first frame.
// Switch to an independent CPU/WASM engine once, not to an invented detection.
let preferCpu = false;

export async function createCanineDetector(detailed = false): Promise<CanineDetector> {
  let mediaPipe: CanineDetector | null = null;
  let coco: CanineDetector | null = null;
  let cocoUnavailable = false;
  let scene: SceneObject[] | null = null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  async function getCoco() {
    if (cocoUnavailable) throw new Error("CPU fallback is unavailable");
    try {
      return (coco ??= await createCocoDetector());
    } catch (error) {
      cocoUnavailable = true;
      throw error;
    }
  }

  async function getMediaPipe() {
    if (preferCpu) return getCoco();
    try {
      return (mediaPipe ??= await createMediaPipeDetector());
    } catch {
      preferCpu = true;
      return getCoco();
    }
  }

  async function detectFull(portrait: boolean) {
    // Tall smartphone clips shrink a small subject at the edge significantly.
    // The alternate model is deliberately preferred for this view, not only
    // when the graphics subsystem throws. Its full-frame class competes with
    // other animal classes before we keep dogs.
    if (portrait) {
      try {
        return { detector: await getCoco(), type: "coco" as const };
      } catch {
        /* use primary if available */
      }
    }
    const detector = await getMediaPipe();
    return { detector, type: detector === coco ? ("coco" as const) : ("mediapipe" as const) };
  }

  return {
    scene: () => scene,
    async detect(media) {
      scene = null;
      const [width, height] = size(media);
      if (!width || !height) throw new Error("Image unavailable");
      let { detector, type } = await detectFull(height > width * 1.25);
      let full: CanineDetection[];
      try {
        full = await detector.detect(media);
      } catch (error) {
        if (type === "coco") throw error;
        mediaPipe?.close();
        mediaPipe = null;
        preferCpu = true;
        detector = await getCoco();
        type = "coco";
        full = await detector.detect(media);
      }
      // Occluded-dog rescue (v5): without a confident full-frame dog at any
      // aspect ratio (dog behind a fence, in shadow, partly out of frame),
      // verify with the second engine and overlapping tiled crops.
      const fallback = needsOccludedRescue(full);
      const candidates: Candidate[] = full.map((x) => ({ ...x, view: 0 }));
      const sceneCandidates: SceneCandidate[] = [];
      let sceneMeasured = false;
      let cocoFullCollected = false;
      function collectScene(engine: CanineDetector, tile: [number, number, number, number], view: number) {
        if (!detailed) return;
        const objects = engine.scene?.();
        if (!objects) return;
        sceneMeasured = true;
        if (engine === coco && view === 0) cocoFullCollected = true;
        sceneCandidates.push(...objects.map((object) => projectSceneCandidate(object, tile, view)));
      }
      function finishScene() {
        scene = sceneMeasured ? mergeSceneCandidates(sceneCandidates) : null;
      }
      collectScene(detector, [0, 0, 1, 1], 0);
      if (fallback) {
        try {
          const alternate = type === "coco" ? await getMediaPipe() : await getCoco();
          if (alternate !== detector) {
            const alternateFull = await alternate.detect(media);
            collectScene(alternate, [0, 0, 1, 1], 0);
            detector = alternate;
            type = alternate === coco ? "coco" : "mediapipe";
            // Same geometry is not an independent crop. Keep the two engines’
            // scores without treating agreement on this image as a second view.
            candidates.push(...alternateFull.map((x) => ({ ...x, view: 0 })));
          }
        } catch {
          // Keep the original engine and still try independent crops.
        }
      }
      // Preserve the full-frame COCO context pass for detailed analysis and
      // collect MediaPipe evidence too, without repeating a completed pass.
      if (detailed && !cocoFullCollected) {
        try {
          const contextDetector = await getCoco();
          await contextDetector.detect(media);
          collectScene(contextDetector, [0, 0, 1, 1], 0);
        } catch {
          // A failed scene pass is not evidence that no other actor exists.
        }
      }
      const supportedFull = mergeCanineCandidates(candidates);
      if (!fallback && !(detailed && supportedFull.length < 2)) {
        finishScene();
        return supportedFull;
      }
      const shouldTile = needsOccludedRescue(supportedFull) || (detailed && supportedFull.length < 2);
      if (ctx && shouldTile) {
        const tiles = tilePlan(width, height, detailed);
        for (const [index, [x, y, w, h]] of tiles.entries()) {
          const sx = Math.round(x * width),
            sy = Math.round(y * height);
          const sw = Math.min(width - sx, Math.round(w * width)),
            sh = Math.min(height - sy, Math.round(h * height));
          if (sw <= 0 || sh <= 0) continue;
          const scale = Math.min(1, 640 / Math.max(sw, sh));
          canvas.width = Math.max(1, Math.round(sw * scale));
          canvas.height = Math.max(1, Math.round(sh * scale));
          ctx.drawImage(media, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          let found: CanineDetection[];
          try {
            found = await detector.detect(canvas);
            collectScene(detector, [sx / width, sy / height, sw / width, sh / height], index + 1);
          } catch {
            break;
          }
          candidates.push(
            ...found.map(({ box, score }) => ({
              box: {
                x: (sx + box.x * sw) / width,
                y: (sy + box.y * sh) / height,
                w: (box.w * sw) / width,
                h: (box.h * sh) / height,
              },
              score,
              view: index + 1,
            })),
          );
          // In a single-subject voice analysis, stop when a distinct high
          // score real crop exists. Body analysis scans all planned views.
          if (!detailed && found.some((x) => x.score >= 0.65)) break;
        }
      }
      // Weak hits survive only with corroboration from an independent view
      // (see mergeCanineCandidates); never filter them out by score alone.
      finishScene();
      return mergeCanineCandidates(candidates);
    },
    close() {
      mediaPipe?.close();
      coco?.close();
    },
  };
}
