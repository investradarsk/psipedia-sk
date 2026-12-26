import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  vocalFromScores,
  mergeVocalWindows,
  buildSubtitleFile,
  roiAround,
  rms,
  waveform,
  interpretation,
  contextFromNote,
  playfulCaption,
} from "../lib/dog-voice-lab.ts";

test("reject non-canine sounds and weak candidate", () => {
  assert.equal(
    vocalFromScores([
      { categoryName: "Speech", score: 0.99 },
      { categoryName: "Bark", score: 0.1 },
    ]).vocal,
    null,
  );
  assert.equal(
    vocalFromScores([
      { categoryName: "Dog", score: 0.89 },
      { categoryName: "Bark", score: 0.78 },
    ]).vocal,
    "bark",
  );
  assert.equal(vocalFromScores([{ categoryName: "Whimper (dog)", score: 0.48 }]).vocal, "whimper");
});
test("merge contiguous matching windows, reject silence and preserve gaps", () => {
  const w = (start, end, vocal, energy = 0.1) => ({ start, end, vocal, score: 0.7, energy });
  const events = mergeVocalWindows([
    w(0, 1, "bark"),
    w(1, 2, "bark"),
    w(2, 3, "bark", 0),
    w(3, 4, "growl"),
  ]);
  assert.deepEqual(events, [
    { start: 0, end: 2, vocal: "bark", score: 0.7 },
    { start: 3, end: 4, vocal: "growl", score: 0.7 },
  ]);
  assert.match(
    buildSubtitleFile(events, "unknown"),
    /00:00:00,000 --> 00:00:02,000\n\[Interpretácia Psipedia\]/,
  );
  assert.match(interpretation("bark", "unknown"), /nedá spoľahlivo určiť/);
});
test("waveform is derived from actual PCM and ROI stays bounded", () => {
  assert.equal(rms(new Float32Array([1, -1])), 1);
  assert.deepEqual(waveform(new Float32Array([0, 0, 1, 1]), 2), [0, 1]);
  for (const [x, y] of [
    [0, 0],
    [1, 1],
    [0.5, 0.5],
  ]) {
    const b = roiAround(x, y);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1 && b.y + b.h <= 1);
  }
});
test("protected admin route; inference local; acknowledged model and no invented confidence", () => {
  const page = readFileSync("app/admin/nastroje/psi-hlas/page.tsx", "utf8");
  const component = readFileSync("components/admin-dog-voice-lab.tsx", "utf8");
  const inference = readFileSync("lib/dog-voice-analysis-client.ts", "utf8");
  assert.match(page, /requireAdminPageUser\("\/admin\/nastroje\/psi-hlas"\)/);
  assert.match(inference, /AudioClassifier\.createFromOptions/);
  assert.match(inference, /ObjectDetector\.createFromOptions/);
  assert.doesNotMatch(inference, /fetch\(|https:\/\//);
  assert.match(component, /INTERPRETÁCIA PSIPEDIA/);
  assert.match(component, /Nie je to istota zámeru/);
});

test("lab response has a dedicated local-only network policy and native document link", () => {
  const worker = readFileSync("worker/index.ts", "utf8");
  const tools = readFileSync("app/admin/nastroje/page.tsx", "utf8");
  assert.match(worker, /url\.pathname === "\/admin\/nastroje\/psi-hlas"/);
  assert.match(worker, /connect-src 'self'; font-src 'self' data:; worker-src 'self' blob:/);
  assert.match(tools, /<a className=\{styles\.toolLink\} href="\/admin\/nastroje\/psi-hlas">/);
});
test("exported labels are branded Psipedia, model names only in methodology", () => {
  const render = readFileSync("lib/dog-voice-export-client.ts", "utf8");
  assert.match(render, /PSIPEDIA\.SK/);
  assert.doesNotMatch(render, /YAMNet|EfficientDet/);
});

test("Slovak context notes guide interpretation without falsely guessing intent", () => {
  assert.equal(contextFromNote("Neo štekal, keď zazvonil zvonček a prišla návšteva."), "alert");
  assert.equal(contextFromNote("Hral som sa s ním s loptičkou."), "play");
  assert.equal(contextFromNote("Ostal sám doma."), "alone");
  assert.equal(contextFromNote("Návšteva sa s ním hrala."), "unknown");
  assert.equal(contextFromNote("Nebola to hra."), "unknown");
  assert.equal(playfulCaption("bark", "alert"), "Počuj, niečo sa deje!");
});
