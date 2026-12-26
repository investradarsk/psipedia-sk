export const CLIP_LIMIT_SECONDS = 30;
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
) {
  if (!Number.isFinite(total) || total <= 0) return { start: 0, duration: 0 };
  const maxStart = Math.max(0, total - Math.min(1, total));
  const start = Math.min(
    maxStart,
    Math.max(0, Number.isFinite(requestedStart) ? requestedStart : 0),
  );
  const duration = Math.min(
    total - start,
    CLIP_LIMIT_SECONDS,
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
  return fileSize > DIRECT_AUDIO_DECODE_LIMIT || start > 0.001 || sourceDuration - duration > 0.001;
}

export type Context = "unknown" | "play" | "alert" | "attention" | "distance" | "alone";
export type Vocal = "bark" | "growl" | "howl" | "whimper" | "yip" | "dog";
export type SoundScore = { categoryName: string; score: number };
export type Box = { x: number; y: number; w: number; h: number };
export type SoundWindow = {
  start: number;
  end: number;
  vocal: Vocal | null;
  score: number;
  energy: number;
};
export type VocalEvent = { start: number; end: number; vocal: Vocal; score: number };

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

export function mergeVocalWindows(windows: SoundWindow[]): VocalEvent[] {
  const events: VocalEvent[] = [];
  for (const w of windows) {
    if (!w.vocal || w.energy < MIN_DOG_AUDIO_RMS || w.end <= w.start) continue;
    const previous = events.at(-1);
    if (previous && previous.vocal === w.vocal && w.start <= previous.end + 0.05) {
      previous.end = w.end;
      previous.score = Math.max(previous.score, w.score);
    } else events.push({ start: w.start, end: w.end, vocal: w.vocal, score: w.score });
  }
  return events;
}

/** Conservative Slovak cues in a user-supplied description, never an acoustic inference. */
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
  if (/\b(nie|nebol|nebola|nebolo|nehral|neostal|nezostal|nezazvonil|bez)\b/.test(clean))
    return "unknown";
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

export function buildSubtitleFile(events: VocalEvent[], context: Context) {
  return events
    .map(
      (e, i) =>
        i +
        1 +
        "\n" +
        srtTime(e.start) +
        " --> " +
        srtTime(e.end) +
        "\n" +
        "[Interpretácia Psipedia] " +
        playfulCaption(e.vocal, context) +
        "\n",
    )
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
