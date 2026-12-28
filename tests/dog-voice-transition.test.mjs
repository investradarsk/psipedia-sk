import test from "node:test";
import assert from "node:assert/strict";
import { movementCaption } from "../lib/dog-voice-transition.ts";
import {
  automaticMoment,
  visualCaptionAt,
  buildAutomaticSubtitleFile,
} from "../lib/dog-voice-automatic.ts";

function sequence(poses, angles = [0, 0, 0, 0], side = 1, aspect = 1) {
  return poses.map((posture, i) => {
    const angle = (angles[i] * Math.PI) / 180;
    const points = [
      [2, 0.5 + (side * 0.16 * Math.cos(angle)) / aspect, 0.5 + 0.16 * Math.sin(angle)],
      [3, 0.5, 0.5],
      [4, 0.5 - (side * 0.28) / aspect, 0.5],
    ].map(([id, x, y]) => ({ id, x, y, score: 0.9 }));
    return {
      at: 10 + i * 0.5,
      imageAspect: aspect,
      dogs: [
        {
          score: 0.92,
          trackId: 1,
          box: { x: 0.01, y: 0.01, w: 0.98, h: 0.98 },
          anatomy: { points, posture },
        },
      ],
    };
  });
}
const standing = Array(4).fill("stand");
const sitting = () => sequence(["stand", "stand", "sit", "sit"]);
const read = (frames) => movementCaption(frames, 10.65, 10.85);

test("all six supported posture transitions use the correct direction", () => {
  for (const [a, b, text] of [
    ["stand", "sit", "Pes si sadá"],
    ["stand", "lie", "Pes si líha"],
    ["sit", "stand", "Pes vstáva zo sedu"],
    ["sit", "lie", "Pes si líha zo sedu"],
    ["lie", "sit", "Pes sa z ľahu posadí"],
    ["lie", "stand", "Pes vstáva z ľahu"],
  ]) {
    assert.equal(read(sequence([a, a, b, b])), text);
  }
});
test("clipped bark and silent SRT share the movement without changing the vocal interpretation", () => {
  const frames = sitting();
  const event = { start: 0.65, end: 0.85, vocal: "bark", score: 0.8 };
  const options = { events: [event], frames, offset: 10 };
  const result = automaticMoment(event, options);
  assert.equal(result.body, "Pes si sadá");
  assert.equal(result.caption, automaticMoment(event, { ...options, frames: [] }).caption);
  assert.equal(visualCaptionAt(frames, 10.75), result.body);
  assert.match(buildAutomaticSubtitleFile([event], [result], frames, 10, 2), /Pes si sadá/);
  assert.match(buildAutomaticSubtitleFile([], [], frames, 10, 2), /Pes si sadá/);
  assert.equal(movementCaption(frames, 10.01, 10.2), null);
  assert.equal(movementCaption(frames, 10.25, 10.5), null);
});
test("reject cuts, dropped detections, multiple dogs, identity changes and unstable observations", () => {
  for (const edit of [
    (f) => (f.cut = true),
    (f) => (f.dogs = []),
    (f) => f.dogs.push(f.dogs[0]),
    (f) => (f.dogs[0].trackId = 2),
    (f) => (f.at += 0.1),
    (f) => (f.at = 10.5),
    (f) => (f.dogs[0].score = 0.4),
    (f) => (f.imageAspect = 2),
    (f) => (f.dogs[0].anatomy.posture = null),
    (f) => (f.dogs[0].anatomy.posture = "stand"),
  ]) {
    const frames = sitting();
    edit(frames[2]);
    assert.equal(read(frames), null);
  }
  assert.equal(read(sequence(["stand", "sit", "stand", "sit"])), null);
});
test("head elevation survives mirrored profiles, pan, zoom and wide frames", () => {
  for (const side of [1, -1])
    for (const aspect of [1, 1.8]) {
      const frames = sequence(standing, [20, 20, -20, -20], side, aspect);
      for (const f of frames.slice(2))
        for (const p of f.dogs[0].anatomy.points) {
          p.x = p.x * 0.8 + 0.1;
          p.y = p.y * 0.8 + 0.05;
        }
      assert.equal(read(frames), "Pes dvíha hlavu");
      assert.equal(read(sequence(standing, [-20, -20, 20, 20], side, aspect)), "Pes skláňa hlavu");
    }
});
test("head motion needs stable landmarks and a consistent side view", () => {
  for (const angles of [
    [0, 0, 8, 8],
    [0, 0, 40, 0],
    [0, 0, 90, 90],
  ])
    assert.equal(read(sequence(standing, angles)), null);
  for (const edit of [
    (p) => p.pop(),
    (p) => (p[0].score = 0.35),
    (p) => (p[0].x = NaN),
    (p) => (p[2].y += 0.12),
    (p) => (p[2].x = 0.8),
  ]) {
    const frames = sequence(standing, [20, 20, -20, -20]);
    edit(frames[2].dogs[0].anatomy.points);
    assert.equal(read(frames), null);
  }
});
