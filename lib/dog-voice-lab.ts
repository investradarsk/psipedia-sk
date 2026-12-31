import { breedCautions } from "./dog-breed-cautions.ts";
import {
  calibrateConfidence,
  classifyBarkSequence,
  HARSH_ROUGHNESS,
  TONAL_TONALITY,
  vocalRepertoireEvidence,
} from "./dog-voice-evidence.ts";

export { breedCautions };

export const CLIP_LIMIT_SECONDS = 30;
export const EXTENDED_CLIP_SECONDS = 60;
export const CLIP_LIMIT_BYTES = 500 * 1024 * 1024;
export const DIRECT_AUDIO_DECODE_LIMIT = 40 * 1024 * 1024;

export function dogVoiceMediaKind(file: { type: string; name: string }): "audio" | "video" | null {
  if (file.type.startsWith("audio/") || /\.(mp3|m4a|wav|aac|ogg|opus|flac)$/i.test(file.name))
    return "audio";
  if (file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) return "video";
  return null;
}

/** The local decoder sees only a bounded time window regardless of source size. */
export function selectClipWindow(
  total: number,
  requestedStart = 0,
  requestedDuration = CLIP_LIMIT_SECONDS,
  limit = CLIP_LIMIT_SECONDS,
) {
  if (!Number.isFinite(total) || total <= 0) return { start: 0, duration: 0 };
  const maxStart = Math.max(0, total - Math.min(1, total));
  const start = Math.min(
    maxStart,
    Math.max(0, Number.isFinite(requestedStart) ? requestedStart : 0),
  );
  const duration = Math.min(
    total - start,
    limit === EXTENDED_CLIP_SECONDS ? limit : CLIP_LIMIT_SECONDS,
    Math.max(
      Math.min(1, total),
      Number.isFinite(requestedDuration) ? requestedDuration : CLIP_LIMIT_SECONDS,
    ),
  );
  return { start, duration };
}

export function needsStreamingAudio(
  fileSize: number,
  start: number,
  duration: number,
  sourceDuration: number,
) {
  return (
    duration > CLIP_LIMIT_SECONDS ||
    fileSize > DIRECT_AUDIO_DECODE_LIMIT ||
    start > 0.001 ||
    sourceDuration - duration > 0.001
  );
}

export type Context = "unknown" | "play" | "alert" | "attention" | "distance" | "alone";
export type Vocal = "bark" | "growl" | "howl" | "whimper" | "yip" | "dog";
export type SoundScore = { categoryName: string; score: number };
export type Box = { x: number; y: number; w: number; h: number };
export type AcousticFeatures = {
  /** Strongest spectral component in the dog-relevant band, not a proven fundamental frequency. */
  dominantHz: number;
  spectralCentroidHz: number;
  /** 0 = broadband/noisy, 1 = narrowband/tonal. */
  tonality: number;
  /** Spectral-flatness/ZCR proxy: higher means harsher and less purely tonal. */
  roughness: number;
  zeroCrossingRate: number;
  crestFactor: number;
};
export type SoundWindow = {
  uncertainWhimper?:boolean;
  background?: string[];
  start: number;
  end: number;
  vocal: Vocal | null;
  score: number;
  energy: number;
  acoustic?: AcousticFeatures;
};
export type VocalEvent = {
  uncertainWhimper?:boolean;
  start: number;
  end: number;
  vocal: Vocal;
  score: number;
  energy?: number;
  acoustic?: AcousticFeatures;
};

export const vocalNames: Record<Vocal, string> = {
  bark: "Štekot",
  growl: "Vrčanie",
  howl: "Vytie",
  whimper: "Kňučanie",
  yip: "Krátke zakňučanie",
  dog: "Psí zvuk",
};

const soundMap: Record<string, Vocal> = {
  bark: "bark",
  "bow-wow": "bark",
  growling: "growl",
  howl: "howl",
  "whimper (dog)": "whimper",
  yip: "yip",
  dog: "dog",
};

export const MIN_DOG_AUDIO_RMS = 0.00006;

/** Original PCM is preserved for display. A bounded gain pass can recover
 * quiet calls; removing DC and protecting peak amplitude avoids clipping.
 * Amplification alone never counts as a dog sound. */
export function prepareDogAudioWindow(slice: Float32Array, size = 15600) {
  const clean = new Float32Array(size);
  const mean = slice.length ? slice.reduce((sum, sample) => sum + sample, 0) / slice.length : 0;
  let peak = 0;
  for (let i = 0; i < Math.min(slice.length, size); i++) {
    clean[i] = slice[i] - mean;
    peak = Math.max(peak, Math.abs(clean[i]));
  }
  const energy = rms(clean.subarray(0, Math.min(slice.length, size)));
  const gain = Math.min(64, 0.055 / Math.max(energy, 1e-8), 0.88 / Math.max(peak, 1e-8));
  return {
    clean,
    energy,
    boosted:
      energy >= MIN_DOG_AUDIO_RMS && gain > 1.6
        ? Float32Array.from(clean, (sample) => sample * gain)
        : null,
  };
}

export function vocalFromScores(scores: SoundScore[]) {
  // Scores are uncalibrated model outputs, not probabilities of an intent.
  const sorted = scores.filter((s) => Number.isFinite(s.score)).sort((a, b) => b.score - a.score);
  const top = sorted.slice(0, 5);
  const canine = (s: SoundScore) => soundMap[s.categoryName.toLowerCase()];
  const strong = top.find((s) => canine(s) && canine(s) !== "dog" && s.score >= 0.35);
  if (strong) return { vocal: canine(strong), score: strong.score };
  const generic = top.find((s) => canine(s) === "dog" && s.score >= 0.35);
  // A weak specific subtype needs corroboration by the model's dog class.
  // Never infer a growl or whimper merely because a recording is quiet.
  if (generic) {
    const specific = sorted
      .slice(0, 10)
      .find(
        (s, index) =>
          canine(s) &&
          canine(s) !== "dog" &&
          (s.score >= 0.16 ||
            (index < 6 && canine(s) === "whimper" && generic.score >= 0.6 && s.score >= 0.14)),
      );
    return specific
      ? { vocal: canine(specific), score: specific.score }
      : { vocal: "dog" as Vocal, score: generic.score };
  }
  const candidate = sorted
    .slice(0, 3)
    .find((s) => canine(s) && canine(s) !== "dog" && s.score >= 0.26);
  const support = sorted.find((s) => canine(s) === "dog" && s.score >= 0.18);
  if (candidate && support) return { vocal: canine(candidate), score: candidate.score };
  return { vocal: null, score: 0 };
}

export function chooseDogAudioResult(original: SoundScore[], enhanced: SoundScore[]) {
  const raw = vocalFromScores(original),
    loud = vocalFromScores(enhanced);
  if (raw.vocal && raw.vocal !== "dog" && raw.score >= 0.35) return raw;
  if (!loud.vocal) return raw;
  if (raw.vocal === "dog" && loud.vocal !== "dog") return loud;
  if (raw.vocal && raw.vocal !== "dog")
    return raw.vocal === loud.vocal && loud.score > raw.score ? loud : raw;
  // A boosted-only weak subtype is not enough; require a strong canine
  // result or the same subtype corroborated by the original classification.
  const rawDog = Math.max(
    0,
    ...original.filter((s) => soundMap[s.categoryName.toLowerCase()]).map((s) => s.score),
  );
  const enhancedDog = Math.max(
    0,
    ...enhanced.filter((s) => soundMap[s.categoryName.toLowerCase()]).map((s) => s.score),
  );
  if (!raw.vocal && loud.score < 0.35 && enhancedDog < 0.35) return raw;
  if (!raw.vocal && rawDog < 0.08 && enhancedDog < 0.5) return raw;
  return loud.score >= raw.score || !raw.vocal ? loud : raw;
}

/**
 * A second, conservative inference view for noisy 16 kHz audio.
 * Two second-order Butterworth sections (80–2800 Hz). Never replaces the
 * original signal or its acoustic descriptors, and only recovers a strong
 * result when the unfiltered classification returned no canine sound.
 */
export function bandLimitDogAudio(samples: Float32Array): Float32Array {
  const sections = [
    [
      0.15998788597519945, 0.3199757719503989, 0.15998788597519945, -0.5897570242485554,
      0.24547883054732833,
    ],
    [1, -2, 1, -1.9556481342795147, 0.9566628758628803],
  ] as const;
  const output = new Float32Array(samples.length);
  const state = sections.map(() => [0, 0]);
  for (let i = 0; i < samples.length; i++) {
    let v = Number.isFinite(samples[i]) ? samples[i] : 0;
    for (let j = 0; j < sections.length; j++) {
      const [b0, b1, b2, a1, a2] = sections[j];
      const [z1, z2] = state[j];
      const y = b0 * v + z1;
      state[j][0] = b1 * v - a1 * y + z2;
      state[j][1] = b2 * v - a2 * y;
      v = y;
    }
    output[i] = v;
  }
  return output;
}

/** Only recheck a shifted window when the original has borderline dog evidence.
 * Preserve all accepted events; never invent a specific subtype from the retry.
 * Mixed-animal recordings remain uncertain. */
export function hasBorderlineDogEvidence(scores: readonly SoundScore[]) {
  return scores.some(
    (score) =>
      score.categoryName.toLowerCase() === "dog" &&
      Number.isFinite(score.score) &&
      score.score >= 0.25,
  );
}

export function recoverShiftedGenericDogAudio(
  detected: ReturnType<typeof chooseDogAudioResult>,
  original: SoundScore[],
  shifted: SoundScore[],
) {
  if (detected.vocal || !hasBorderlineDogEvidence(original)) return detected;
  const alternate = vocalFromScores(shifted);
  return alternate.vocal === "dog" && alternate.score >= 0.35 ? alternate : detected;
}

export function recoverBandLimitedDogAudio(
  detected: ReturnType<typeof chooseDogAudioResult>,
  filtered: SoundScore[],
  boosted: SoundScore[],
) {
  if (detected.vocal) return detected;
  const alternate = chooseDogAudioResult(filtered, boosted);
  return alternate.vocal && alternate.score >= 0.35 ? alternate : detected;
}

function weightedAcoustic(windows: SoundWindow[]): AcousticFeatures | undefined {
  const measured = windows.filter((w) => w.acoustic);
  if (!measured.length) return undefined;
  const weight = (w: SoundWindow) =>
    Math.max(MIN_DOG_AUDIO_RMS, w.energy) * Math.max(0.01, w.end - w.start);
  const total = measured.reduce((sum, w) => sum + weight(w), 0);
  const average = (key: keyof AcousticFeatures) =>
    measured.reduce((sum, w) => sum + (w.acoustic?.[key] ?? 0) * weight(w), 0) / total;
  return {
    dominantHz: average("dominantHz"),
    spectralCentroidHz: average("spectralCentroidHz"),
    tonality: average("tonality"),
    roughness: average("roughness"),
    zeroCrossingRate: average("zeroCrossingRate"),
    crestFactor: average("crestFactor"),
  };
}

export function mergeVocalWindows(windows: SoundWindow[]): VocalEvent[] {
  const grouped: SoundWindow[][] = [];
  for (const w of windows) {
    if (!w.vocal || w.energy < MIN_DOG_AUDIO_RMS || w.end <= w.start) continue;
    const previous = grouped.at(-1);
    const last = previous?.at(-1);
    if (previous && last?.vocal === w.vocal && w.start <= last.end + 0.05) previous.push(w);
    else grouped.push([w]);
  }
  return grouped.map((group) => ({
    start: group[0].start,
    end: group.at(-1)?.end ?? group[0].end,
    vocal: group[0].vocal as Vocal,
    ...(group.every(w=>w.uncertainWhimper)?{uncertainWhimper:true}:{}),
    score: Math.max(...group.map((w) => w.score)),
    energy:
      group.reduce((sum, w) => sum + w.energy * Math.max(0.01, w.end - w.start), 0) /
      group.reduce((sum, w) => sum + Math.max(0.01, w.end - w.start), 0),
    ...(weightedAcoustic(group) ? { acoustic: weightedAcoustic(group) } : {}),
  }));
}

/**
 * Local PCM descriptors used only as supporting evidence. Yin & McCowan
 * (2004) found disturbance barks tended to be harsher, lower, longer and
 * more rapidly repeated, while isolation/play barks were more tonal and
 * modulated. Morton's motivational-structural rules make the same broad
 * low/harsh versus high/tonal distinction. Neither result turns a bark
 * into a literal sentence, and pitch must be compared within the dog/clip.
 */
export function acousticFeatures(samples: Float32Array, sampleRate = 16000): AcousticFeatures {
  const finite = Array.from(samples, (x) => (Number.isFinite(x) ? x : 0));
  if (!finite.length || sampleRate <= 0)
    return {
      dominantHz: 0,
      spectralCentroidHz: 0,
      tonality: 0,
      roughness: 0,
      zeroCrossingRate: 0,
      crestFactor: 0,
    };
  const mean = finite.reduce((sum, x) => sum + x, 0) / finite.length;
  let crossings = 0;
  let peak = 0;
  let energy = 0;
  for (let i = 0; i < finite.length; i++) {
    const x = finite[i] - mean;
    peak = Math.max(peak, Math.abs(x));
    energy += x * x;
    if (i && (finite[i - 1] - mean) * x < 0) crossings++;
  }
  const rootMeanSquare = Math.sqrt(energy / finite.length);
  let size = 1;
  while (size < Math.min(16384, finite.length)) size *= 2;
  size = Math.max(256, size);
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  const count = Math.min(size, finite.length);
  for (let i = 0; i < count; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, count - 1));
    real[i] = (finite[i] - mean) * window;
  }
  transformSpectrum(real, imaginary);
  let total = 0;
  let weighted = 0;
  let logTotal = 0;
  let bins = 0;
  let dominantHz = 0;
  let dominantMagnitude = 0;
  for (let bin = 1; bin < size / 2; bin++) {
    const hz = (bin * sampleRate) / size;
    if (hz < 50 || hz > Math.min(6000, sampleRate / 2)) continue;
    const magnitude = Math.hypot(real[bin], imaginary[bin]);
    total += magnitude;
    weighted += hz * magnitude;
    logTotal += Math.log(magnitude + 1e-12);
    bins++;
    if (magnitude > dominantMagnitude) {
      dominantMagnitude = magnitude;
      dominantHz = hz;
    }
  }
  const arithmetic = bins ? total / bins : 0;
  const geometric = bins ? Math.exp(logTotal / bins) : 0;
  const flatness = arithmetic > 0 ? Math.min(1, geometric / arithmetic) : 0;
  const tonality = total > 0 ? Math.min(1, dominantMagnitude / total) : 0;
  const zeroCrossingRate = crossings / Math.max(1, finite.length - 1);
  return {
    dominantHz,
    spectralCentroidHz: total > 0 ? weighted / total : 0,
    tonality,
    roughness: Math.min(1, flatness * 0.75 + Math.min(1, zeroCrossingRate * 4) * 0.25),
    zeroCrossingRate,
    crestFactor: rootMeanSquare > 0 ? peak / rootMeanSquare : 0,
  };
}

/** Conservative Slovak cues in a user-supplied description, never an acoustic inference. */
export function uncertainNote(clean: string) {
  return /\b(nie|bez|ziadn\w*|ne(?!o\b)\w+|nikdy|ani|mozno)\b|\?/.test(clean);
}

export function contextFromNote(note: string): Context {
  const clean = note
    .slice(0, 500)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (!clean.trim()) return "unknown";
  const categories: [Context, RegExp][] = [
    ["play", /\b(hra(li|l|la|me|nie)?|hral(i|a)?|lopti[cč]k\w*|aport\w*|pretrahoval\w*)\b/],
    [
      "alert",
      /\b(zvon[cč]ek|zazvon\w*|klopal\w*|zaklop\w*|cudz\w*|dvere|navstev\w*|okoloiduc\w*|hlasny zvuk)\b/,
    ],
    ["attention", /\b(pozornost|pohladk\w*|kontakt|pamlsk\w*|odmena|odmenu)\b/],
    ["distance", /\b(odstup|zlak\w*|ustup\w*|ohroz\w*|branil\w*|nepohod\w*)\b/],
    ["alone", /\b(ostal sam|zostal sam|bol sam|sam doma|odisiel som|odisla som|odlucen\w*)\b/],
  ];
  // Negation or conflicting cues require an explicit choice; do not pretend to understand arbitrary prose.
  if (uncertainNote(clean)) return "unknown";
  const matches = categories.filter(([, pattern]) => pattern.test(clean));
  return matches.length === 1 ? matches[0][0] : "unknown";
}

export function interpretation(vocal: Vocal, context: Context): string {
  if (context === "alone")
    return "Zvuk môže súvisieť s odlúčením, očakávaním alebo iným podnetom. Sám osebe nepotvrdzuje separačnú úzkosť.";
  if (context === "play" && vocal === "growl")
    return "Vrčanie pri hre môže sprevádzať vzrušenie, ale aj nepohodu. Sledujte uvoľnenosť a reč tela.";
  if (context === "play") return "Môže súvisieť s vzrušením alebo hrou.";
  if (context === "alert") return "Môže ísť o reakciu na podnet. Kontext treba sledovať.";
  if (context === "attention") return "Môže súvisieť so sociálnym kontaktom alebo očakávaním.";
  if (context === "distance" || vocal === "growl")
    return "Môže signalizovať nepohodu alebo potrebu odstupu. Rešpektujte priestor psa.";
  if (vocal === "whimper") return "Kňučanie môže mať rôzne príčiny vrátane očakávania či nepohody.";
  if (vocal === "howl") return "Vytie môže byť sociálnou alebo zvukovou reakciou.";
  return "Zo samotného zvuku sa zámer nedá spoľahlivo určiť.";
}

export function playfulCaption(vocal: Vocal, context: Context): string {
  if (context === "alone") return "Haló, kde si?";
  if (context === "play" && vocal === "growl") return "Počkaj, chvíľočku!";
  if (context === "play") return "Ešte chvíľu sa hrajme!";
  if (context === "alert") return "Počuj, niečo sa deje!";
  if (context === "attention") return "Hej, som tu!";
  if (context === "distance" || vocal === "growl") return "Prosím, nechaj mi priestor.";
  if (vocal === "whimper") return "Všimneš si ma?";
  if (vocal === "howl") return "Halóóó!";
  return "Hej!";
}

/**
 * A short editorial interpretation for video subtitles, not a literal
 * translation. Distinguish the kind and sequence of measured vocalizations
 * rather than repeating one sentence for every event in the same context.
 */
export function contextualCaption(
  vocal: Vocal,
  context: Exclude<Context, "unknown">,
  sequence: { previous?: Vocal; gapBefore: number | null; harshLow: boolean; tonalHigh: boolean },
): string {
  const repeats =
    sequence.previous === vocal && sequence.gapBefore !== null && sequence.gapBefore <= 1;
  if (vocal === "dog") return "Psí zvuk – význam neurčený.";
  if (vocal === "growl") {
    if (context === "play") return "Počkaj, chvíľočku!";
    return sequence.harshLow ? "Potrebujem viac priestoru." : "Nechaj mi chvíľu priestor.";
  }
  if (vocal === "whimper" || vocal === "yip") {
    if (context === "alone") return "Haló, kde si?";
    if (context === "play") return "Ešte som tu!";
    if (context === "distance") return "Potrebujem chvíľu.";
    return "Všimneš si ma?";
  }
  if (vocal === "howl")
    return context === "alone" || context === "attention" ? "Haló, počuješ ma?" : "Halóóó!";
  if (vocal === "bark" && repeats) {
    if (context === "alert") return "Stále sa niečo deje!";
    if (context === "play") return sequence.harshLow ? "Počkaj, pomalšie!" : "Ešte pokračujme!";
    if (context === "attention") return "Hej, venuješ mi pozornosť?";
    if (context === "alone") return "Si ešte niekde tu?";
    if (context === "distance") return "Dopraj mi priestor.";
  }
  return playfulCaption(vocal, context);
}

export type VocalInterpretation = {
  caption: string;
  meaning: string;
  confidence: "nízka" | "stredná";
  alternative: string;
  evidence: string[];
};

export function contextIsComplete(context: Context, situation = "", before = "") {
  return context !== "unknown" && `${situation} ${before}`.trim().length >= 12;
}

function median(values: number[]) {
  const sorted = values
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Two deliberately separate outputs: a first-person caption expressing the
 * most plausible intent, and the evidence/alternative behind it. Confidence
 * is never presented as a percentage because the detectors are uncalibrated
 * for meaning and speaker identity is not inferred from audio alone.
 */
export function interpretVocalEvent(
  event: VocalEvent,
  context: Context,
  options: {
    breed?: string;
    events?: readonly VocalEvent[];
    dogLabel?: string;
    bodySummary?: string;
  } = {},
): VocalInterpretation {
  const events = options.events?.length ? options.events : [event];
  const index = Math.max(0, events.indexOf(event));
  const previous = events[index - 1];
  const next = events[index + 1];
  const gapBefore = previous ? event.start - previous.end : null;
  const gapAfter = next ? next.start - event.end : null;
  const duration = Math.max(0, event.end - event.start);
  const evidence: string[] = [
    `${vocalNames[event.vocal]} v čase ${timeLabel(event.start)}–${timeLabel(event.end)} (${duration.toFixed(1)} s).`,
  ];
  if (gapBefore !== null)
    evidence.push(
      gapBefore <= 1
        ? `Nasleduje rýchlo po predchádzajúcom zvuku (pauza ${gapBefore.toFixed(1)} s), čo môže znamenať vyššie vzrušenie alebo odpoveď iného psa.`
        : `Predchádzajúca pauza trvala ${gapBefore.toFixed(1)} s; dlhšie pauzy môžu znamenať čakanie na odozvu.`,
    );
  if (gapAfter !== null && gapAfter <= 1)
    evidence.push("Ďalší zvuk prichádza do jednej sekundy, séria je rýchla.");
  const acoustic = event.acoustic;
  // This is a recording-level comparison within the same sound class, not a within-dog baseline.
  const comparable = events.filter((item) => item.vocal === event.vocal);
  const clipPitch = median(comparable.map((item) => item.acoustic?.dominantHz ?? 0));
  let harshLow = false;
  let tonalHigh = false;
  if (acoustic?.dominantHz) {
    const relative = clipPitch ? acoustic.dominantHz / clipPitch : 1;
    harshLow = acoustic.roughness >= HARSH_ROUGHNESS && relative <= 0.9;
    tonalHigh =
      acoustic.tonality >= TONAL_TONALITY &&
      acoustic.roughness < HARSH_ROUGHNESS &&
      relative >= 1.1;
    evidence.push(
      `Akustika: dominantná zložka približne ${Math.round(acoustic.dominantHz)} Hz` +
        (clipPitch && comparable.length > 1
          ? ` (${relative < 0.9 ? "nižšia" : relative > 1.1 ? "vyššia" : "podobná"} ako medián tohto záznamu)`
          : "") +
        `, ${acoustic.roughness >= HARSH_ROUGHNESS ? "drsnejší/broadband" : "tonálnejší"} charakter.`,
    );
    if (harshLow)
      evidence.push(
        "Nižší a drsnejší zvuk je podľa Yin & McCowan a Mortona zlučiteľnejší s poplachom, frustráciou alebo žiadosťou o odstup než s uvoľnenou hrou.",
      );
    if (tonalHigh)
      evidence.push(
        "Vyšší a tonálnejší zvuk je zlučiteľnejší s kontaktom, očakávaním, odlúčením alebo hrou než s hrozbou, sám však zámer nepotvrdzuje.",
      );
  } else {
    evidence.push("Akustické črty nie sú pre tento úsek dostupné, preto je záver opatrnejší.");
  }
  if (events.length >= 2) evidence.push(...classifyBarkSequence(events).evidence);
  evidence.push(...vocalRepertoireEvidence(event.vocal, context, duration));
  evidence.push(...breedCautions(options.breed));
  if (options.bodySummary) evidence.push(`Reč tela: ${options.bodySummary}`);
  if (!options.dogLabel)
    evidence.push(
      "Pôvod zvuku nie je priradený ku konkrétnemu psovi. Význam nemožno potvrdiť iba zo zvuku.",
    );
  if (options.dogLabel)
    evidence.push(
      `${options.dogLabel} je priradenie používateľa; systém z nahrávky spoľahlivo neurčuje, ktorý z viacerých psov zvuk vydal.`,
    );

  if (context === "unknown") {
    const possibilities: Record<Vocal, { caption: string; meaning: string }> = {
      bark: {
        caption: harshLow
          ? "Štekot: možná reakcia na podnet alebo potreba odstupu."
          : tonalHigh
            ? "Štekot: možné vzrušenie, hra alebo vyhľadávanie kontaktu."
            : "Štekot: možná reakcia na podnet alebo vyhľadávanie kontaktu.",
        meaning:
          "Štekot môže sprevádzať aj hru, frustráciu či očakávanie. Bez situácie nevieme odlíšiť konkrétny zámer.",
      },
      growl: {
        caption: "Vrčanie: možná žiadosť o priestor, nepohoda alebo hra.",
        meaning:
          "Vrčanie sa vyskytuje aj pri uvoľnenej hre. Samotný zvuk nepreukazuje agresiu; všímajte si napätie a možnosť psa vzdialiť sa.",
      },
      whimper: {
        caption: "Kňučanie: možné očakávanie, potreba kontaktu alebo nepohoda.",
        meaning:
          "Kňučanie môže sprevádzať vzrušenie, odlúčenie, frustráciu aj bolesť. Význam nemožno potvrdiť iba podľa zvuku.",
      },
      howl: {
        caption: "Vytie: možné privolávanie kontaktu alebo odpoveď na zvuk.",
        meaning:
          "Vytie môže súvisieť aj s odlúčením či reakciou na ďalšie zvuky. Bez kontextu nie je možné vybrať jediný význam.",
      },
      yip: {
        caption: "Krátke zakňučanie alebo zaštek: možné vzrušenie, prekvapenie či nepohoda.",
        meaning:
          "Krátky vysoký zvuk môže mať rôzne príčiny. Sledujte situáciu a ďalšie signály; bez nich nemožno vyvodiť zámer.",
      },
      dog: {
        caption: "Psí zvuk: konkrétny druh a význam zatiaľ neurčené.",
        meaning:
          "Model zachytil možný psí zvuk, ale nevie spoľahlivo odlíšiť jeho druh ani potvrdiť pôvodcu pri zmiešaných zvukoch. Bez ďalších údajov by konkrétny preklad bol zavádzajúci.",
      },
    };
    return {
      ...possibilities[event.vocal],
      confidence: "nízka",
      alternative: "Doplňte, čo sa dialo približne 10 sekúnd pred zvukom a na čo pes reagoval.",
      evidence,
    };
  }

  const alternatives: Record<Exclude<Context, "unknown">, string> = {
    play: "Ak telo stuhne, pes sa odvracia alebo prestáva dobrovoľne pokračovať, môže ísť o frustráciu či žiadosť o prestávku.",
    alert:
      "Môže ísť aj o frustráciu z nedostupného podnetu alebo naučenú reakciu; samotný poplach neznamená agresiu.",
    attention:
      "Môže ísť aj o nepohodu, bolesť alebo potrebu ísť von, najmä ak sa správanie náhle zmenilo.",
    distance:
      "Môže ísť aj o prekvapenie alebo frustráciu; pri stuhnutí a tvrdom pohľade zväčšite odstup a neriskujte kontakt.",
    alone:
      "Môže reagovať aj na zvuk za dverami alebo očakávať návrat; jeden záznam nepotvrdzuje separačnú úzkosť.",
  };
  const supportsContext =
    (context === "alert" || context === "distance") && harshLow
      ? true
      : (context === "play" || context === "attention" || context === "alone") && tonalHigh
        ? true
        : false;
  const conflictsContext =
    (context === "play" && (event.vocal === "growl" || harshLow)) ||
    ((context === "alert" || context === "distance") && tonalHigh);
  return {
    caption: contextualCaption(event.vocal, context, {
      previous: previous?.vocal,
      gapBefore,
      harshLow,
      tonalHigh,
    }),
    meaning: interpretation(event.vocal, context),
    confidence:
      supportsContext && !conflictsContext && Boolean(options.dogLabel)
        ? calibrateConfidence({
            detectorScore: event.score,
            evidenceCount: 1, // repeated descriptions of the same acoustic signal are not independent
            conflicts: 0,
            contextKnown: true,
          }).label
        : "nízka",
    alternative: alternatives[context],
    evidence,
  };
}

export function timeLabel(seconds: number) {
  const value = Math.max(0, Math.floor(seconds * 10));
  return (
    Math.floor(value / 600)
      .toString()
      .padStart(2, "0") +
    ":" +
    (Math.floor(value / 10) % 60).toString().padStart(2, "0") +
    "." +
    (value % 10)
  );
}

export function srtTime(seconds: number) {
  const value = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, length = 2) => String(n).padStart(length, "0");
  return (
    pad(Math.floor(value / 3600000)) +
    ":" +
    pad(Math.floor(value / 60000) % 60) +
    ":" +
    pad(Math.floor(value / 1000) % 60) +
    "," +
    pad(value % 1000, 3)
  );
}

// Keep short captions readable without changing measured sound durations.
export function captionEnd(events: readonly VocalEvent[], index: number, duration: number) {
  const event = events[index];
  return Math.min(
    duration,
    events[index + 1]?.start ?? duration,
    Math.max(event.end, event.start + 1.8),
  );
}
export function buildSubtitleFile(
  events: VocalEvent[],
  context: Context,
  dogLabels: readonly string[] = [],
  moments: readonly (VocalInterpretation & { body: string })[] = [],
  duration?: number,
) {
  return events
    .map((e, i) => {
      const result =
        moments[i] ??
        interpretVocalEvent(e, context, {
          events,
          dogLabel: dogLabels[i] || undefined,
        });
      return (
        i +
        1 +
        "\n" +
        srtTime(e.start) +
        " --> " +
        srtTime(duration === undefined ? e.end : captionEnd(events, i, duration)) +
        "\n" +
        "[Interpretácia Psipedia" +
        (dogLabels[i] ? ` · ${dogLabels[i]}` : "") +
        ` · istota ${result.confidence}] ` +
        result.caption +
        (moments[i]?.body ? "\n" + moments[i].body : "") +
        "\n"
      );
    })
    .join("\n");
}

export function rms(samples: Float32Array) {
  if (!samples.length) return 0;
  let sum = 0;
  for (const x of samples) sum += x * x;
  return Math.sqrt(sum / samples.length);
}

export function waveform(samples: Float32Array, count = 96): number[] {
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor((samples.length * i) / count);
    const end = Math.floor((samples.length * (i + 1)) / count);
    return rms(samples.subarray(start, end));
  });
}

export function roiAround(x: number, y: number): Box {
  const w = 0.22,
    h = 0.16;
  return {
    x: Math.max(0, Math.min(1 - w, x - w / 2)),
    y: Math.max(0, Math.min(1 - h, y - h / 2)),
    w,
    h,
  };
}

export function transformSpectrum(real: Float64Array, imaginary: Float64Array) {
  const size = real.length;
  // Iterative radix-2 FFT; bounded to 16k samples per classifier window.
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const angle = (-2 * Math.PI) / length;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let factorReal = 1;
      let factorImaginary = 0;
      for (let offset = 0; offset < length / 2; offset++) {
        const even = start + offset;
        const odd = even + length / 2;
        const oddReal = real[odd] * factorReal - imaginary[odd] * factorImaginary;
        const oddImaginary = real[odd] * factorImaginary + imaginary[odd] * factorReal;
        real[odd] = real[even] - oddReal;
        imaginary[odd] = imaginary[even] - oddImaginary;
        real[even] += oddReal;
        imaginary[even] += oddImaginary;
        const nextReal = factorReal * stepReal - factorImaginary * stepImaginary;
        factorImaginary = factorReal * stepImaginary + factorImaginary * stepReal;
        factorReal = nextReal;
      }
    }
  }
}
