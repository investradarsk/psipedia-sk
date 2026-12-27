import { readFileSync } from "node:fs";
import { validationMetrics } from "../lib/dog-voice-validation.ts";
import assert from "node:assert/strict";
const reference = JSON.parse(
  readFileSync(
    new URL("../tests/fixtures/dog-voice-lab/locked-evaluation.json", import.meta.url),
    "utf8",
  ),
);
assert.equal(reference.allowTraining, false);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2;
};
function summarize(file) {
  const rows = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, reference.items.length);
  const photos = [],
    audio = [],
    videos = [];
  for (const item of reference.items) {
    const r = rows.find(
      (row) => row.sha256 === item.sha256 && row.file === item.file && row.dir === item.dir,
    );
    assert.ok(r, "Missing frozen input " + item.file);
    if (item.dir === "photos")
      photos.push({
        expected: item.expected,
        predicted: r.frames[0].length === 1 ? (r.frames[0][0][0] ?? "neurčený") : "neurčený",
      });
    if (item.dir === "quiet-audio")
      audio.push({ expected: item.expected, predicted: r.audio[0]?.[0] ?? "none" });
    if (item.dir === "video")
      videos.push({
        file: item.file,
        frames: r.frames.length,
        visible: r.frames.filter((f) => f.length).length,
        multiple: r.frames.filter((f) => f.length > 1).length,
        tracks:
          new Set(r.frames.flatMap((frame) => frame.map((d) => d[2])).filter(Boolean)).size || null,
        classes: [...new Set(r.audio.map((e) => e[0]))],
        expectedPresent: item.expected ? r.audio.some((e) => e[0] === item.expected) : null,
      });
  }
  return {
    photos: validationMetrics(photos),
    audioFirstClass: validationMetrics(audio),
    videos,
    medianMs: Object.fromEntries(
      ["quiet-audio", "photos", "video"].map((dir) => [
        dir,
        median(rows.filter((r) => r.dir === dir).map((r) => r.ms)),
      ]),
    ),
    speakerErrors: null,
    emotionAccuracy: null,
  };
}
const [baseline, candidate] = process.argv.slice(2);
console.log(
  JSON.stringify(
    {
      reference: reference.version,
      baseline: summarize(baseline),
      candidate: summarize(candidate),
    },
    null,
    2,
  ),
);
