import { mean, scale, hidden, bias, output, intercept } from "./dog-voice-esc-weights.ts";
import { canineSpectrum } from "./dog-voice-spectrum.ts";
import { competingSounds } from "./dog-communication-sound.ts";
import { MIN_DOG_AUDIO_RMS, vocalFromScores, prepareDogAudioWindow, type SoundScore } from "./dog-voice-lab.ts";

// This binary model never supplies a vocal subtype, speaker or confidence.
export function canineEvidence(samples: Float32Array) {
  const features = canineSpectrum(samples);
  if (!features || features.length !== mean.length) return null;
  const inputs = features.map((x, j) => (x - mean[j]) / scale[j]);
  let logit = intercept[0];
  for (let i = 0; i < bias.length; i++) {
    let z = bias[i];
    for (let j = 0; j < inputs.length; j++) z += inputs[j] * hidden[i * inputs.length + j];
    logit += Math.tanh(z) * output[i];
  }
  return Number.isFinite(logit) ? 1 / (1 + Math.exp(-logit)) : null;
}

// Isolate a short transient from its surroundings, staying inside the
// current window. Taper both edges to avoid introducing a sharp click.
export function focusCall(samples: Float32Array) {
  const block = 800;
  let best = -1,
    center = 0;
  for (let start = 0; start + block <= samples.length; start += block / 2) {
    let energy = 0;
    for (let i = 0; i < block; i++) energy += samples[start + i] ** 2;
    if (energy > best) {
      best = energy;
      center = start + block / 2;
    }
  }
  const view = new Float32Array(samples.length);
  const middle = Math.floor(view.length / 2);
  for (let i = -4800; i < 4800; i++) {
    const source = center + i;
    if (source < 0 || source >= samples.length) continue;
    const taper = Math.min(1, (4800 - Math.abs(i)) / 400);
    view[middle + i] = samples[source] * taper;
  }
  const prepared = prepareDogAudioWindow(view);
  return prepared.boosted ?? prepared.clean;
}

export function retryDogCandidate(
  original: SoundScore[],
  clean: Float32Array,
  classify: (input: Float32Array) => SoundScore[],
) {
  const weakDog = original.some(
    (s) => s.categoryName.toLowerCase() === "dog" && s.score >= 0.15 && s.score < 0.35,
  );
  if (!weakDog || competingSounds(original).length || (canineEvidence(clean) ?? 0) < 0.95)
    return null;
  const focused = classify(focusCall(clean));
  if (competingSounds(focused).length) return null;
  const confirmed = vocalFromScores(focused);
  if (!confirmed.vocal || confirmed.score < 0.5) return null;
  // The shorter view may change the apparent subtype. Keep only the parent class.
  return { vocal: "dog" as const, score: confirmed.score };
}

// A weak bark at a window edge can be diluted by the rest of the clip.
// Recheck only the time bin being captioned, padded to the model's input length.
// This pass cannot turn energy alone or a generic dog score into a bark.
export function retryShortBark(
  original: SoundScore[],
  bin: Float32Array,
  classify: (samples: Float32Array) => SoundScore[],
) {
  const has = (scores: SoundScore[], label: RegExp, min: number) =>
    scores.some(s => label.test(s.categoryName) && Number.isFinite(s.score) && s.score >= min);
  const bark = /^(bark|bow-wow)$/i;
  if (!has(original, bark, .12) || !has(original, /^dog$/i, .1) ||
      competingSounds(original).length || bin.length > 15600 || bin.length < 640) return null;
  const {clean, energy} = prepareDogAudioWindow(bin, bin.length);
  if (energy < MIN_DOG_AUDIO_RMS) return null;
  const padded = new Float32Array(15600);
  padded.set(clean, Math.floor((padded.length - clean.length) / 2));
  const checked = classify(focusCall(padded));
  if (competingSounds(checked).length || !has(checked, /^dog$/i, .25)) return null;
  const result = vocalFromScores(checked);
  return result.vocal === "bark" && result.score >= .5 ? result : null;
}
