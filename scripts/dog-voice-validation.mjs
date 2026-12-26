#!/usr/bin/env node
/**
 * Offline validation of the dog voice / body-language evidence layer on
 * legally reusable public media. Nothing is bundled into the repository:
 * media are cached outside it (default /tmp/dogvoice-validation-cache).
 *
 * Audio: FSD50K dev set (Fonseca et al. 2020, Zenodo 4060432). Ground truth
 * and per-clip licence metadata come from Zenodo; individual waveforms are
 * fetched from the Hugging Face mirror Fhrozen/FSD50k because Zenodo ships
 * only multi-GB split archives. Only clips licensed CC0 or CC BY are used
 * (see isCalibrationLicence); CC BY-NC and Sampling+ clips are excluded.
 *
 * Photos: Wikimedia Commons sitting/standing/lying dogs, CC0/CC BY/public
 * domain only, visually checked, with a hand-drawn dog box per photo
 * (tests/fixtures/dog-voice-lab/validation-photos.json). Category labels on
 * Commons are noisy, so every sample photo was inspected by a human.
 *
 * Run: node --experimental-strip-types scripts/dog-voice-validation.mjs
 * Requires: unzip and ffmpeg on PATH, network access to Zenodo/HF/Commons.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { acousticFeatures } from "../lib/dog-voice-lab.ts";
import { classifyBarkSequence } from "../lib/dog-voice-evidence.ts";
import { estimatePosture } from "../lib/dog-voice-body.ts";
import {
  deterministicSample,
  isCalibrationLicence,
  validationMetrics,
} from "../lib/dog-voice-validation.ts";

const cache = process.env.DOGVOICE_CACHE ?? "/tmp/dogvoice-validation-cache";
fs.mkdirSync(path.join(cache, "audio"), { recursive: true });
fs.mkdirSync(path.join(cache, "photos"), { recursive: true });
const median = (values) =>
  values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0;

async function download(url, file) {
  if (fs.existsSync(file)) return file;
  const response = await fetch(url, { headers: { "User-Agent": "Psipedia-validation/1.0" } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

/* ---------------- audio: FSD50K sample ---------------- */

async function audioSample() {
  const gtZip = await download(
    "https://zenodo.org/api/records/4060432/files/FSD50K.ground_truth.zip/content",
    path.join(cache, "FSD50K.ground_truth.zip"),
  );
  const metaZip = await download(
    "https://zenodo.org/api/records/4060432/files/FSD50K.metadata.zip/content",
    path.join(cache, "FSD50K.metadata.zip"),
  );
  const read = (zip, name) => execFileSync("unzip", ["-p", zip, name], { maxBuffer: 1 << 28 });
  const info = JSON.parse(read(metaZip, "FSD50K.metadata/dev_clips_info_FSD50K.json"));
  const rows = read(gtZip, "FSD50K.ground_truth/dev.csv")
    .toString()
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const match = line.match(/^(\d+),"(.*?)"(?:,|$)/) ?? line.match(/^(\d+),([^,]*)/);
      return { id: match[1], labels: match[2] };
    })
    .map((row) => ({ ...row, labelSet: new Set(row.labels.split(",")) }));
  const licence = (row) => info[row.id]?.license ?? "";
  const usable = (row) => isCalibrationLicence(licence(row));
  const pools = {
    bark: rows.filter(
      (row) =>
        row.labelSet.has("Bark") &&
        [...row.labelSet].every((l) =>
          ["Bark", "Dog", "Domestic_animals_and_pets", "Animal"].includes(l),
        ) &&
        usable(row),
    ),
    growl: rows.filter(
      (row) =>
        row.labelSet.has("Growling") &&
        row.labelSet.has("Dog") &&
        !row.labelSet.has("Bark") &&
        usable(row),
    ),
    "dog-other": rows.filter(
      (row) => row.labels === "Dog,Domestic_animals_and_pets,Animal" && usable(row),
    ),
    negative: rows.filter(
      (row) =>
        !["Dog", "Bark", "Growling", "Animal"].some((l) => row.labelSet.has(l)) && usable(row),
    ),
  };
  const wanted = { bark: 60, growl: 30, "dog-other": 30, negative: 30 };
  const sample = [];
  for (const [expected, pool] of Object.entries(pools)) {
    for (const row of deterministicSample(pool, wanted[expected])) {
      const file = await download(
        `https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/dev/${row.id}.wav`,
        path.join(cache, "audio", `${row.id}.wav`),
      );
      sample.push({
        id: row.id,
        expected,
        labels: row.labels,
        licence: licence(row),
        uploader: info[row.id].uploader,
        title: info[row.id].title,
        sha256: createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
        file,
      });
    }
  }
  return {
    pools: Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, v.length])),
    sample,
  };
}

function readWav(file) {
  const buffer = fs.readFileSync(file);
  let offset = 12;
  let sampleRate = 44100;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === "fmt ") sampleRate = buffer.readUInt32LE(offset + 12);
    if (id === "data") data = buffer.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  const samples = new Float32Array(Math.floor(data.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2) / 32768;
  return { samples, sampleRate };
}

/** Energy segmentation + the product acoustic descriptors, per clip. */
function analyseClip(file) {
  const { samples, sampleRate } = readWav(file);
  const frame = Math.floor(sampleRate * 0.05);
  const rms = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let energy = 0;
    for (let j = i; j < i + frame; j++) energy += samples[j] * samples[j];
    rms.push(Math.sqrt(energy / frame));
  }
  const threshold = Math.max(0.01, Math.max(...rms, 0) * 0.18);
  const raw = [];
  let start = null;
  rms.forEach((value, i) => {
    if (value >= threshold && start === null) start = i;
    if ((value < threshold || i === rms.length - 1) && start !== null) {
      if ((i - start) * 0.05 >= 0.08) raw.push({ start: start * 0.05, end: i * 0.05 });
      start = null;
    }
  });
  const events = [];
  for (const event of raw) {
    const last = events.at(-1);
    if (last && event.start - last.end < 0.25) last.end = event.end;
    else events.push({ ...event });
  }
  const ratio = sampleRate / 16000;
  const features = events.map((event) => {
    const segment = samples.subarray(
      Math.floor(event.start * sampleRate),
      Math.min(samples.length, Math.floor(event.end * sampleRate)),
    );
    const down = new Float32Array(Math.floor(segment.length / ratio));
    for (let i = 0; i < down.length; i++) {
      const from = Math.floor(i * ratio);
      const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = from; j < to; j++) sum += segment[j];
      down[i] = sum / (to - from);
    }
    return { ...event, duration: event.end - event.start, acoustic: acousticFeatures(down, 16000) };
  });
  return {
    duration: samples.length / sampleRate,
    events: features.length,
    medDuration: median(features.map((f) => f.duration)),
    medRoughness: median(features.map((f) => f.acoustic.roughness)),
    medTonality: median(features.map((f) => f.acoustic.tonality)),
    medDominantHz: median(features.map((f) => f.acoustic.dominantHz)),
    medCentroidHz: median(features.map((f) => f.acoustic.spectralCentroidHz)),
    pattern: classifyBarkSequence(
      features.map((f) => ({ start: f.start, end: f.end, vocal: "bark", acoustic: f.acoustic })),
    ).pattern,
  };
}

/**
 * Exploratory acoustic-only rule, calibrated on this sample. It is NOT the
 * product classifier (YAMNet runs in the browser); it exists to show how far
 * the hand-crafted descriptors alone get, per class.
 */
export function acousticOnlyPredict(clip) {
  if (!clip.events) return "neurčený";
  if (clip.medDominantHz < 300 && clip.medDuration >= 0.35) return "growl";
  if (clip.medRoughness >= 0.5 || clip.medCentroidHz >= 2000) return "negative";
  if (clip.medDuration <= 0.45) return "bark";
  return "dog-other";
}

/* ---------------- photos: Commons posture sample ---------------- */

function measureSilhouette(file, box) {
  const probe = execFileSync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0",
    file,
  ])
    .toString()
    .trim()
    .split(",")
    .map(Number);
  const [width, height] = probe;
  const [x, y, w, h] = box;
  const sx = Math.max(0, (x - w * 0.04) * width);
  const sy = Math.max(0, (y - h * 0.04) * height);
  const sw = Math.min(width - sx, w * 1.08 * width);
  const sh = Math.min(height - sy, h * 1.08 * height);
  const scale = Math.min(1, 128 / Math.max(sw, sh));
  const cw = Math.max(16, Math.round(sw * scale));
  const ch = Math.max(16, Math.round(sh * scale));
  const raw = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-vf",
      `crop=${Math.round(sw)}:${Math.round(sh)}:${Math.round(sx)}:${Math.round(sy)},scale=${cw}:${ch}`,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-",
    ],
    { maxBuffer: 1 << 26 },
  );
  const pixels = [];
  for (let i = 0; i < cw * ch; i++) pixels.push([raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]]);
  const order = pixels
    .map((_, i) => i)
    .sort((a, b) => pixels[a].reduce((s, v) => s + v, 0) - pixels[b].reduce((s, v) => s + v, 0));
  let centers = [
    pixels[order[Math.floor(pixels.length / 10)]],
    pixels[order[Math.floor((9 * pixels.length) / 10)]],
  ];
  let assign = new Array(pixels.length).fill(0);
  for (let iteration = 0; iteration < 10; iteration++) {
    const sums = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    pixels.forEach((pixel, i) => {
      const distance = centers.map((c) => pixel.reduce((s, v, k) => s + (v - c[k]) ** 2, 0));
      assign[i] = distance[0] <= distance[1] ? 0 : 1;
      pixel.forEach((v, k) => (sums[assign[i]][k] += v));
      sums[assign[i]][3]++;
    });
    centers = sums.map((sum, c) =>
      sum[3] ? [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]] : centers[c],
    );
  }
  const at = (px, py) => assign[py * cw + px];
  const border = [];
  for (let px = 0; px < cw; px++) border.push(at(px, 0), at(px, 1), at(px, ch - 2), at(px, ch - 1));
  for (let py = 0; py < ch; py++) border.push(at(0, py), at(1, py), at(cw - 2, py), at(cw - 1, py));
  const share = [0, 1].map((c) => border.filter((v) => v === c).length / border.length);
  const foregroundCluster = share[0] <= share[1] ? 0 : 1;
  const mask = assign.map((v) => v === foregroundCluster);
  const foreground = mask.filter(Boolean).length;
  if (!foreground) return null;
  let sumX = 0,
    sumY = 0;
  mask.forEach((on, i) => {
    if (on) {
      sumX += i % cw;
      sumY += Math.floor(i / cw);
    }
  });
  const rowExtent = (py) => {
    const cols = [];
    for (let px = 0; px < cw; px++) if (mask[py * cw + px]) cols.push(px);
    return cols.length >= Math.max(2, cw * 0.02)
      ? { left: cols[0], right: cols.at(-1), width: (cols.at(-1) - cols[0] + 1) / cw }
      : null;
  };
  const bandWidth = (from, to) => {
    const widths = [];
    for (let py = Math.floor(ch * from); py < Math.ceil(ch * to); py++) {
      const extent = rowExtent(py);
      if (extent) widths.push(extent.width);
    }
    return widths.length ? median(widths) : 0;
  };
  const centroidX = sumX / foreground / cw;
  const centroidY = sumY / foreground / ch;
  let headSum = 0,
    headCount = 0;
  for (let py = 0; py < ch * 0.25; py++)
    for (let px = 0; px < cw; px++)
      if (mask[py * cw + px]) {
        headSum += px;
        headCount++;
      }
  let legGap = 0;
  const columnHas = new Array(cw).fill(false);
  for (let py = Math.floor(ch * 0.78); py < ch; py++)
    for (let px = 0; px < cw; px++) if (mask[py * cw + px]) columnHas[px] = true;
  const cols = columnHas.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
  if (cols.length > 1)
    legGap =
      columnHas.slice(cols[0], cols.at(-1) + 1).filter((on) => !on).length /
      (cols.at(-1) - cols[0] + 1);
  const separation = Math.hypot(...centers[0].map((v, k) => v - centers[1][k]));
  return {
    aspect: (h * height) / (w * width),
    fill: foreground / (cw * ch),
    topWidth: bandWidth(0.08, 0.28),
    midWidth: bandWidth(0.4, 0.6),
    baseWidth: bandWidth(0.72, 0.92),
    centroidX,
    centroidY,
    headOffsetX: headCount ? headSum / headCount / cw - centroidX : 0,
    legGap,
    tailReach: 0,
    tailY: 0.5,
    maskQuality: Math.max(
      0,
      Math.min(1, Math.min(1, separation / 160) * 0.7 + (1 - share[foregroundCluster]) * 0.3),
    ),
  };
}

async function photoSample() {
  const manifest = JSON.parse(
    fs.readFileSync("tests/fixtures/dog-voice-lab/validation-photos.json", "utf8"),
  );
  const records = [];
  for (const item of manifest) {
    if (!isCalibrationLicence(item.license)) throw new Error(`licence: ${item.title}`);
    const file = await download(item.thumb, path.join(cache, "photos", `${item.id}.jpg`));
    const features = measureSilhouette(file, item.box);
    const result = estimatePosture(features);
    records.push({ ...item, features, predicted: result.posture, confidence: result.confidence });
  }
  return records;
}

/* ---------------- run ---------------- */

const { pools, sample } = await audioSample();
const clips = sample.map((item) => {
  const analysis = analyseClip(item.file);
  return { ...item, file: undefined, ...analysis, predicted: acousticOnlyPredict(analysis) };
});
const photos = await photoSample();
const report = {
  generatedAt: new Date().toISOString(),
  audio: {
    source: "FSD50K dev (Zenodo 4060432), waveforms via HF mirror Fhrozen/FSD50k",
    pools,
    metrics: validationMetrics(clips),
    clips,
  },
  photos: {
    source: "Wikimedia Commons categories Sitting/Standing/Lying dogs, visually checked",
    metrics: validationMetrics(photos),
    photos,
  },
};
const out = process.env.DOGVOICE_REPORT ?? path.join(cache, "report.json");
fs.writeFileSync(out, JSON.stringify(report, null, 1));
console.log("audio pools (CC0/CC BY only):", pools);
console.log("audio metrics:", JSON.stringify(report.audio.metrics, null, 1));
console.log("photo metrics:", JSON.stringify(report.photos.metrics, null, 1));
console.log("report:", out);
