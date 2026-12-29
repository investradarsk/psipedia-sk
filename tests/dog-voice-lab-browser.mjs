import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const noWebGL = process.env.DOG_LAB_NO_WEBGL === "1";
const playbackAudio = process.env.DOG_LAB_PLAYBACK_AUDIO === "1";
const windowTest = process.env.DOG_LAB_WINDOW === "1";
const out = resolve(
  noWebGL
    ? ".e2e-artifacts/dog-voice-lab/no-webgl"
    : playbackAudio
      ? ".e2e-artifacts/dog-voice-lab/playback-audio"
      : windowTest
        ? ".e2e-artifacts/dog-voice-lab/clip-window"
        : ".e2e-artifacts/dog-voice-lab",
);
mkdirSync(out, { recursive: true });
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
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(path)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(ready, "local Vite fixture ready");
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ["--no-sandbox", ...(noWebGL ? ["--disable-webgl"] : [])],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const failures = [],
    external = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (request) => {
    const url = request.url();
    if (
      !url.startsWith("http://127.0.0.1:4178") &&
      !url.startsWith("blob:") &&
      !url.startsWith("data:")
    )
      external.push(url);
  });
  if (noWebGL) {
    // Reproduce browsers where both DOM and offscreen WebGL texture creation
    // are unavailable. The real audio and 2D image pipeline remain untouched.
    await page.addInitScript(() => {
      for (const prototype of [
        HTMLCanvasElement.prototype,
        globalThis.OffscreenCanvas?.prototype,
      ]) {
        if (!prototype) continue;
        const original = prototype.getContext;
        prototype.getContext = function (type, ...args) {
          if (["webgl", "webgl2", "experimental-webgl"].includes(type)) return null;
          return original.call(this, type, ...args);
        };
      }
    });
  }
  if (playbackAudio) {
    await page.addInitScript(() => {
      // Simulate WebKit's rejected movie-container decode. Native media decoding,
      // real PCM capture, offline resampling and ML inference below stay real.
      AudioContext.prototype.decodeAudioData = function () {
        return Promise.reject(
          new DOMException("Test movie container unsupported", "EncodingError"),
        );
      };
    });
  }
  await page.goto(path);
  if (!noWebGL && !windowTest && !playbackAudio) {
    // Exercise both local forests and the real MediaPipe runtime in Chromium.
    const result = await page.evaluate(async () => {
      const {estimateMotion,observeWrists,analyzeMotion} = await import("/lib/dog-voice-motion-client.ts");
      const {signal} = new AbortController();
      const frames=Array.from({length:5},(_,i)=>({
        at:i/2,imageAspect:1.5,scene:[{kind:"person",score:.9}],
        dogs:[{trackId:1,score:.9,box:{x:.1,y:.1,w:.7,h:.7},
          anatomy:{points:Array.from({length:17},(_,id)=>({id,x:.2+id/50,y:.3+i/80,score:.8}))}}],
      }));
      const hands=frames.map(()=>[[.2,.4],[.4,.4]]);
      const activity=await estimateMotion(frames,signal);
      const contact=await estimateMotion(frames,signal,hands);
      const wrists=await observeWrists(frames,new URL("labrador.webm",location.href).href,signal);
      const auto=await analyzeMotion(frames.map(f=>({...f,scene:[]})),0,"",signal,()=>{throw Error("unexpected pose pass")});
      if(auto.failed || auto.windows.length!==1 || auto.windows[0].activity!==activity) throw Error("automatic motion failed");
      return [activity,contact,wrists?.length??0];
    });
    assert.ok(result.slice(0,2).every(x=>x===null||typeof x==="string"));
    assert.ok([0,5].includes(result[2]));
  }
  if (noWebGL) {
    assert.equal(
      await page.evaluate(() =>
        Boolean(
          document.createElement("canvas").getContext("webgl") ||
            document.createElement("canvas").getContext("webgl2"),
        ),
      ),
      false,
      "Browser really lacks WebGL",
    );
  }
  const title = page.getByRole("heading", { name: "Čo nám pes naznačuje?" });
  await title.waitFor();
  await page
    .locator("input[type=file]")
    .setInputFiles(
      resolve(process.env.DOG_LAB_CLIP || "tests/fixtures/dog-voice-lab/labrador.webm"),
    );
  assert.equal(await page.getByRole("textbox", { name: /Čo sa dialo/ }).count(), 0);
  assert.equal(await page.getByLabel("Vek psa").count(), 0, "profile only after analysis");
  const start = page.getByRole("button", { name: "Spustiť analýzu", exact: true });
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll("button")).find(
        (e) => e.textContent === "Spustiť analýzu",
      )?.disabled,
  );
  if (windowTest) {
    await page.getByRole("region", { name: "Výber časového úseku" }).waitFor();
    await page.getByLabel("Začiatok úseku", { exact: true }).fill("8.4");
    await page.getByLabel("Dĺžka úseku", { exact: true }).fill("8.3");
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return video && !video.seeking && video.currentTime >= 8.3 && video.currentTime < 8.5;
    });
  }
  const mark = page.getByRole("button", { name: "Označiť oblasť papule kliknutím do obrazu" });
  const bounds = await mark.boundingBox();
  assert.ok(bounds);
  await mark.click({ position: { x: bounds.width * 0.55, y: bounds.height * 0.52 } });
  await start.click();
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll("button")).find(
        (e) => e.textContent === "Spustiť analýzu",
      )?.disabled,
    {},
    { timeout: 180000 },
  );
  if (playbackAudio || windowTest) {
    const retry = page.getByRole("button", { name: "Skúsiť zvuk pri prehrávaní" });
    if (await retry.isVisible()) {
      await retry.click();
      await start.waitFor();
      await page.waitForFunction(
        () =>
          !Array.from(document.querySelectorAll("button")).find(
            (e) => e.textContent === "Spustiť analýzu",
          )?.disabled,
        {},
        { timeout: 180000 },
      );
    }
    await page.getByText("ZVUK Z PREHRÁVANIA", { exact: true }).waitFor();
  }
  const rows = page.locator("ol > li");
  assert.ok((await rows.count()) >= 1, "real classifier recognized bark");
  await page.getByRole("region", {name: "Podrobný automatický rozbor"}).waitFor();
  await rows.first().getByRole("button").click();
  await page.getByText(/INTERPRETÁCIA PSIPEDIA · ISTOTA/).waitFor();
  await page.getByRole("region", {name: "Podrobný automatický rozbor"}).waitFor();
  assert.equal(await page.getByText("PES", { exact: true }).count(), 1);
  if (noWebGL) {
    assert.equal(await page.getByText("Detekcia nedostupná", { exact: true }).count(), 0);
  }
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas[aria-label*='výrez']");
    const context = canvas?.getContext("2d");
    return (
      context &&
      context
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((v, i) => i % 4 === 3 && v > 0)
    );
  });
  if (!noWebGL && !playbackAudio && !windowTest) {
    await page.getByRole("button", { name: "Celá obrazovka", exact: true }).click();
    await page.getByRole("button", { name: "Zavrieť celú obrazovku" }).waitFor();
    await page.screenshot({ path: out + "/fullscreen.png" });
    await page.getByRole("button", { name: "Zavrieť celú obrazovku" }).click();
    await page.getByRole("button", { name: "Celá obrazovka", exact: true }).waitFor();
    const before = await rows.count();
    await mark.click({ position: { x: bounds.width * 0.55, y: bounds.height * 0.52 } });
    await page
      .getByText("Aktualizujem sledovanie papule…", { exact: true })
      .waitFor({ timeout: 3000 })
      .catch(() => {});
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (e) => e.textContent === "Spustiť analýzu",
        )?.disabled,
      {},
      { timeout: 180000 },
    );
    assert.equal(await rows.count(), before, "manual correction preserves sound event results");
  }
  await page.screenshot({ path: out + "/desktop.png", fullPage: true });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.screenshot({ path: out + "/mobile-" + width + ".png", fullPage: true });
  }
  const report = page.getByRole("region", {name: "Podrobný automatický rozbor"});
  const automaticBefore = await report.innerText();
  const captionsBefore = await rows.allTextContents();
  await page.getByText("Nepovinné údaje o psovi a situácii", { exact: true }).click();
  await page.getByLabel("Plemeno z atlasu Psipedia").selectOption("42");
  await page.getByLabel("Vek psa").selectOption("young");
  await page.getByLabel("Čo sa stalo pred záznamom?").fill("Zazvonil zvonček.");
  await page.getByLabel("Aký kontext by ste zvolili vy?").selectOption("play");
  await page.getByLabel("Ako sedí interpretácia?").selectOption("partial");
  await page
    .getByLabel("Ako by ste to opísali vlastnými slovami?", { exact: false })
    .fill("Možno upozorňuje na návštevu.");
  assert.equal(await report.innerText(), automaticBefore, "feedback cannot alter automatic report");
  assert.deepEqual(await rows.allTextContents(), captionsBefore, "feedback cannot alter captions");
  assert.equal(await page.getByRole("button", { name: "Prispieť výsledkom" }).isDisabled(), true);
  const localExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stiahnuť vlastný záznam JSON" }).click();
  const jsonFile = await localExport;
  await jsonFile.saveAs(out + "/feedback.json");
  const saved = JSON.parse(readFileSync(out + "/feedback.json", "utf8"));
  if (windowTest) {
    assert.ok(Math.abs(saved.duration - 8.3) < 0.15);
    assert.ok(saved.events.every((e) => e.end <= saved.duration + 0.001));
  }
  assert.equal(saved.dogDetectionAvailable, true);
  assert.equal(saved.profile.rating, "partial");
  assert.equal(saved.profile.breedId, "42");
  assert.equal(saved.profile.temperament, "");
  assert.equal(saved.profile.correction, "Možno upozorňuje na návštevu.");
  assert.ok(saved.events.length > 0);
  assert.ok(!JSON.stringify(saved).includes("labrador.webm"));
  // Mock only the explicit contribution HTTP boundary. The media classifier above runs for real.
  let sent;
  await page.route("**/api/public/dog-voice-feedback", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, deletionCode: "a".repeat(64) }),
    });
  });
  await page.getByRole("checkbox", { name: /Dobrovoľne prispievam/ }).check();
  await page.getByRole("button", { name: "Prispieť výsledkom" }).click();
  await page.getByText("Ďakujeme. Pozorovanie sme uložili", { exact: false }).waitFor();
  assert.equal(sent.consent, true);
  assert.equal(sent.record.dogDetectionAvailable, true);
  assert.equal(sent.record.profile.breedId, "42");
  assert.equal(sent.record.profile.rating, "partial");
  assert.equal(sent.record.profile.correction, undefined);
  assert.equal(sent.record.situation, undefined);
  assert.equal(sent.record.profile.before, undefined);
  await page.screenshot({ path: out + "/feedback-mobile.png", fullPage: true });
  const exportEvent = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: "Exportovať video", exact: true }).click();
  const download = await exportEvent;
  assert.match(download.suggestedFilename(), /\.(webm|mp4)$/);
  await download.saveAs(out + "/" + download.suggestedFilename());
  if (windowTest) {
    const probe = spawnSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v",
        "-show_entries",
        "packet=pts_time",
        "-of",
        "csv=p=0",
        out + "/" + download.suggestedFilename(),
      ],
      { encoding: "utf8" },
    );
    assert.equal(probe.status, 0, probe.stderr);
    const timestamps = probe.stdout
      .trim()
      .split("\n")
      .map((line) => parseFloat(line))
      .filter(Number.isFinite);
    assert.ok(
      timestamps.length > 0 && Math.max(...timestamps) <= saved.duration + 0.5,
      "Export stays within the selected clip window",
    );
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(external, []);
  console.log(
    noWebGL
      ? "Real CPU/WASM fallback: dog detection without WebGL, audio, manual motion and export passed."
      : "Real YAMNet/vision/overlay, mobile, local export and network isolation passed.",
  );
} finally {
  await browser?.close();
  server.kill();
}
