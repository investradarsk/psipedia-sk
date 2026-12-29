import { faceRegion } from "./dog-voice-face-client";
import { skeleton } from "./dog-voice-anatomy-client";
import { closestBodyFrame } from "./dog-voice-timeline";
import { automaticCues } from "./dog-voice-automatic";
import type { BodyFrame } from "./dog-voice-body-client";
import { seekVideo, type VideoFrame, type SoundAnalysis } from "./dog-voice-analysis-client";
import {
  type Context,
  type VocalEvent,
  type VocalInterpretation,
  interpretVocalEvent,
  captionEnd,
  vocalNames,
  timeLabel,
} from "./dog-voice-lab";

export function exportFormat() {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof HTMLCanvasElement === "undefined" ||
    !HTMLCanvasElement.prototype.captureStream ||
    !window.AudioContext
  )
    return null;
  return (
    ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    ) ?? null
  );
}

export async function exportDogVideo(
  file: File,
  duration: number,
  frames: VideoFrame[],
  audio: SoundAnalysis | null,
  events: VocalEvent[],
  context: Context,
  creative: boolean,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
  start = 0,
  dogLabels: readonly string[] = [],
  moments: readonly (VocalInterpretation & { body: string; playful?: boolean })[] = [],
  bodyFrames: readonly BodyFrame[] = [],
  showPose = true,
  cues?: ReturnType<typeof automaticCues>,
): Promise<{ blob: Blob; extension: string }> {
  const visual = creative && moments.length === events.length
    ? (cues ?? automaticCues(events,moments,bodyFrames,start,duration)).filter(c=>c.visual) : [];
  const format = exportFormat();
  if (!format)
    throw new Error("Tento prehliadač neumožňuje export videa. Titulky SRT sú naďalej dostupné.");
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
  const sourceUrl = URL.createObjectURL(file);
  const clip = document.createElement("video");
  clip.src = sourceUrl;
  clip.preload = "auto";
  clip.playsInline = true;
  const audioContext = new AudioContext();
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 1280;
  let stream: MediaStream | null = null,
    recorder: MediaRecorder | null = null,
    animation = 0;
  try {
    await audioContext.resume();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error("Video sa nepodarilo pripraviť na export."));
      }, 8000);
      function cleanup() {
        window.clearTimeout(timer);
        clip.removeEventListener("loadeddata", ready);
        clip.removeEventListener("error", failed);
        signal.removeEventListener("abort", cancel);
      }
      function ready() {
        cleanup();
        resolve();
      }
      function failed() {
        cleanup();
        reject(new Error("Video sa nepodarilo načítať."));
      }
      function cancel() {
        cleanup();
        reject(new DOMException("Cancelled", "AbortError"));
      }
      if (clip.readyState >= 2) {
        cleanup();
        resolve();
        return;
      }
      clip.addEventListener("loadeddata", ready, { once: true });
      clip.addEventListener("error", failed, { once: true });
      signal.addEventListener("abort", cancel, { once: true });
    });
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    await seekVideo(clip, start, signal);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Nedostupné plátno exportu.");
    const destination = audioContext.createMediaStreamDestination();
    const source = audioContext.createMediaElementSource(clip);
    source.connect(destination);
    stream = canvas.captureStream(25);
    for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
    recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 2_000_000 });
    const chunks: Blob[] = [];
    const result = new Promise<Blob>((resolve, reject) => {
      recorder!.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder!.onstop = () => resolve(new Blob(chunks, { type: format }));
      recorder!.onerror = () => reject(new Error("Nahrávanie videa zlyhalo."));
    });
    const text = (
      value: string,
      x: number,
      y: number,
      size: number,
      color = "#d8f4e3",
      bold = false,
    ) => {
      ctx.fillStyle = color;
      ctx.font = (bold ? "700 " : "") + size + "px system-ui, sans-serif";
      ctx.fillText(value, x, y, 720 - x - 36);
    };
    const fit = (value: string, maxWidth: number, size: number) => {
      ctx.font = "700 " + size + "px system-ui, sans-serif";
      while (ctx.measureText(value).width > maxWidth && size > 17) {
        size--;
        ctx.font = "700 " + size + "px system-ui, sans-serif";
      }
      return size;
    };
    const paint = () => {
      const t = Math.max(0, Math.min(duration, clip.currentTime - start));
      ctx.fillStyle = "#101b17";
      ctx.fillRect(0, 0, 720, 1280);
      text("PSIPEDIA.SK  /  PSÍ HLAS", 36, 62, 20, "#97edb6", true);
      text("ČO NÁM PES NAZNAČUJE?", 36, 118, 36, "#f1fff5", true);
      text("EXPERIMENT  ·  NIE DOSLOVNÝ PREKLAD", 36, 157, 17, "#b8d7c4");
      const scale = Math.min(648 / clip.videoWidth, 590 / clip.videoHeight);
      const w = clip.videoWidth * scale,
        h = clip.videoHeight * scale,
        x = (720 - w) / 2,
        y = 190 + (590 - h) / 2;
      ctx.fillStyle = "#0a120e";
      ctx.fillRect(36, 190, 648, 590);
      ctx.drawImage(clip, x, y, w, h);
      const sample = closestBodyFrame(bodyFrames, t + start);
      if (sample && showPose) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffdf72";
        ctx.fillStyle = "#ffdf72";
        for (const dog of sample.dogs) {
          ctx.fillStyle = "#ffdf72";
          const points = new Map(dog.anatomy?.points.map((p) => [p.id, p]));
          for (const [i, j] of skeleton) {
            if (dog.face && i <= 2 && j <= 2) continue;
            const a = points.get(i),
              b = points.get(j);
            if (!a || !b) continue;
            ctx.beginPath();
            ctx.moveTo(x + a.x * w, y + a.y * h);
            ctx.lineTo(x + b.x * w, y + b.y * h);
            ctx.stroke();
          }
          for (const p of points.values()) {
            if (dog.face && p.id <= 2) continue;
            ctx.beginPath();
            ctx.arc(x + p.x * w, y + p.y * h, 3, 0, Math.PI * 2);
            ctx.fill();
          }
          const colors = { ears: "#60a5fa", eyes: "#4ade80", nose: "#fb923c", mouth: "#f472b6" };
          for (const p of dog.face?.points ?? []) {
            ctx.fillStyle = colors[faceRegion(p.id)];
            ctx.beginPath();
            ctx.arc(x+p.x*w,y+p.y*h,2.4,0,Math.PI*2);
            ctx.fill();
          }
        }
      }
      const frame = frames[Math.min(frames.length - 1, Math.max(0, Math.floor(t * 4)))];
      if (sample && sample.dogs.length > 1) {
        for (const dog of sample.dogs) {
          ctx.strokeStyle = "#a4f8be";
          ctx.strokeRect(x + dog.box.x * w, y + dog.box.y * h, dog.box.w * w, dog.box.h * h);
          text(
            "STOPA " + dog.trackId,
            x + dog.box.x * w + 4,
            y + dog.box.y * h + 19,
            15,
            "#a4f8be",
            true,
          );
        }
      }
      for (const [box, color, title] of [
        [sample && sample.dogs.length > 1 ? null : frame?.dog, "#a4f8be", "PES"],
        [frame?.muzzle, "#f4cb70", frame?.automaticRegion ? "NÁVRH OBLASTI" : "PAPUĽA"],
      ] as const) {
        if (!box) continue;
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(x + box.x * w, y + box.y * h, box.w * w, box.h * h);
        text(title, x + box.x * w + 4, y + box.y * h + 19, 15, color, true);
      }
      text("01 / ZVUKOVÁ STOPA", 36, 823, 20, "#97edb6", true);
      const wave = audio?.wave ?? [],
        max = Math.max(0.015, ...wave);
      ctx.fillStyle = "#09130e";
      ctx.fillRect(36, 844, 648, 92);
      for (let i = 0; i < wave.length; i++) {
        const bar = (wave[i] / max) * 85;
        ctx.fillStyle = (i / wave.length) * duration <= t ? "#85e7a5" : "#365e45";
        ctx.fillRect(
          39 + (i * 642) / wave.length,
          930 - bar,
          Math.max(1, 642 / wave.length - 2),
          bar,
        );
      }
      const event = events.find((e) => e.start <= t && t < e.end);
      text(timeLabel(t) + " / " + timeLabel(duration), 36, 966, 19);
      text(
        event ? "DETEKCIA: " + vocalNames[event.vocal].toUpperCase() : "DETEKCIA: –",
        36,
        1014,
        21,
        "#a4f8be",
        true,
      );
      const activeWindow = audio?.windows.find((w) => w.start <= t && t < w.end);
      if (event && activeWindow?.vocal) {
        text("SKÓRE ZVUKU " + activeWindow.score.toFixed(2), 430, 1014, 17, "#a4f8be", true);
      }
      const eventIndex = events.findIndex(
        (e, i) => e.start <= t && t < captionEnd(events, i, duration),
      );
      if (eventIndex >= 0 && creative) {
        text(moments[eventIndex]?.playful ? "HRAVÝ TITULOK · NEISTÝ ZVUK" : "INTERPRETÁCIA PSIPEDIA", 36, 1055, 18, "#f4cb70", true);

        const result =
          moments[eventIndex] ??
          interpretVocalEvent(events[eventIndex], context, {
            events,
            dogLabel: dogLabels[eventIndex] || undefined,
          });
        const line = (dogLabels[eventIndex] ? dogLabels[eventIndex] + ": " : "") + result.caption;
        const body = moments[eventIndex]?.body;
        if (body) text(body, 36, 1170, fit(body, 648, 23), "#b1cebd", true);
        text(line, 36, 1120, fit(line, 648, 45), "#ffffff", true);
      } else {
        const visible = visual.find(c=>c.start<=t && t<c.end);
        if (visible) {
          text(visible.label.toUpperCase(), 36, 1055, 18, "#f4cb70", true);
          text(visible.caption, 36, 1120, fit(visible.caption, 648, 38), "#ffffff", true);
        } else text("Význam zvuku neurčujeme ako ľudské slová.", 36, 1110, 22);
      }
      text("PSIPEDIA.SK  •  PSIE SPRÁVANIE A KOMUNIKÁCIA", 36, 1230, 17, "#b1cebd");
      onProgress(Math.min(100, Math.round((t / duration) * 100)));
      if (!clip.ended && !signal.aborted && t < duration) animation = requestAnimationFrame(paint);
    };
    recorder.start(500);
    paint();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => {
          cleanup();
          reject(new Error("Export prekročil čas. Nechajte stránku otvorenú."));
        },
        (duration + 15) * 1000,
      );
      function cleanup() {
        window.clearTimeout(timer);
        clip.removeEventListener("ended", ended);
        clip.removeEventListener("timeupdate", windowEnd);
        signal.removeEventListener("abort", cancel);
      }
      function ended() {
        cleanup();
        clip.pause();
        resolve();
      }
      function windowEnd() {
        if (clip.currentTime >= start + duration) ended();
      }
      function cancel() {
        cleanup();
        reject(new DOMException("Cancelled", "AbortError"));
      }
      clip.addEventListener("ended", ended, { once: true });
      clip.addEventListener("timeupdate", windowEnd);
      signal.addEventListener("abort", cancel, { once: true });
      clip.play().catch((e) => {
        cleanup();
        reject(e);
      });
    });
    recorder.stop();
    const blob = await result;
    if (!blob.size) throw new Error("Výsledné video je prázdne.");
    return { blob, extension: format.startsWith("video/mp4") ? "mp4" : "webm" };
  } finally {
    cancelAnimationFrame(animation);
    clip.pause();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    await audioContext.close();
    clip.removeAttribute("src");
    clip.load();
    URL.revokeObjectURL(sourceUrl);
  }
}
