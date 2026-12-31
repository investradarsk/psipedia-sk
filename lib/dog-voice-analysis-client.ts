import { checkSoftCall, supportedWhimper } from "./dog-voice-soft";
import { canineSpectrum } from "./dog-voice-spectrum";
import { signatureFromSpectrum } from "./dog-voice-personal";
import { retryDogCandidate, retryShortBark } from "./dog-voice-esc";
import { audioTrace, competingSounds, type AudioTrace } from "./dog-communication-sound";
import { measureDetailedAcoustics, type DetailedAcoustics } from "./dog-voice-acoustics";
import { createCanineDetector, type CanineDetector } from "./dog-voice-detector-client";
import {
  acousticFeatures,
  needsStreamingAudio,
  dogVoiceMediaKind,
  chooseDogAudioResult,
  bandLimitDogAudio,
  recoverBandLimitedDogAudio,
  hasBorderlineDogEvidence,
  recoverShiftedGenericDogAudio,
  prepareDogAudioWindow,
  MIN_DOG_AUDIO_RMS,
  mergeVocalWindows,
  waveform,
  type Box,
  type SoundWindow,
  type SoundScore,
} from "./dog-voice-lab";

export type VideoFrame = {
  at: number;
  dog: Box | null;
  muzzle: Box | null;
  motion: number | null;
  automaticRegion?: boolean;
};
export type SoundAnalysis = {
  windows: SoundWindow[];
  av9?: Awaited<ReturnType<typeof import("./dog-voice-av9").inspectSounds>>;
  contextRanks?: ({activity:string;environment:string}|undefined)[];
  comparisons?: ({original:number;candidate:number}|undefined)[];
  signatures?: (number[] | undefined)[];
  trace: AudioTrace;
  detail: DetailedAcoustics;
  wave: number[];
  capture: "buffer" | "playback";
};
export type VisionAnalysis = { frames: VideoFrame[]; dogDetectionAvailable: boolean };
const ASSETS = "/models/dog-lab";

function check(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
}

function mobileWebKit() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

async function decodeAudioFile(file: File) {
  const decoder = new AudioContext();
  try {
    return await decoder.decodeAudioData(await file.arrayBuffer());
  } finally {
    await decoder.close();
  }
}

/** Safari may play MOV/MP4 but reject decodeAudioData on the movie container.
 * Capture real PCM from the browser's own local media decoder instead.
 * Nothing is sent to a server. Playback is silent and time-bounded. */
async function capturePlaybackAudio(
  file: File,
  duration: number,
  signal: AbortSignal,
  start: number,
) {
  check(signal);
  const context = new AudioContext();
  const clip = document.createElement(dogVoiceMediaKind(file) === "audio" ? "audio" : "video");
  const url = URL.createObjectURL(file);
  if (clip instanceof HTMLVideoElement) clip.playsInline = true;
  clip.preload = "auto";
  clip.src = url;
  // A connected offscreen media element works more consistently on iOS.
  clip.setAttribute("aria-hidden", "true");
  clip.style.cssText =
    "position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.appendChild(clip);
  const chunks: Float32Array[] = [];
  let samples = 0;
  let source: MediaElementAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let mute: GainNode | null = null;
  try {
    source = context.createMediaElementSource(clip);
    // ScriptProcessor is used deliberately for broad iOS WebKit support;
    // the offline classifier still consumes its exact PCM, not an estimate.
    processor = context.createScriptProcessor(4096, 1, 1);
    mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    const maxSamples = Math.ceil(duration * context.sampleRate);
    let finishCapture: (() => void) | null = null;
    processor.onaudioprocess = (event) => {
      event.outputBuffer.getChannelData(0).fill(0);
      if (
        clip.paused ||
        clip.seeking ||
        clip.readyState < 2 ||
        signal.aborted ||
        clip.currentTime < start - 0.03
      )
        return;
      if (samples >= maxSamples) {
        finishCapture?.();
        return;
      }
      const data = event.inputBuffer.getChannelData(0);
      const chunk = new Float32Array(data.subarray(0, Math.min(data.length, maxSamples - samples)));
      chunks.push(chunk);
      samples += chunk.length;
      if (samples >= maxSamples) finishCapture?.();
    };
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      finishCapture = () => finish();
      const ended = () => finish();
      const position = () => {
        if (clip.currentTime >= start + duration) finish();
      };
      const seekToStart = () => {
        if (start > 0 && clip.currentTime < start - 0.03) clip.currentTime = start;
      };
      const failed = () => finish(new Error("Prehliadač nedokázal prehrať zvukovú stopu."));
      const abort = () => finish(new DOMException("Cancelled", "AbortError"));
      const timer = window.setTimeout(
        () =>
          finish(
            new Error("Zvuk sa počas prehrávania nepodarilo zachytiť. Skúste analýzu zvuku znova."),
          ),
        Math.min(90_000, Math.ceil(duration * 1000) + 15_000),
      );
      function cleanup() {
        window.clearTimeout(timer);
        clip.removeEventListener("ended", ended);
        clip.removeEventListener("error", failed);
        clip.removeEventListener("timeupdate", position);
        clip.removeEventListener("loadedmetadata", seekToStart);
        finishCapture = null;
        signal.removeEventListener("abort", abort);
      }
      clip.addEventListener("ended", ended, { once: true });
      clip.addEventListener("error", failed, { once: true });
      clip.addEventListener("timeupdate", position);
      clip.addEventListener("loadedmetadata", seekToStart, { once: true });
      try {
        if (start > 0) clip.currentTime = start;
      } catch {
        /* seek on loadedmetadata */
      }
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) {
        abort();
        return;
      }
      // Invoke both synchronously while the original analysis click still
      // grants user activation. A separate retry button covers rejected play.
      Promise.all([context.resume(), clip.play()]).catch(() =>
        finish(new Error("Prehliadač vyžaduje nové kliknutie na analýzu zvuku pri prehrávaní.")),
      );
    });
    check(signal);
    if (!samples) throw new Error("Zo zvukovej stopy sa nepodarilo získať žiadne vzorky.");
    const buffer = context.createBuffer(1, samples, context.sampleRate);
    const pcm = buffer.getChannelData(0);
    let offset = 0;
    for (const chunk of chunks) {
      pcm.set(chunk, offset);
      offset += chunk.length;
    }
    if (!pcm.some((sample) => Math.abs(sample) > 0.00001)) {
      throw new Error("Zvuková stopa bola tichá alebo sa ju nepodarilo zachytiť pri prehrávaní.");
    }
    return buffer;
  } finally {
    clip.pause();
    clip.removeAttribute("src");
    clip.load();
    clip.remove();
    URL.revokeObjectURL(url);
    if (processor) processor.onaudioprocess = null;
    source?.disconnect();
    processor?.disconnect();
    mute?.disconnect();
    await context.close().catch(() => undefined);
  }
}

export async function createVoiceClassifier() {
  const { AudioClassifier, FilesetResolver } = await import("@mediapipe/tasks-audio");
  const fileset = await FilesetResolver.forAudioTasks(ASSETS + "/runtime/audio");
  return AudioClassifier.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: ASSETS + "/yamnet.tflite", delegate: "CPU" },
    maxResults: 12,
  });
}

const hop=7800;
export function classifyCallWindow(audio:Float32Array,offset:number,
  classify:(input:Float32Array)=>SoundScore[],filtered:()=>Float32Array){
  const begin = Math.max(0, offset - hop / 2);
  const slice = audio.subarray(begin, Math.min(begin + 15600, audio.length));
  const { clean, energy, boosted } = prepareDogAudioWindow(slice);
  const original = energy >= MIN_DOG_AUDIO_RMS ? classify(clean) : [];
  const enhanced = boosted ? classify(boosted) : [];
  let detected = chooseDogAudioResult(original, enhanced);
  // Share a single additional classification between both retries.
  // Keep at least a full hop of real samples at the end of the clip.
  let shiftedScores:ReturnType<typeof classify>|undefined;
  const shifted=()=>{
    if(shiftedScores)return shiftedScores;
    const next=begin+hop/2;
    const part=audio.subarray(next,next+15600);
    const view=prepareDogAudioWindow(part);
    shiftedScores=view.energy>=MIN_DOG_AUDIO_RMS?classify(view.clean):[];
    return shiftedScores;
  };
  if(!detected.vocal && hasBorderlineDogEvidence(original))
    detected=recoverShiftedGenericDogAudio(detected,original,shifted());
  if (!detected.vocal && energy >= MIN_DOG_AUDIO_RMS) {
    const view = prepareDogAudioWindow(
      filtered().subarray(begin, Math.min(begin + 15600, audio.length)),
    );
    if (view.energy >= MIN_DOG_AUDIO_RMS) {
      detected = recoverBandLimitedDogAudio(
        detected,
        classify(view.clean),
        view.boosted ? classify(view.boosted) : [],
      );
    }
  }
  if (!detected.vocal && energy >= MIN_DOG_AUDIO_RMS) {
    detected = retryShortBark(original, audio.subarray(offset, offset + hop), classify)
      ?? retryDogCandidate(original, clean, classify) ?? detected;
  }
  const baseline=detected;
  if(audio.length-begin>=hop*1.5)
    detected=checkSoftCall(baseline,original,shifted);
  const uncertainWhimper=detected.vocal==="whimper" && (baseline.vocal!=="whimper" ||
    audio.length-begin<hop*1.5 || !supportedWhimper(shifted()));
  return {clean,energy,original,baseline,detected,uncertainWhimper};
}

export async function analyzeAudio(
  file: File,
  duration: number,
  signal: AbortSignal,
  forcePlayback = false,
  onMode?: (mode: "buffer" | "playback") => void,
  start = 0,
  sourceDuration = duration,
  compare = false,
): Promise<SoundAnalysis> {
  if (!window.AudioContext) throw new Error("Prehliadač nepodporuje spracovanie zvuku.");
  let decoded: AudioBuffer;
  let capture: "buffer" | "playback" = "buffer";
  // Start native media playback inside an explicit click on Apple mobile,
  // where decodeAudioData may not accept a playable movie container.
  const streaming = needsStreamingAudio(file.size, start, duration, sourceDuration);
  if (forcePlayback || mobileWebKit() || streaming) {
    capture = "playback";
    onMode?.(capture);
    try {
      decoded = await capturePlaybackAudio(file, duration, signal, start);
    } catch (error) {
      check(signal);
      if (forcePlayback || streaming) throw error;
      capture = "buffer";
      onMode?.(capture);
      try {
        decoded = await decodeAudioFile(file);
      } catch {
        throw error;
      }
    }
  } else {
    onMode?.(capture);
    try {
      decoded = await decodeAudioFile(file);
    } catch {
      check(signal);
      capture = "playback";
      onMode?.(capture);
      decoded = await capturePlaybackAudio(file, duration, signal, start);
    }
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
  const classifier = await createVoiceClassifier();
  const windows: SoundWindow[] = [];
  let bandLimited: Float32Array | null = null;
  try {
    // YAMNet consumes 15,600 samples per 0.975 s. Half-window hops
    // prevent brief calls disappearing at a segment boundary.
    for (let offset = 0; offset < audio.length; offset += hop) {
      check(signal);
      const {clean,energy,original,detected,uncertainWhimper}=classifyCallWindow(audio,offset,
        input=>classifier.classify(input,16000)[0]?.classifications[0]?.categories ?? [],
        ()=>bandLimited ??= bandLimitDogAudio(audio));
      windows.push({
        start: offset / 16000,
        end: Math.min(duration, (offset + hop) / 16000),
        energy,
        background: competingSounds(original),
        acoustic:
          detected.vocal && energy >= MIN_DOG_AUDIO_RMS
            ? acousticFeatures(clean, 16000)
            : undefined,
        ...detected,
        ...(uncertainWhimper?{uncertainWhimper:true}:{}),
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    classifier.close();
  }
  check(signal);
  const trace = audioTrace(audio);
  const detail = measureDetailedAcoustics(audio, mergeVocalWindows(windows), windows, trace);
  check(signal);
  // No audio or speaker features enter public feedback. Keep aligned with events.
  const lab=compare?await import("./dog-voice-comparison").catch(()=>null):null;
  check(signal);
  const comparisons:NonNullable<SoundAnalysis["comparisons"]>=[];
  const contextRanks:NonNullable<SoundAnalysis["contextRanks"]>=[];
  const signatures=detail.details.map((d,i)=>{
    if(d.mix.length || d.score<.5 || d.vocal==="dog" || (d.clipping??0)>=.5)return;
    const best=d.strikes.slice().sort((a,b)=>b.db-a.db)[0];
    const mid=Math.round(((best??d).start+(best??d).end)*8000);
    const start=Math.max(Math.round(d.start*16000),mid-7800);
    const end=Math.min(Math.round(d.end*16000),start+15600);
    if(end-start<1600)return;
    const spectrum=canineSpectrum(prepareDogAudioWindow(audio.subarray(start,end)).clean);
    if(lab && d.vocal==="bark")contextRanks[i]=lab.compareContext(spectrum);
    if(lab)comparisons[i]=lab.compareSpectrum(spectrum);
    return signatureFromSpectrum(spectrum);
  });
  // Admin-only shadow analysis. Its results cannot modify events, exports or profiles.
  const av9=compare ? await import("./dog-voice-av9")
    .then(module=>module.inspectSounds(audio,windows,signal)).catch(()=>undefined) : undefined;
  check(signal);
  return { windows, wave: waveform(audio), trace, detail, capture, signatures, comparisons, contextRanks, av9 };
}

export function seekVideo(video: HTMLVideoElement, at: number, signal: AbortSignal) {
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

/**
 * Suggest a small moving region inside the detected dog, only when its
 * local change stands out from other regions. This is not a face detector.
 */
export function suggestMovingRegion(before: ImageData, after: ImageData, dog: Box): Box | null {
  const regions: { box: Box; score: number }[] = [];
  const w = Math.min(0.25, dog.w * 0.36);
  const h = Math.min(0.27, dog.h * 0.36);
  if (w < 0.05 || h < 0.05) return null;
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      const box = {
        x: dog.x + ((dog.w - w) * x) / 2,
        y: dog.y + ((dog.h - h) * y) / 2,
        w,
        h,
      };
      if (box.x < 0 || box.y < 0 || box.x + w > 1 || box.y + h > 1) continue;
      regions.push({ box, score: diff(patch(before, box), patch(after, box)) });
    }
  }
  if (regions.length < 5) return null;
  regions.sort((a, b) => b.score - a.score);
  const best = regions[0];
  const median = regions[Math.floor(regions.length / 2)].score;
  return best.score >= 0.055 && best.score >= median * 1.65 && best.score - median >= 0.025
    ? best.box
    : null;
}

export async function analyzeFrames(
  video: HTMLVideoElement,
  duration: number,
  seed: { box: Box; at: number } | null,
  signal: AbortSignal,
  onProgress: (value: number) => void,
  start = 0,
): Promise<VisionAnalysis> {
  // Even the MediaPipe CPU delegate may need WebGL texture upload for images.
  // Never discard usable audio or fabricate canine detections if it fails.
  let detector: CanineDetector | null = null;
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
    detector = await createCanineDetector();
    check(signal);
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
  let priorImage: ImageData | null = null;
  let previous: Box | null = null,
    reference: number[] | null = null,
    lastDog: Box | null = null;
  try {
    for (let i = 0; i < Math.ceil(duration * 4); i++) {
      check(signal);
      const at = Math.min(i / 4, Math.max(0, duration - 0.05));
      await seekVideo(video, start + at, signal);
      if ((i % 4 === 0 || (!lastDog && i % 2 === 0)) && detector) {
        try {
          lastDog = (await detector.detect(video))[0]?.box ?? null;
        } catch {
          // Continue the manual 2D patch analysis without dog classification.
          releaseDetector();
          dogDetectionAvailable = false;
          lastDog = null;
          check(signal);
        }
      }
      let motion: number | null = null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (seed && Math.abs(at - seed.at) < 0.16 && !previous && !reference) {
        previous = seed.box;
        reference = patch(pixels, previous);
      } else if (previous && reference) {
        const tracked = track(pixels, previous, reference);
        if (tracked) {
          previous = tracked.box;
          reference = tracked.reference;
          motion = tracked.motion;
        } else {
          previous = null;
          reference = null;
        }
      }
      if (!seed && !previous && priorImage && lastDog) {
        const candidate = suggestMovingRegion(priorImage, pixels, lastDog);
        if (candidate) {
          previous = candidate;
          reference = patch(pixels, candidate);
        }
      }
      priorImage = pixels;
      frames.push({
        at,
        dog: lastDog,
        muzzle: previous,
        motion,
        automaticRegion: !seed && !!previous,
      });
      onProgress(Math.round(((i + 1) / Math.ceil(duration * 4)) * 100));
    }
  } finally {
    releaseDetector();
  }
  return { frames, dogDetectionAvailable };
}
