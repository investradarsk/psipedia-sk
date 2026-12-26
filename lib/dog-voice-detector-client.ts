import type { Box } from "./dog-voice-lab";

export type CanineDetection = { box: Box; score: number };
type Media = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
export type CanineDetector = {
  detect: (media: Media) => Promise<CanineDetection[]>;
  close: () => void;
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
    categoryAllowlist: ["dog"],
    scoreThreshold: 0.35,
    maxResults: 5,
  });
  return {
    async detect(media) {
      const [width, height] = size(media);
      return detector.detect(media).detections.flatMap((d) => {
        const b = d.boundingBox;
        const box = b && normalizedBox(b.originX, b.originY, b.width, b.height, width, height);
        return box ? [{ box, score: d.categories[0]?.score ?? 0 }] : [];
      });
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

let backendReady: Promise<void> | null = null;
async function createCocoDetector(): Promise<CanineDetector> {
  const tf = await import("@tensorflow/tfjs-core");
  if (!backendReady) {
    backendReady = (async () => {
      const wasm = await import("@tensorflow/tfjs-backend-wasm");
      wasm.setWasmPaths(ROOT + "/runtime/tfjs/");
      wasm.setThreadsCount(1);
      try {
        if (!(await tf.setBackend("wasm"))) throw new Error("WASM backend unavailable");
      } catch {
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
  const model = await load({
    base: "lite_mobilenet_v2",
    modelUrl: ROOT + "/coco-ssd/model.json",
  });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    model.dispose();
    throw new Error("Canvas unavailable");
  }
  return {
    async detect(media) {
      const [width, height] = size(media);
      if (!width || !height) throw new Error("Image unavailable");
      // Bound the pixel input before running inference on older phones.
      const scale = Math.min(1, 512 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
      const detections = await model.detect(canvas, 20, 0.3);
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
export async function createCanineDetector(): Promise<CanineDetector> {
  let detector: CanineDetector;
  let usingCpu = preferCpu;
  try {
    detector = usingCpu ? await createCocoDetector() : await createMediaPipeDetector();
  } catch (error) {
    if (usingCpu) throw error;
    preferCpu = true;
    usingCpu = true;
    detector = await createCocoDetector();
  }
  return {
    async detect(media) {
      try {
        return await detector.detect(media);
      } catch (error) {
        if (usingCpu) throw error;
        detector.close();
        preferCpu = true;
        usingCpu = true;
        detector = await createCocoDetector();
        return await detector.detect(media);
      }
    },
    close() {
      detector.close();
    },
  };
}
