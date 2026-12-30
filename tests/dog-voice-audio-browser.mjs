import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const out = resolve(".e2e-artifacts/dog-voice-lab/audio-only");
mkdirSync(out, { recursive: true });
const clip = resolve("tests/fixtures/dog-voice-lab/labrador.webm");
const wav = out + "/dog.wav";
const mp3 = out + "/long-dog.mp3";
for (const [file, repeat] of [
  [wav, false],
  [mp3, true],
]) {
  const converted = spawnSync(
    "ffmpeg",
    ["-y", "-v", "error", ...(repeat ? ["-stream_loop", "4"] : []), "-i", clip, "-vn", file],
    { encoding: "utf8" },
  );
  assert.equal(converted.status, 0, converted.stderr);
}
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
  const path = "http://127.0.0.1:4178/tests/fixtures/dog-voice-lab/index.html?combined";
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
  const failures = [],
    external = [],
    vision = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4178|blob:|data:)/.test(r.url())) external.push(r.url());
    if (r.url().includes("efficientdet") || r.url().includes("/runtime/vision"))
      vision.push(r.url());
  });
  await page.goto(path);
  const input = page.locator("input[type=file]").first();
  const start = page.getByRole("button", { name: "Spustiť analýzu", exact: true });
  for (const file of [wav, mp3]) {
    await input.setInputFiles(file);
    await page.getByText("Samostatná zvuková stopa", { exact: true }).waitFor();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (e) => e.textContent === "Spustiť analýzu",
        )?.disabled,
    );
    if (file === mp3) {
      await page.getByRole("region", { name: "Výber časového úseku" }).waitFor();
      await page.getByLabel("Začiatok úseku", { exact: true }).fill("8.4");
      await page.getByLabel("Dĺžka úseku", { exact: true }).fill("8.3");
    }
    await start.click();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (e) => e.textContent === "Spustiť analýzu",
        )?.disabled,
      {},
      { timeout: 180000 },
    );
    const rows = page.locator("ol > li");
    assert.ok((await rows.count()) >= 1, "bark recognized in actual audio");
    await rows.first().getByRole("button").click();
    assert.equal(await page.getByText("PES", { exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "Exportovať video", exact: true }).count(),
      0,
    );
    assert.equal(
      await page
        .getByText("Používame video z analýzy Psí hlas. Netreba ho nahrávať znova.")
        .count(),
      0,
    );
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Stiahnuť vlastný záznam JSON" }).click();
    const f = await download;
    await f.saveAs(out + (file === wav ? "/wav.json" : "/mp3.json"));
    const json = JSON.parse(readFileSync(out + (file === wav ? "/wav.json" : "/mp3.json"), "utf8"));
    assert.equal(json.frames, 0);
    assert.equal(json.dogDetectionAvailable, null);
    assert.ok(json.events.length > 0);
    if (file === mp3) assert.ok(Math.abs(json.duration - 8.3) < 0.15);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.screenshot({
      path: out + (file === wav ? "/wav-mobile.png" : "/mp3-mobile.png"),
      fullPage: true,
    });
  }
  // Keep the original bark track bit-for-bit while replacing every pixel.
  const dark = out + "/dark.webm";
  const black = spawnSync("ffmpeg", [
    "-y", "-v", "error", "-i", clip, "-vf", "scale=320:240,drawbox=color=black:t=fill",
    "-c:v", "libvpx", "-deadline", "realtime", "-c:a", "copy", dark,
  ], { encoding: "utf8" });
  assert.equal(black.status, 0, black.stderr);
  await input.setInputFiles(dark);
  await page.getByRole("button", { name: "Len zvuk a titulky" }).click();
  const srt = page.getByRole("button", { name: "Stiahnuť titulky SRT" });
  const [downloaded] = await Promise.all([page.waitForEvent("download", {timeout: 180000}),
    srt.click({timeout: 180000})]);
  await downloaded.saveAs(out + "/dark.srt");
  const caption = page.locator("[data-dog-caption]").first();
  await caption.waitFor();
  const line = (await caption.textContent()).trim();
  assert.ok(line.length > 0);
  assert.ok(readFileSync(out + "/dark.srt", "utf8").includes(line));
  assert.ok((await page.getByLabel("Titulky psa").textContent()).includes(line));
  await page.screenshot({path: out + "/dark-mobile.png", fullPage: true});
  assert.deepEqual(vision, []);
  // Feed a local fixture into the same Web Audio path as the microphone.
  // Never query or open host devices in CI.
  await page.evaluate((base64)=>{
    window.captureCalls=0;
    Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async options=>{
      window.captureCalls++;
      const ctx=new AudioContext();
      window.fixtureContext=ctx;
      const out=ctx.createMediaStreamDestination();
      const src=ctx.createBufferSource();
      src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)).buffer);
      src.loop=true;
      src.connect(out);
      src.start();
      const stream=out.stream;
      if(options.video){
        const canvas=document.createElement("canvas");
        canvas.width=320;canvas.height=240;
        const g=canvas.getContext("2d");
        const video=canvas.captureStream(10);
        window.drawTimer=setInterval(()=>g.fillRect(0,0,320,240),100);
        stream.addTrack(video.getVideoTracks()[0]);
      }
      window.fixtureStream=stream;
      return stream;
    }});
  },readFileSync(wav).toString("base64"));
  for(const name of ["Zapnúť mikrofón","Zapnúť kameru a mikrofón"]){
    await page.getByRole("button",{name,exact:true}).click();
    const live=page.getByRole("region",{name:"Živý Psí hlas"});
    await live.getByRole("status").filter({hasText:/Štekot · „/}).waitFor({timeout:45000});
    if(name.includes("kameru"))await live.getByText(/Psov v zábere/).waitFor({timeout:45000});
    if(name.includes("kameru")){
      await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
      await live.getByText("Živá analýza je vypnutá.").waitFor();
    }else{
      await live.getByRole("button",{name:"Zastaviť živú analýzu"}).click();
    }
    await live.getByText(/Posledné živé titulky/).click();
    await live.getByRole("button",{name:"Vymazať prepis"}).click();
    assert.equal(await live.getByText(/Posledné živé titulky/).count(),0);
    assert.equal(await page.evaluate(async()=>{
      clearInterval(window.drawTimer);
      await window.fixtureContext.close();
      return window.fixtureStream.getTracks().every(t=>t.readyState==="ended");
    }),true);
  }
  assert.equal(await page.evaluate(()=>window.captureCalls),2);
  const review=page.getByText(/AV9 · kontrola vrčania/);
  assert.equal(await review.count(),0);
  vision.length=0; // the preceding camera test requested vision assets
  await page.goto(path+"&admin");
  await input.setInputFiles(wav);
  await start.click();
  await review.click({timeout:90000});
  await page.getByText(/Vyhodnotené okná · [1-9]/).waitFor();
  assert.deepEqual(vision,[]);
  assert.deepEqual(external, []);
  assert.deepEqual(failures, []);
  console.log(
    "Actual WAV and selected MP3 segment: sound analysis, no visual inference, mobile layout, export and network isolation passed",
  );
} finally {
  await browser?.close();
  server.kill();
}
