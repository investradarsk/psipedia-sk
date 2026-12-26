import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const out = resolve(".e2e-artifacts/dog-voice-lab/quiet-audio");
mkdirSync(out, { recursive: true });
const source = resolve("tests/fixtures/dog-voice-lab/verified-audio");
const cases = [
  { file: "../labrador.webm", expect: "bark" },
  { file: "growl-large.ogg", expect: "growl" },
  { file: "growl-small.ogg", expect: "growl" },
  { file: "whine.oga", expect: "whimper" },
  { file: "brown-noise.ogg", expect: null },
];
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--config",
    "tests/fixtures/dog-voice-lab/vite.config.mjs",
    "--host",
    "127.0.0.1",
  ],
  { stdio: "inherit" },
);
let browser;
try {
  const path = "http://127.0.0.1:4178/tests/fixtures/dog-voice-lab/index.html";
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(path)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    acceptDownloads: true,
  });
  await page.goto(path);
  const external = [],
    failures = [];

  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4178|blob:|data:)/.test(r.url())) external.push(r.url());
  });
  const input = page.locator("input[type=file]").first();
  const start = page.getByRole("button", { name: "Spustiť analýzu", exact: true });
  const results = [];
  for (const sample of cases) {
    for (const level of [0, -35]) {
      const audioFile = out + "/" + sample.file.split("/").at(-1) + "-" + level + ".wav";
      const ff = spawnSync(
        "ffmpeg",
        [
          "-y",
          "-v",
          "error",
          "-i",
          source + "/" + sample.file,
          "-vn",
          "-af",
          "volume=" + level + "dB",
          "-ac",
          "1",
          "-ar",
          "16000",
          audioFile,
        ],
        { encoding: "utf8" },
      );
      assert.equal(ff.status, 0, ff.stderr);
      await input.setInputFiles(audioFile);
      await page.waitForFunction(
        () =>
          !Array.from(document.querySelectorAll("button")).find(
            (e) => e.textContent === "Spustiť analýzu",
          )?.disabled,
      );
      await start.click();
      await page.waitForFunction(
        () =>
          !Array.from(document.querySelectorAll("button")).find(
            (e) => e.textContent === "Spustiť analýzu",
          )?.disabled,
        {},
        { timeout: 180000 },
      );
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Stiahnuť vlastný záznam JSON" }).click();
      const f = await download;
      await f.saveAs(audioFile + ".json");
      const data = JSON.parse(readFileSync(audioFile + ".json", "utf8"));
      const events = data.events.map((e) => ({ vocal: e.vocal, score: e.score }));
      results.push({ file: sample.file, level, expect: sample.expect, events });
      console.log(sample.file, level, events);
      if (sample.expect)
        assert.ok(
          events.some((e) => e.vocal === sample.expect),
          sample.file + " at " + level + " dB",
        );
      else assert.equal(events.length, 0, "brown noise must not be a dog call");
      await page.screenshot({ path: audioFile + ".png", fullPage: true });
    }
  }
  assert.deepEqual(external, []);
  assert.deepEqual(failures, []);
  console.log(JSON.stringify(results));
} finally {
  await browser?.close();
  server.kill();
}
