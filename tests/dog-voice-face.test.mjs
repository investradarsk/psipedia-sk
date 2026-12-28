import test from "node:test";
import assert from "node:assert/strict";
import {
  stableFacePoints,
  faceAgreesWithBody,
  summarizeFaces,
} from "../lib/dog-voice-face-client.ts";
const box = { x: 0.2, y: 0.1, w: 0.5, h: 0.6 };
test("face candidates require 46 real coordinate pairs and consistent horizontal inference", () => {
  const raw = Array.from({ length: 92 }, (_, i) => (i % 2 ? 0.4 : 0.3));
  const mirror = Array.from({ length: 92 }, (_, i) => (i % 2 ? 0.4 : 0.7));
  const points = stableFacePoints(raw, mirror, box);
  assert.equal(points.length, 46);
  assert.ok(Math.abs(points[0].x - 0.35) < 1e-8);
  assert.equal(stableFacePoints(raw.slice(0, 90), mirror, box).length, 0);
  mirror[2] = 0.1;
  assert.equal(stableFacePoints(raw, mirror, box).length, 45);
  raw[0] = NaN;
  assert.deepEqual(stableFacePoints(raw, mirror, box), []);
});
test("face must agree with independently detected body anchors", () => {
  const a = { id: 2, x: 0.4, y: 0.4, score: 0.8 };
  assert.equal(faceAgreesWithBody(box, [], 0.95), false);
  assert.equal(faceAgreesWithBody(box, [a], 0.5), false);
  assert.equal(faceAgreesWithBody(box, [a], 0.95), true);
  assert.equal(faceAgreesWithBody(box, [{ ...a, x: 0.9 }], 0.95), false);
});
test("face coverage never fills absent or rejected points", () => {
  const points = [
    { id: 0, x: 0.3, y: 0.4, agreement: 0.02 },
    { id: 18, x: 0.4, y: 0.4, agreement: 0.01 },
  ];
  const result = summarizeFaces([{ dog: { face: { box, points, attempted: 46 } } }, { dog: {} }]);
  assert.equal(result.samples, 1);
  assert.equal(result.total, 2);
  assert.equal(result.maxPoints, 2);
  assert.deepEqual(
    result.groups.map((g) => g.max),
    [1, 1, 0, 0],
  );
});
test("eye contour measurements require a complete local group and correct aspect", () => {
  const points = [
    { id: 16, x: 0.3, y: 0.4 },
    { id: 18, x: 0.35, y: 0.38 },
    { id: 20, x: 0.4, y: 0.4 },
    { id: 22, x: 0.35, y: 0.42 },
  ].map((p) => ({ ...p, agreement: 0.01 }));
  const face = { box, points, attempted: 46 };
  const result = summarizeFaces([
    { dog: { face }, aspect: 2 },
    { dog: { face }, aspect: undefined },
  ]);
  assert.equal(result.measures.length, 1);
  assert.equal(result.measures[0].median, 20);
  assert.equal(result.measures[0].count, 1);
  assert.equal(
    summarizeFaces([{ dog: { face: { ...face, points: points.slice(1) } }, aspect: 2 }]).measures
      .length,
    0,
  );
});

import { needsSecondScale, combineFaceScales } from "../lib/dog-voice-face-scale.ts";

test("second DogFLW scale needs local agreement and never fills missing points", () => {
  const primary = Array.from({ length: 46 }, (_, id) => ({
    id,
    x: 0.45,
    y: 0.35,
    agreement: id === 33 ? 0.07 : 0.02,
  }));
  const second = primary.map((p) => ({ ...p, x: 0.453, agreement: 0.02 }));
  assert.equal(needsSecondScale(primary), true);
  assert.equal(needsSecondScale(second), false);
  assert.equal(needsSecondScale(primary.slice(0, 40)), false);
  const refined = combineFaceScales(primary, second, box);
  assert.equal(refined[33].x, 0.453);
  assert.equal(refined[32], primary[32]);
  assert.equal(combineFaceScales(primary.slice(0, 45), second, box).length, 45);
  assert.deepEqual(
    combineFaceScales(
      primary,
      second.map((p) => ({ ...p, x: 0.7 })),
      box,
    ),
    primary,
  );
  assert.deepEqual(combineFaceScales(primary, second.slice(30), box), primary);
  second[33].x = 0.49;
  assert.deepEqual(combineFaceScales(primary, second, box), primary);
});
