import { refinePeak } from "./dog-voice-heatmap";
import type { Box } from "./dog-voice-lab";

export const landmarkNames = [
  "Ľavé oko",
  "Pravé oko",
  "Nos",
  "Krk",
  "Koreň chvosta",
  "Ľavé rameno",
  "Ľavý lakeť",
  "Ľavá predná labka",
  "Pravé rameno",
  "Pravý lakeť",
  "Pravá predná labka",
  "Ľavé bedro",
  "Ľavé koleno",
  "Ľavá zadná labka",
  "Pravé bedro",
  "Pravé koleno",
  "Pravá zadná labka",
] as const;
export type Landmark = { id: number; x: number; y: number; score: number };
export type Anatomy = { points: Landmark[]; posture: "lie" | "sit" | "stand" | null };
export const postureLabels = { lie: "Ľah", sit: "Sed", stand: "Stoj" };
export const skeleton: [number, number][] = [
  [0, 2],
  [1, 2],
  [0, 1],
  [2, 3],
  [3, 5],
  [3, 8],
  [5, 6],
  [6, 7],
  [8, 9],
  [9, 10],
  [5, 11],
  [8, 14],
  [11, 4],
  [14, 4],
  [11, 12],
  [12, 13],
  [14, 15],
  [15, 16],
];
const ROOT = "/models/dog-lab";
const DIM = 224;
const GRID = 32;
const CHANNELS = 384;
const POOL = CHANNELS * 16;
const pointGate = 0.55;
const postureGate = [0.975, 0.9, 0.985, 1.1];
const postureClasses = ["lie", "sit", "stand", null] as const;
type Media = HTMLVideoElement | HTMLImageElement;

export async function createAnatomyAnalyzer() {
  const ort = await import("onnxruntime-web/wasm");
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = {
    mjs: new URL(ROOT + "/runtime/ort/ort-wasm-simd-threaded.mjs", location.origin).href,
    wasm: new URL(ROOT + "/runtime/ort/ort-wasm-simd-threaded.wasm", location.origin).href,
  };
  const opts = { executionProviders: ["wasm" as const], graphOptimizationLevel: "all" as const };
  const backbone = await ort.InferenceSession.create(ROOT + "/anatomy/dinov2-small.onnx", opts);
  let head: Awaited<ReturnType<typeof ort.InferenceSession.create>> | undefined;
  try {
    head = await ort.InferenceSession.create(ROOT + "/anatomy/pose-head.onnx", opts);
    const response = await fetch(ROOT + "/anatomy/posture-head.bin");
    if (!response.ok) throw new Error("Posture model unavailable");
    const weights = new Float32Array(await response.arrayBuffer());
    if (weights.length !== 4 * POOL + 4) throw new Error("Posture model invalid");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = DIM;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas unavailable");
    const poseHead = head;
    return {
      async analyze(media: Media, box: Box): Promise<Anatomy> {
        const w = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
        const h = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
        const side = 1.22 * Math.max(box.w * w, box.h * h);
        if (!w || !h || side < 30) return { points: [], posture: null };
        const x = (box.x + box.w / 2) * w - side / 2;
        const y = (box.y + box.h / 2) * h - side / 2;
        ctx.fillStyle = "rgb(114,114,114)";
        ctx.fillRect(0, 0, DIM, DIM);
        const ratio = DIM / side;
        ctx.drawImage(media, -x * ratio, -y * ratio, w * ratio, h * ratio);
        const rgba = ctx.getImageData(0, 0, DIM, DIM).data;
        const input = new Float32Array(3 * DIM * DIM);
        const mean = [0.485, 0.456, 0.406],
          std = [0.229, 0.224, 0.225];
        for (let i = 0; i < DIM * DIM; i++)
          for (let c = 0; c < 3; c++)
            input[c * DIM * DIM + i] = (rgba[i * 4 + c] / 255 - mean[c]) / std[c];
        const features = await backbone.run({
          pixel_values: new ort.Tensor("float32", input, [1, 3, DIM, DIM]),
        });
        const tokens = features.last_hidden_state.data as Float32Array;
        const spatial = new Float32Array(CHANNELS * 256);
        const pooled = new Float32Array(POOL);
        for (let t = 0; t < 256; t++)
          for (let c = 0; c < CHANNELS; c++) {
            const value = tokens[(t + 1) * CHANNELS + c];
            spatial[c * 256 + t] = value;
            pooled[c * 16 + Math.floor(Math.floor(t / 16) / 4) * 4 + Math.floor((t % 16) / 4)] +=
              value / 16;
          }
        const output = await poseHead.run({
          features: new ort.Tensor("float32", spatial, [1, CHANNELS, 16, 16]),
        });
        const heat = output.heatmaps.data as Float32Array,
          visibility = output.visibility.data as Float32Array;
        const points: Landmark[] = [];
        for (let id = 0; id < 17; id++) {
          const start = id * GRID * GRID;
          let peak = 0;
          for (let j = 1; j < GRID * GRID; j++) if (heat[start + j] > heat[start + peak]) peak = j;
          const px = peak % GRID,
            py = Math.floor(peak / GRID);
          let total = 0,
            mass = 0;
          for (let j = 0; j < GRID * GRID; j++) {
            const p = Math.exp(heat[start + j] - heat[start + peak]);
            total += p;
            if (Math.abs((j % GRID) - px) <= 2 && Math.abs(Math.floor(j / GRID) - py) <= 2)
              mass += p;
          }
          const score = mass / total / (1 + Math.exp(-visibility[id]));
          const refined = refinePeak(heat, start, GRID, peak);
          const X = (x + (refined.x / GRID) * side) / w,
            Y = (y + (refined.y / GRID) * side) / h;
          if (score >= pointGate && X >= 0 && X <= 1 && Y >= 0 && Y <= 1)
            points.push({ id, x: X, y: Y, score });
        }
        const logits = Array.from({ length: 4 }, (_, i) => {
          let value = weights[4 * POOL + i];
          for (let j = 0; j < POOL; j++) value += weights[i * POOL + j] * pooled[j];
          return value;
        });
        const max = Math.max(...logits),
          peak = logits.indexOf(max);
        const confidence = 1 / logits.reduce((sum, v) => sum + Math.exp(v - max), 0);
        // Keep a tentative visual posture only when sufficient limb/neck
        // evidence is localized and the classifier prefers it strongly.
        const hasLeg = points.some((p) => [7, 10, 13, 16].includes(p.id));
        const posture =
          points.length >= 6 &&
          hasLeg &&
          points.some((p) => p.id === 3) &&
          confidence >= postureGate[peak]
            ? postureClasses[peak]
            : null;
        return { points, posture };
      },
      async close() {
        await poseHead.release();
        await backbone.release();
      },
    };
  } catch (error) {
    await head?.release();
    await backbone.release();
    throw error;
  }
}
