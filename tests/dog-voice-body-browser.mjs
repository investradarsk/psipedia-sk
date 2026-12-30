import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const out = resolve(".e2e-artifacts/dog-voice-lab/body");
mkdirSync(out, { recursive: true });
const clip = resolve("tests/fixtures/dog-voice-lab/labrador.webm");
const still = out + "/dog.jpg";
const converted = spawnSync(
  "ffmpeg",
  ["-y", "-v", "error", "-ss", "1", "-i", clip, "-frames:v", "1", still],
  { encoding: "utf8" },
);
assert.equal(converted.status, 0, converted.stderr);
const pair = out + "/two-dogs-test.jpg";
const composite = spawnSync(
  "ffmpeg",
  [
    "-y",
    "-v",
    "error",
    "-i",
    still,
    "-i",
    still,
    "-filter_complex",
    "hstack=inputs=2",
    "-frames:v",
    "1",
    pair,
  ],
  { encoding: "utf8" },
);
assert.equal(composite.status, 0, composite.stderr);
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
  const path = "http://127.0.0.1:4178/tests/fixtures/dog-voice-lab/index.html?body";
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(path)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
    args: ["--no-sandbox", ...(process.env.DOG_LAB_NO_WEBGL === "1" ? ["--disable-webgl"] : [])],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  if (process.env.DOG_LAB_NO_WEBGL === "1") {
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
  const failures = [],
    external = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4178|blob:|data:)/.test(r.url())) external.push(r.url());
  });
  await page.goto(path);
  const input = page.locator("input[type=file]");
  const run = page.getByRole("button", { name: "Analyzovať reč tela" });
  for (const file of [still, pair, clip]) {
    await input.setInputFiles(file);
    await run.click();
    await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).waitFor({ timeout: 180000 });
    const result = await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).textContent();
    assert.match(result, file === pair ? /úseku: [2-5]/ : /úseku: [1-5]/);
    if (file === still) {
      await page
        .getByText(/Rozpoznané anatomické body: (?:[1-9]|1[0-7]) zo 17/)
        .first()
        .waitFor();
      assert.ok((await page.locator("svg circle").count()) > 0, "real anatomical overlay");
      assert.ok(await page.locator("[data-face-point]").count() >= 24, "actual face model overlay on known frontal Labrador");
      await page.getByText(/Tvár: [2-4][0-9] zo 46 kandidátnych bodov/).first().waitFor();
      const report = page.getByRole("region", {name:"Podrobný automatický rozbor"});
      await report.getByText("Všetkých 17 anatomických bodov a merania", {exact:true}).first().click();
      await report.getByText("Merateľná geometria tela a hlavy", {exact:true}).first().waitFor();
      await report.getByText("Detailná mimika: referenčné signály (25)", {exact:true}).click();
      await report.getByText("Olíznutie nosa", {exact:true}).waitFor();
      assert.equal(await report.getByText("Nepotvrdené samostatným meraním", {exact:true}).count(),25);
    }
    await page.screenshot({
      path: out + (file === still ? "/photo.png" : file === pair ? "/two-dogs.png" : "/video.png"),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
  }
  assert.equal(await page.getByLabel(/Čo sa dialo približne/).count(), 0);
  const automatic = page.getByRole("region", {name:"Podrobný automatický rozbor"});
  await automatic.waitFor();
  const before = await automatic.innerText();
  await page.getByText("Dobrovoľné vlastné pozorovania (nemenia automatický výsledok)", {exact:true}).click();
  await page.getByLabel("Predná časť tela je nízko, zadok hore").check();
  await page.getByLabel("Uvoľnené telo a pružný pohyb").check();
  assert.equal(await automatic.innerText(),before);
  await page.screenshot({ path: out + "/signals.png", fullPage: true });
  const candidateCheck = await page.evaluate(async () => {
    const { suggestMovingRegion } = await import("/lib/dog-voice-analysis-client.ts");
    const a = new ImageData(100, 100),
      b = new ImageData(100, 100);
    for (let y = 8; y < 28; y++)
      for (let x = 8; x < 28; x++) {
        const i = (100 * y + x) * 4;
        b.data[i] = b.data[i + 1] = b.data[i + 2] = 220;
      }
    const dog = { x: 0.05, y: 0.05, w: 0.8, h: 0.8 };
    return { noMotion: suggestMovingRegion(a, a, dog), candidate: suggestMovingRegion(a, b, dog) };
  });
  assert.equal(candidateCheck.noMotion, null);
  assert.ok(
    candidateCheck.candidate &&
      candidateCheck.candidate.x < 0.2 &&
      candidateCheck.candidate.y < 0.2,
  );
  await page.goto(path.replace("?body", "?combined"));
  await page.locator("input[type=file]").first().setInputFiles(clip);
  await page.getByRole("button", { name: "Spustiť analýzu", exact: true }).click();
  await page.getByText(/Rozbor sleduje čas hlavného prehrávača/).waitFor();
  assert.equal(await page.locator("video").count(), 1, "one shared video for sound and pose");
  assert.equal(await page.locator("input[type=file]").count(), 1, "one upload for the clip");
  await page.getByText(/Čo sa pes môže snažiť komunikovať/).waitFor({ timeout: 180000 });
  await page.getByText(/AV10 · hlas a obraz/).waitFor();
  await page.getByRole("region",{name:"Časová os reči tela"}).getByRole("button",{name:/Preskúmať detail/}).waitFor({timeout:180000});
  const catalogue=page.getByText(/Katalóg prejavov · ako čítať/);
  await catalogue.click();
  const search=page.getByRole("searchbox",{name:"Hľadať prejav"});
  await search.fill("zMurknutie");
  await page.getByText("Tvár · Žmurkanie",{exact:true}).click();
  await page.getByText("Jedno žmurknutie",{exact:true}).waitFor();
  await search.fill("");
  await catalogue.click();
  await page.getByRole("region", {name:"Živý Psí hlas"}).waitFor();
  const report = page.getByRole("region", {name:"Podrobný automatický rozbor"});
  await report.getByText(/Porovnané intervaly papule|V čase zvuku sa mení obrys|Chýbajú porovnateľné detailné snímky|Sledovanie psa nie je jednoznačné/).first().waitFor({timeout:180000});

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.getByRole("region",{name:"Pohyb a kontakt s človekom"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Vyskúšať modely pohybu"}).count(),0);
  await page.screenshot({ path: out + "/combined.png", fullPage: true });
  if(process.env.DOG_LAB_NO_WEBGL !== "1"){
    const timeline=page.getByRole("region",{name:"Časová os reči tela"});
    const tipButton=timeline.getByRole("button",{name:/Sledovať špičku chvosta/});
    await tipButton.click();
    await page.getByRole("button",{name:"Označiť špičku chvosta",exact:true}).waitFor();
    await timeline.getByRole("button",{name:"Zrušiť označenie",exact:true}).click();
    await page.getByRole("button",{name:/Označiť oblasť papule kliknutím/}).waitFor();
    const videoTime=()=>page.locator("video").evaluate(el=>el.currentTime);
    const original=await videoTime();
    await timeline.getByRole("button",{name:/Preskúmať detail/}).click();
    await timeline.getByText(/Detail od .* vzoriek/).waitFor({timeout:180000});
    assert.ok(Math.abs((await videoTime())-original)<.03,"restores original clip position");
  }
  const quiet = out + "/quiet.webm";
  const muted = spawnSync("ffmpeg", ["-y","-v","error","-i",clip,"-f","lavfi","-i",
    "anullsrc=r=48000:cl=mono","-map","0:v","-map","1:a","-c:v","copy","-c:a","libopus","-shortest",quiet]);
  assert.equal(muted.status,0,String(muted.stderr));
  await page.locator("input[type=file]").first().setInputFiles(quiet);
  await page.getByRole("button",{name:"Spustiť analýzu",exact:true}).click();
  const silent = page.getByRole("region",{name:"Odhad z reči tela"});
  await silent.waitFor({timeout:180000});
  assert.equal(await page.getByText(/Detail od .* vzoriek/).count(),0);
  const sentence = await page.locator("[data-dog-caption]").innerText();
  assert.ok(sentence.length>3 && (await silent.innerText()).includes(sentence));
  assert.ok((await page.getByRole("region",{name:"Titulky psa"}).innerText()).includes(sentence));
  assert.deepEqual(failures, []);
  assert.deepEqual(external, []);
  console.log(
    "Body language: real image/video dog detection, evidence, automatic report and isolated feedback, mobile and no external network passed",
  );
} finally {
  await browser?.close();
  server.kill();
}
