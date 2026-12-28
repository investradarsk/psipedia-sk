import test from "node:test";
import assert from "node:assert/strict";
import { canineEvidence, retryDogCandidate } from "../lib/dog-voice-esc.ts";
import { refinePeak } from "../lib/dog-voice-heatmap.ts";

const weak = [{ categoryName: "Dog", score: 0.22 }];
const bark = [{ categoryName: "Bark", score: 0.82 }];
const speech = { categoryName: "Speech", score: 0.8 };
// A synthetic false positive is intentional: the auxiliary score alone must never suffice.
const chirp = Float32Array.from({ length: 15600 }, (_, i) => {
  const t = i / 16000;
  const phase = 2 * Math.PI * (140 * t + 300 * t * t);
  return (
    (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase)) *
    Math.exp(-(((i - 7400) / 1700) ** 2)) *
    0.3
  );
});
test("ESC-10 inference matches reference, tolerates gain changes and rejects invalid PCM", () => {
  const score = canineEvidence(chirp);
  assert.ok(Math.abs(score - 0.9795421353) < 1e-5);
  assert.ok(Math.abs(score - canineEvidence(chirp.map((v) => v * 0.01))) < 1e-5);
  for (const x of [new Float32Array(2), new Float32Array(15600), new Float32Array(15600).fill(NaN)])
    assert.equal(canineEvidence(x), null);
});
test("an auxiliary match never overrides silence, competing sources, or a negative second pass", () => {
  const fail = () => assert.fail("unexpected inference");
  for (const scores of [[], bark, [...weak, speech], [{ categoryName: "Dog", score: 0.09 }]])
    assert.equal(retryDogCandidate(scores, chirp, fail), null);
  assert.equal(retryDogCandidate(weak, new Float32Array(15600), fail), null);
  for (const scores of [[], weak, [...bark, speech], [{ categoryName: "Bark", score: 0.43 }]])
    assert.equal(
      retryDogCandidate(weak, chirp, () => scores),
      null,
    );
});
test("one focused confirmation can recover only generic dog and keeps original PCM unchanged", () => {
  const saved = chirp.slice();
  let calls = 0;
  const result = retryDogCandidate(weak, chirp, (view) => {
    calls++;
    assert.equal(view.length, 15600);
    assert.ok(Math.abs(view[0]) < 1e-7);
    assert.ok(Math.abs(view.at(-1)) < 1e-7);
    return bark;
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { vocal: "dog", score: 0.82 });
  assert.deepEqual(chirp, saved);
});
test("quadratic pose peaks recover fractional coordinates on a nonzero channel", () => {
  const heat = new Float32Array(2 * 32 * 32);
  for (let i = 0; i < 1024; i++)
    heat[1024 + i] = -(((i % 32) - 10.3) ** 2) - (Math.floor(i / 32) - 11.2) ** 2;
  const p = refinePeak(heat, 1024, 32, 11 * 32 + 10);
  assert.ok(Math.abs(p.x - 10.8) < 1e-6 && Math.abs(p.y - 11.7) < 1e-6);
});
test("flat, nonfinite and border peaks cannot shift into adjacent rows or channels", () => {
  const heat = new Float32Array(9);
  assert.deepEqual(refinePeak(heat, 0, 3, 4), { x: 1.5, y: 1.5 });
  heat[4] = 1;
  heat[3] = NaN;
  assert.deepEqual(refinePeak(heat, 0, 3, 4), { x: 1.5, y: 1.5 });
  heat[0] = 10;
  assert.deepEqual(refinePeak(heat, 0, 3, 0), { x: 0.5, y: 0.5 });
});
