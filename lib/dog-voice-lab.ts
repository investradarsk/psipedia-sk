export const CLIP_LIMIT_SECONDS = 30;
export const CLIP_LIMIT_BYTES = 500 * 1024 * 1024;
export const DIRECT_AUDIO_DECODE_LIMIT = 40 * 1024 * 1024;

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

export function vocalFromScores(scores: SoundScore[]) {
  // Scores are uncalibrated model outputs, not probabilities of an intent.
  const sorted = scores.filter((s) => Number.isFinite(s.score)).sort((a, b) => b.score - a.score);
  const top = sorted.slice(0, 5);
  const detected = top.find((s) => soundMap[s.categoryName.toLowerCase()] && s.score >= 0.35);
  if (!detected) return { vocal: null, score: 0 };
  const vocal = soundMap[detected.categoryName.toLowerCase()];
  const specific = top.find(
    (s) =>
      soundMap[s.categoryName.toLowerCase()] !== "dog" &&
      soundMap[s.categoryName.toLowerCase()] &&
      s.score >= 0.35,
  );
  return specific
    ? { vocal: soundMap[specific.categoryName.toLowerCase()], score: specific.score }
    : { vocal, score: detected.score };
}

export function mergeVocalWindows(windows: SoundWindow[]): VocalEvent[] {
  const events: VocalEvent[] = [];
  for (const w of windows) {
    if (!w.vocal || w.energy < 0.001 || w.end <= w.start) continue;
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
