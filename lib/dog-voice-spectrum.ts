import { transformSpectrum, MIN_DOG_AUDIO_RMS } from "./dog-voice-lab.ts";

const size = 512;
const bands = 24;
const hann = Float64Array.from(
  { length: size },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)),
);
const mel = (hz: number) => Math.log1p(hz / 700);
const bins = Array.from({ length: size / 2 }, (_, i) => {
  const pos = ((mel((i * 16000) / size) - mel(60)) / (mel(7600) - mel(60))) * (bands + 1);
  return { lo: Math.floor(pos) - 1, fraction: pos - Math.floor(pos) };
});

// Same 16 kHz, DC-corrected window as YAMNet. Pool spectral shape over
// active frames so microphone gain and leading silence have less influence.
export function canineSpectrum(samples: Float32Array) {
  if (samples.length !== 15600) return null;
  const real = new Float64Array(size),
    imaginary = new Float64Array(size);
  const frames = [];
  let peak = 0;
  for (let start = 0; start + size <= samples.length; start += 256) {
    let energy = 0;
    for (let i = 0; i < size; i++) {
      real[i] = samples[start + i] * hann[i];
      energy += real[i] * real[i];
    }
    peak = Math.max(peak, energy);
    imaginary.fill(0);
    transformSpectrum(real, imaginary);
    const powers = new Float64Array(bands);
    for (let i = 1; i < bins.length; i++) {
      const { lo, fraction } = bins[i];
      const power = real[i] ** 2 + imaginary[i] ** 2;
      if (lo >= 0 && lo < bands) powers[lo] += power * (1 - fraction);
      if (lo + 1 >= 0 && lo + 1 < bands) powers[lo + 1] += power * fraction;
    }
    frames.push({ energy, powers });
  }
  if (!Number.isFinite(peak) || peak < size * MIN_DOG_AUDIO_RMS ** 2) return null;
  const active = frames.filter((f) => f.energy >= peak * 0.02);
  if (active.length < 4) return null;
  const features: number[] = [];
  for (let b = 0; b < bands; b++) {
    const values = active.map((f) => Math.log(1e-6 + f.powers[b] / (size * f.energy)));
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    features.push(mean, Math.sqrt(variance));
  }
  return features;
}
