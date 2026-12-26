import type { ObjectDetector as DogDetector } from "@mediapipe/tasks-vision";
import { rms, vocalFromScores, waveform, type Box, type SoundWindow } from "./dog-voice-lab";

export type VideoFrame = { at: number; dog: Box | null; muzzle: Box | null; motion: number | null };
export type SoundAnalysis = { windows: SoundWindow[]; wave: number[] };
export type VisionAnalysis = { frames: VideoFrame[]; dogDetectionAvailable: boolean };
const ASSETS = "/models/dog-lab";

function check(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
}

export async function analyzeAudio(
  file: File,
  duration: number,
  signal: AbortSignal,
): Promise<SoundAnalysis> {
  const AudioContext = window.AudioContext;
  if (!AudioContext) throw new Error("Prehliadač nepodporuje spracovanie zvuku.");
  const decoder = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(
      "Zvuk z tohto videa sa nepodarilo dekódovať. Skúste MP4 so zvukom AAC alebo WebM/Opus.",
    );
  } finally {
    await decoder.close();
  }
  check(signal);
  const length = Math.max(1, Math.ceil(Math.min(duration, decoded.duration) * 16000));
  const offline = new OfflineAudioContext(1, length, 16000);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const audio = (await offline.startRendering()).getChannelData(0);
  check(signal);
  const { AudioClassifier, FilesetResolver } = await import("@mediapipe/tasks-audio");
  const fileset = await FilesetResolver.forAudioTasks(ASSETS + "/runtime/audio");
  const classifier = await AudioClassifier.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: ASSETS + "/yamnet.tflite", delegate: "CPU" },
    maxResults: 5,
  });
  const windows: SoundWindow[] = [];
  try {
    // The pinned YAMNet model consumes 15,600 samples per 0.975 s window.
    for (let offset = 0; offset < audio.length; offset += 15600) {
      check(signal);
      const slice = audio.subarray(offset, Math.min(offset + 15600, audio.length));
      const padded = new Float32Array(15600);
      padded.set(slice);
      const energy = rms(slice);
      const categories =
        energy >= 0.001
          ? (classifier.classify(padded, 16000)[0]?.classifications[0]?.categories ?? [])
          : [];
      const detected = vocalFromScores(categories);
      windows.push({
        start: offset / 16000,
        end: Math.min(duration, (offset + slice.length) / 16000),
        energy,
        ...detected,
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    classifier.close();
  }
  return { windows, wave: waveform(audio) };
}

function seek(video: HTMLVideoElement, at: number, signal: AbortSignal) {
  if (Math.abs(video.currentTime - at) < 0.02 && video.readyState >= 2) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const complete = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error("Snímku videa sa nepodarilo načítať."));
    };
    const cancel = () => {
      cleanup();
      reject(new DOMException("Cancelled", "AbortError"));
    };
    const timer = window.setTimeout(fail, 5000);
    function cleanup() {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", complete);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", cancel);
    }
    video.addEventListener("seeked", complete, { once: true });
    video.addEventListener("error", fail, { once: true });
    signal.addEventListener("abort", cancel, { once: true });
    video.currentTime = at;
    if (signal.aborted) cancel();
  });
}

function patch(data: ImageData, box: Box): number[] {
  const numbers: number[] = [];
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 12; i++) {
      const x = Math.min(
        data.width - 1,
        Math.floor((box.x + ((i + 0.5) * box.w) / 12) * data.width),
      );
      const y = Math.min(
        data.height - 1,
        Math.floor((box.y + ((j + 0.5) * box.h) / 8) * data.height),
      );
      const k = 4 * (y * data.width + x);
      numbers.push(
        (data.data[k] * 0.299 + data.data[k + 1] * 0.587 + data.data[k + 2] * 0.114) / 255,
      );
    }
  return numbers;
}
function diff(a: number[], b: number[]) {
  return a.reduce((sum, n, i) => sum + Math.abs(n - b[i]), 0) / a.length;
}
function track(data: ImageData, previous: Box, reference: number[]) {
  let best: Box | null = null,
    bestPatch: number[] | null = null,
    error = Infinity;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const b = { ...previous, x: previous.x + dx * 0.018, y: previous.y + dy * 0.018 };
      if (b.x < 0 || b.y < 0 || b.x + b.w > 1 || b.y + b.h > 1) continue;
      const candidate = patch(data, b),
        score = diff(reference, candidate);
      if (score < error) {
        best = b;
        bestPatch = candidate;
        error = score;
      }
    }
  // Tracking is an approximate visual patch match, not anatomical landmark detection.
  if (!best || !bestPatch || error > 0.2) return null;
  return { box: best, reference: bestPatch, motion: error };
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

export async function analyzeFrames(
  video: HTMLVideoElement,
  duration: number,
  seed: { box: Box; at: number } | null,
  signal: AbortSignal,
  onProgress: (value: number) => void,
): Promise<VisionAnalysis> {
  // Even the MediaPipe CPU delegate may need WebGL texture upload for images.
  // Never discard usable audio or fabricate canine detections if it fails.
  let detector: DogDetector | null = null;
  let dogDetectionAvailable = false;
  function releaseDetector() {
    try {
      detector?.close();
    } catch {
      /* a failed WebGL context may already be gone */
    }
    detector = null;
  }
  try {
    if (!supportsVisionTexture()) throw new Error("WebGL unavailable");
    const { ObjectDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(ASSETS + "/runtime/vision");
    check(signal);
    detector = await ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: ASSETS + "/efficientdet_lite0_int8.tflite", delegate: "CPU" },
      runningMode: "IMAGE",
      categoryAllowlist: ["dog"],
      scoreThreshold: 0.35,
      maxResults: 1,
    });
    dogDetectionAvailable = true;
  } catch {
    releaseDetector();
    check(signal);
  }
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = Math.max(40, Math.round((160 * video.videoHeight) / video.videoWidth));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    releaseDetector();
    throw new Error("Prehliadač nepodporuje analýzu snímok.");
  }
  const frames: VideoFrame[] = [];
  let previous: Box | null = null,
    reference: number[] | null = null,
    lastDog: Box | null = null;
  try {
    for (let i = 0; i < Math.ceil(duration * 4); i++) {
      check(signal);
      const at = Math.min(i / 4, Math.max(0, duration - 0.05));
      await seek(video, at, signal);
      if (i % 4 === 0 && detector) {
        try {
          const result = detector.detect(video).detections[0];
          const b = result?.boundingBox;
          lastDog = b
            ? {
                x: b.originX / video.videoWidth,
                y: b.originY / video.videoHeight,
                w: b.width / video.videoWidth,
                h: b.height / video.videoHeight,
              }
            : null;
        } catch {
          // Continue the manual 2D patch analysis without dog classification.
          releaseDetector();
          dogDetectionAvailable = false;
          lastDog = null;
          check(signal);
        }
      }
      let motion: number | null = null;
      if (seed && Math.abs(at - seed.at) < 0.16 && !previous && !reference) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        previous = seed.box;
        reference = patch(ctx.getImageData(0, 0, canvas.width, canvas.height), previous);
      } else if (previous && reference) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const tracked = track(
          ctx.getImageData(0, 0, canvas.width, canvas.height),
          previous,
          reference,
        );
        if (tracked) {
          previous = tracked.box;
          reference = tracked.reference;
          motion = tracked.motion;
        } else {
          previous = null;
          reference = null;
        }
      }
      frames.push({ at, dog: lastDog, muzzle: previous, motion });
      onProgress(Math.round(((i + 1) / Math.ceil(duration * 4)) * 100));
    }
  } finally {
    releaseDetector();
  }
  return { frames, dogDetectionAvailable };
}
