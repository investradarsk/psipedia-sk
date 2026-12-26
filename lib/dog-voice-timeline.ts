import {
  classifyBarkSequence,
  interpretKeypoints,
  quadrupedKeypoints,
} from "./dog-voice-evidence.ts";
import type { VideoFrame } from "./dog-voice-analysis-client";
import type { BodyFrame } from "./dog-voice-body-client";
import { bodySignals, type BodySignal } from "./dog-voice-body.ts";
import {
  interpretVocalEvent,
  type Context,
  type VocalEvent,
  type VocalInterpretation,
} from "./dog-voice-lab.ts";

const postureNames = { sit: "Sed", lie: "Ľah", stand: "Stoj" };
export function closestBodyFrame(frames: readonly BodyFrame[], at: number) {
  let nearest: BodyFrame | undefined;
  for (const frame of frames) {
    const distance = Math.abs(frame.at - at);
    if (distance <= 0.251 && (!nearest || distance < Math.abs(nearest.at - at))) nearest = frame;
  }
  return nearest;
}

function face(frame: BodyFrame) {
  if (frame.dogs.length !== 1) return;
  const { box, anatomy } = frame.dogs[0];
  const nose = anatomy?.points.find((p) => p.id === 2);
  const eye = anatomy?.points.find((p) => p.id === 0 || p.id === 1);
  const neck = anatomy?.points.find((p) => p.id === 3);
  if (!nose || !eye || !neck || !box.w || !box.h) return;
  if (nose.x < box.x || nose.x > box.x + box.w || nose.y < box.y || nose.y > box.y + box.h) return;
  return { box, nose, eye, neck };
}

// A moving patch can drift onto a hand or the background. Anchor to a visible
// nose and eye instead. Never replace a region chosen by the user.
export function alignMuzzle(frame: VideoFrame, sample?: BodyFrame): VideoFrame {
  if (frame.muzzle && !frame.automaticRegion) return frame;
  const base = {
    ...frame,
    dog: sample?.dogs[0]?.box ?? null,
    muzzle: null,
    motion: null,
    automaticRegion: false,
  };
  const head = sample && face(sample);
  if (!head) return base;
  const { nose, eye, box } = head;
  const w = Math.min(box.w * 0.5, Math.max(box.w * 0.19, Math.abs(nose.x - eye.x) * 1.6));
  const h = Math.min(box.h * 0.5, Math.max(box.h * 0.29, Math.abs(nose.y - eye.y) * 1.6));
  const x = Math.max(0, Math.min(1 - w, nose.x * 0.7 + eye.x * 0.3 - w / 2));
  const y = Math.max(0, Math.min(1 - h, nose.y * 0.7 + eye.y * 0.3 - h / 2));
  return { ...base, automaticRegion: true, muzzle: { x, y, w, h } };
}

function bow(frame: BodyFrame) {
  const anatomy = frame.dogs[0]?.anatomy;
  if (!anatomy || anatomy.posture === "sit" || anatomy.posture === "lie") return false;
  const points = Object.fromEntries(anatomy.points.map((p) => [quadrupedKeypoints[p.id], p]));
  return interpretKeypoints(points).playBow;
}

// Work in source time. A clipped sound uses relative seconds, body samples use absolute seconds.
export function describeMoment(frames: readonly BodyFrame[], start: number, end: number) {
  const local = frames.filter((f) => f.at >= start - 0.25 && f.at <= end + 0.25);
  const multiple = local.some((f) => f.dogs.length > 1);
  if (multiple) return { multiple, detail: "Viac psov v zábere. Zdroj zvuku je neistý." };
  const visible = local.filter((f) => f.dogs.length === 1);
  if (!visible.length)
    return {
      multiple,
      detail: frames.length ? "V tomto okamihu sa psa nepodarilo rozpoznať." : "",
    };
  const tracks = new Set(visible.map((f) => f.dogs[0].trackId).filter(Boolean));
  if (tracks.size > 1)
    return { multiple: true, detail: "Sledovanie sa prerušilo. Nemožno potvrdiť rovnakého psa." };
  const postures = visible.map((f) => f.dogs[0].anatomy?.posture);
  const posture = postures[0];
  const parts: string[] = [];
  if (posture && postures.every((p) => p === posture)) {
    parts.push(postureNames[posture] + (visible.length === 1 ? " (jedna snímka)" : ""));
  } else if (new Set(postures.filter(Boolean)).size > 1) {
    parts.push("Odhady postoja sa líšia");
  } else parts.push("Postoj neurčený");

  const repeatedBow = visible.length >= 2 && visible.length === local.length && visible.every(bow);
  if (repeatedBow) parts.push("predok tela nízko, zadok hore");
  const facing = visible.map((f) => {
    const head = face(f);
    if (!head) return 0;
    const dx = (head.nose.x - head.neck.x) / head.box.w;
    return Math.abs(dx) > 0.18 ? Math.sign(dx) : 0;
  });
  const measured = facing.filter(Boolean);
  if (measured.length >= 2 && measured.every((d) => d === measured[0]))
    parts.push(measured[0] > 0 ? "hlava doprava v obraze" : "hlava doľava v obraze");
  else if (measured.length === 1) {
    const direction = measured[0];
    parts.push(direction === 1 ? "hlava doprava (1 snímka)" : "hlava doľava (1 snímka)");
  } else if (
    measured.length === 0 &&
    visible.some((f) => f.dogs[0].anatomy?.points.some((p) => p.id === 2))
  ) {
    parts.push("viditeľný nos");
  }
  const heights = visible.map((f) => {
    const { anatomy, box } = f.dogs[0];
    const nose = anatomy?.points.find((p) => p.id === 2);
    const neck = anatomy?.points.find((p) => p.id === 3);
    return nose && neck && box.h > 0 ? (nose.y - neck.y) / box.h : null;
  });
  if (heights.length >= 2 && heights.every((h) => h !== null && h > 0.12))
    parts.push("nos pod úrovňou krku");
  if (heights.length >= 2 && heights.every((h) => h !== null && h < -0.12))
    parts.push("nos nad úrovňou krku");
  return { multiple, repeatedBow, detail: parts.join(" · ") };
}

export function interpretMoment(
  event: VocalEvent,
  context: Context,
  options: {
    events: VocalEvent[];
    frames: readonly BodyFrame[];
    offset: number;
    interference?: readonly string[];
    signals?: readonly BodySignal[];
    breed?: string;
    dogLabel?: string;
  },
): VocalInterpretation & { body: string } {
  const { frames, offset, events, breed, dogLabel } = options;
  const scene = describeMoment(frames, offset + event.start, offset + event.end);
  const cues = new Set(scene.multiple ? [] : options.signals);
  const marked = bodySignals.filter(([id]) => cues.has(id)).map(([, label]) => label);
  const body = scene.detail;
  const summary = [body, marked.length ? "Označené pri zvuku: " + marked.join(", ") : ""]
    .filter(Boolean)
    .join(". ");
  const result = interpretVocalEvent(event, context, {
    events,
    breed,
    dogLabel,
    bodySummary: summary,
  });
  const base = { ...result, body };
  if (options.interference?.length) {
    return {
      ...base,
      confidence: "nízka",
      caption: "Možný psí zvuk v zmiešanej nahrávke.",
      meaning: "V zvukovom okne sú aj ďalšie signály. Zdroj ani význam nie sú spoľahlivo určené.",
      evidence: [
        result.evidence[0],
        "Možný prekrývajúci sa zvuk: " + options.interference.join(", "),
        summary,
      ].filter(Boolean),
    };
  }
  if (scene.multiple)
    return {
      ...base,
      confidence: "nízka",
      caption: "Zdroj zvuku je neistý.",
      evidence: [result.evidence[0], scene.detail],
      meaning: scene.detail,
    };
  const play =
    (scene.repeatedBow || cues.has("bow")) &&
    (cues.has("loose") || cues.has("tailLoose") || cues.has("reciprocal"));
  const caution =
    [
      "stiff",
      "avoid",
      "tucked",
      "tailStiff",
      "weightBack",
      "whaleEye",
      "piloerection",
      "weightForward",
    ].some((id) => cues.has(id as BodySignal)) ||
    (cues.has("earsBack") && cues.has("lip"));
  if (caution && (play || context === "play"))
    return {
      ...base,
      confidence: "nízka",
      caption: "Zmiešané signály. Daj mi chvíľu.",
      meaning: "Pri tomto zvuku ste označili aj možné známky napätia. Doprajte psovi prestávku.",
    };
  if (caution)
    return {
      ...base,
      confidence: "nízka",
      caption: "Možno potrebujem viac priestoru.",
      meaning: "Označené prejavy môžu sprevádzať neistotu. Samotný zvuk príčinu neprezradí.",
    };
  if (
    play &&
    (event.vocal === "bark" || event.vocal === "growl") &&
    (context === "play" || context === "unknown")
  )
    return {
      ...base,
      confidence: "nízka",
      caption: "Zahráme sa?",
      meaning: "Úklona a uvoľnenosť alebo striedanie rolí môžu spolu so zvukom naznačovať hru.",
    };
  if (scene.repeatedBow && event.vocal === "bark" && (context === "unknown" || context === "play"))
    return {
      ...base,
      confidence: "nízka",
      caption: "Možno ťa pozývam do hry.",
      meaning:
        "Pri štekaní zostáva predok tela nižšie než zadná časť. Podobne môže vyzerať aj naťahovanie.",
    };
  if (context === "unknown" && event.vocal === "bark") {
    // Only use a local run of barks. Do not mix in unrelated calls elsewhere in the recording.
    const index = events.indexOf(event);
    if (index >= 0) {
      let left = index,
        right = index;
      while (
        left > 0 &&
        events[left - 1].vocal === "bark" &&
        events[left].start - events[left - 1].end <= 3
      )
        left--;
      while (
        right + 1 < events.length &&
        events[right + 1].vocal === "bark" &&
        events[right + 1].start - events[right].end <= 3
      )
        right++;
      const series = events.slice(left, right + 1);
      const ambiguous = frames.some(
        (f) =>
          f.dogs.length > 1 &&
          f.at >= offset - 0.25 + events[left].start &&
          f.at <= offset + events[right].end + 0.25,
      );
      if (!ambiguous && series.length >= 3) {
        const { pattern } = classifyBarkSequence(series);
        if (pattern === "poplach/frustrácia")
          return {
            ...base,
            caption: index === left ? "Pozor, niečo sa deje!" : "Stále ma to rozrušuje.",
            meaning:
              "Rýchla séria drsnejších štekov môže byť reakciou na podnet alebo prejavom frustrácie.",
          };
        if (pattern === "kontakt/hra")
          return {
            ...base,
            caption: index === left ? "Si tam?" : "Ozveš sa mi?",
            meaning: "Tonálnejší štekot s prestávkami môže sprevádzať pokus o kontakt alebo hru.",
          };
      }
    }
  }
  return base;
}
