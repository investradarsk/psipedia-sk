import test from "node:test";
import assert from "node:assert/strict";
import {
  ap10kDogLandmarks,
  extendedDogLandmarks,
  inspectAnatomy,
} from "../lib/dog-body-anatomy.ts";
import { canineCues, explainObservedCues } from "../lib/dog-body-ethogram.ts";
test("separates validated anatomy from missing face and tail parts", () => {
  assert.equal(ap10kDogLandmarks.length, 17);
  assert.equal(extendedDogLandmarks.length, 9);
  const a = inspectAnatomy(
    {
      nose: { x: 0.5, y: 0.3, score: 0.9, visible: true, source: "validated-model" },
      left_eye: { x: 0.4, y: 0.2, score: 0.6, visible: true, source: "validated-model" },
    },
    0.8,
  );
  assert.equal(a.find((x) => x.id === "eyes").completeness, "partial");
  assert.equal(a.find((x) => x.id === "ears").completeness, "unknown");
  assert.equal(a.find((x) => x.id === "tail").completeness, "unknown");
  assert.ok(a.find((x) => x.id === "eyes").missing.includes("left_eye"));
});
test("cues are individually described, scoped to evidence and cited", () => {
  assert.ok(Object.keys(canineCues).length >= 25);
  const result = explainObservedCues([
    { cue: "tailWag", visible: true, origin: "human-observation" },
    { cue: "earsBack", visible: false, origin: "validated-model" },
    { cue: "tailWag", visible: true, origin: "human-observation" },
  ]);
  assert.equal(result.length, 1);
  assert.match(result[0].caveat, /neznamená vždy/);
  assert.ok(result[0].sourceUrls.length);
});
