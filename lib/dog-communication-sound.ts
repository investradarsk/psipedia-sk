import type { SoundScore, SoundWindow, VocalEvent } from "./dog-voice-lab";

// The YAMNet labels can overlap. They are not isolated source channels.
export function competingSounds(scores: readonly SoundScore[]) {
  const labels = new Set<string>();
  for (const { categoryName, score } of scores) {
    if (!Number.isFinite(score) || score < 0.35) continue;
    if (/speech|conversation|narration|child screaming|laughter|singing|shout/i.test(categoryName))
      labels.add("ľudský hlas");
    if (/music|instrument/i.test(categoryName)) labels.add("hudba");
    if (/wind noise|traffic|engine|vehicle|white noise|rain|waterfall/i.test(categoryName))
      labels.add("ruch prostredia");
    if (/meow|cat$|horse|neigh|clip[- ]clop|cattle|bird|livestock|sheep|pig$|rooster/i.test(categoryName))
      labels.add("iné zviera");
  }
  return [...labels];
}

// Cumulative mean normalised difference (YIN). Local periodicity of the mix,
// not a dog-specific pitch. Reject frames with weak periodicity.
export function periodicHz(samples: Float32Array, sampleRate = 16000) {
  const low = Math.max(2, Math.floor(sampleRate / 1200)),
    high = Math.ceil(sampleRate / 80);
  const n = samples.length - high;
  if (n < high) return null;
  let sum = 0;
  const diff = new Float64Array(high + 1);
  for (let lag = 1; lag <= high; lag++) {
    let d = 0;
    for (let i = 0; i < n; i++) d += (samples[i] - samples[i + lag]) ** 2;
    sum += d;
    diff[lag] = sum > 1e-12 ? (d * lag) / sum : 1;
    if (lag > low + 1 && diff[lag - 1] < 0.12 && diff[lag] >= diff[lag - 1]) {
      const m = lag - 1;
      const curvature = diff[m - 1] + diff[m + 1] - 2 * diff[m];
      const shift = curvature > 0 ? (diff[m - 1] - diff[m + 1]) / (2 * curvature) : 0;
      const hz = sampleRate / (m + shift);
      return hz >= 80 && hz <= 1200 ? Math.round(hz) : null;
    }
  }
  return null;
}
export function audioTrace(samples: Float32Array) {
  const trace: { at: number; db: number | null; hz: number | null }[] = [];
  for (let i = 0; i < samples.length; i += 800) {
    const part = samples.subarray(i, i + 800);
    let power = 0;
    for (const v of part) power += v * v;
    const db = power > 0 ? Math.round(10 * Math.log10(power / part.length)) : null;
    trace.push({ at: i / 16000, db, hz: db !== null && db >= -65 ? periodicHz(part) : null });
  }
  return trace;
}
export type AudioTrace = ReturnType<typeof audioTrace>;
export function acousticSummary(
  event: VocalEvent,
  windows: readonly SoundWindow[],
  trace: AudioTrace,
) {
  const mix = [
    ...new Set(
      windows
        .filter((w) => w.start < event.end && w.end > event.start)
        .flatMap((w) => w.background ?? []),
    ),
  ];
  const samples = trace.filter((p) => p.at >= event.start && p.at < event.end);
  const tones = samples.flatMap((p) => (p.hz === null ? [] : [p.hz])).sort((a, b) => a - b);
  const db = samples.flatMap((p) => (p.db === null ? [] : [p.db]));
  return {
    mix,
    peakDb: db.length ? Math.max(...db) : null,
    periodicHz:
      !mix.length && tones.length >= 3 && tones.length >= samples.length / 2
        ? tones[Math.floor(tones.length / 2)]
        : null,
  };
}
