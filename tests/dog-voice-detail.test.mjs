import test from "node:test";
import assert from "node:assert/strict";
import {
  detailedMeasurements,
  facialSignals,
  facialSignalSources,
} from "../lib/dog-voice-detail.ts";
const sample = (points, aspect = 2) => ({
  at: 0,
  aspect,
  dog: {
    box: { x: 0, y: 0, w: 1, h: 1 },
    score: 0.9,
    anatomy: {
      points: points.map(([id, x, y, score = 0.9]) => ({ id, x, y, score })),
      posture: null,
    },
  },
});
test("counts only visible valid independently measured anatomy", () => {
  const r = detailedMeasurements([
    sample([
      [0, 0.3, 0.2],
      [1, 0.5, 0.2, 0.3],
      [2, 0.4, 0.3],
      [4, 2, 0.2],
      [99, 0.2, 0.3],
    ]),
  ]);
  assert.equal(r.landmarkCounts.length, 17);
  assert.equal(r.landmarkCounts.filter((p) => p.count).length, 2);
  assert.equal(r.measures.length, 0);
});
test("uses image aspect in projected angles and ratios", () => {
  const r = detailedMeasurements([
    sample([
      [5, 0.2, 0.4],
      [6, 0.3, 0.4],
      [7, 0.4, 0.6],
      [3, 0.2, 0.4],
      [4, 0.4, 0.4],
    ]),
  ]);
  const m = r.measures.find((m) => m.label === "Ľavý predný lakeť");
  assert.equal(m.median, 135);
  assert.equal(m.count, 1);
  assert.ok(r.measures.some((m) => m.label === "Ľavá predná končatina"));
});
test("no projected angles when aspect absent or coordinate degenerates", () => {
  const s = sample([
    [5, 0.2, 0.4],
    [6, 0.2, 0.4],
    [7, 0.4, 0.6],
  ]);
  assert.equal(detailedMeasurements([s]).measures.length, 0);
  assert.equal(
    detailedMeasurements([
      {
        ...sample([
          [0, 0.3, 0.2],
          [1, 0.5, 0.2],
          [2, 0.4, 0.3],
        ]),
        aspect: undefined,
      },
    ]).measures.length,
    0,
  );
});
test("tracks real per-sample extent and never fills missing point", () => {
  const r = detailedMeasurements([
    sample([
      [5, 0.2, 0.4],
      [6, 0.3, 0.4],
      [7, 0.4, 0.4],
    ]),
    sample([
      [5, 0.2, 0.4],
      [6, 0.3, 0.4],
      [7, 0.3, 0.6],
    ]),
    sample([
      [5, 0.2, 0.4],
      [6, 0.3, 0.4],
    ]),
  ]);
  const m = r.measures.find((m) => m.label === "Ľavý predný lakeť");
  assert.deepEqual(
    [m.min, m.median, m.max, m.count, m.total],
    [90, 135, 180, 2, 3],
  );
});
test("facial reference is separately sourced and unique; no detection claims", () => {
  assert.equal(
    new Set(facialSignals.map((s) => s.code)).size,
    facialSignals.length,
  );
  assert.ok(facialSignals.length >= 24);
  for (const s of facialSignals)
    assert.ok(
      facialSignalSources[s.source].startsWith("https://") &&
        s.requirement &&
        s.interpretation,
    );
});
