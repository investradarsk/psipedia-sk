import { webkit, devices } from "playwright";
import { mkdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const out = resolve(".e2e-artifacts/dog-voice-lab/webkit-mobile");
mkdirSync(out, { recursive: true });
const source = resolve("tests/fixtures/dog-voice-lab/labrador.webm");
const files = [
  ["dog.m4a", ["-vn", "-c:a", "aac"]],
  ["dog.mov", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]],
  ["dog.jpg", ["-ss", "1", "-frames:v", "1"]],
];
for (const [file, args] of files) {
  const conversion = spawnSync(
    "ffmpeg",
    ["-y", "-v", "error", "-i", source, ...args, out + "/" + file],
    { encoding: "utf8" },
  );
  assert.equal(conversion.status, 0, conversion.stderr);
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
const errors = [],
  external = [];
async function newMobilePage() {
  const page = await browser.newPage({ ...devices["iPhone 12"] });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!/^(http:\/\/127\.0\.0\.1:4178|blob:|data:)/.test(r.url())) external.push(r.url());
  });
  await page.addInitScript(() => {
    for (const proto of [HTMLCanvasElement.prototype, globalThis.OffscreenCanvas?.prototype]) {
      if (!proto) continue;
      const original = proto.getContext;
      proto.getContext = function (type, ...args) {
        return ["webgl", "webgl2", "experimental-webgl"].includes(type)
          ? null
          : original.call(this, type, ...args);
      };
    }
  });
  return page;
}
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
    await new Promise((r) => setTimeout(r, 300));
  }
  assert.ok(ready);
  browser = await webkit.launch();
  for (const file of ["dog.m4a", "dog.mov"]) {
    const page = await newMobilePage();
    await page.goto(path + "?combined");
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles(out + "/" + file);
    assert.equal(await page.getByRole("textbox", { name: /Čo sa dialo približne/ }).count(), 0);
    assert.equal(await page.getByLabel("Vek psa").count(), 0);
    await page.getByRole("button", { name: "Spustiť analýzu", exact: true }).click();
    await page.getByRole("heading", { name: "Vyhodnotenie záznamu" }).waitFor({ timeout: 180000 });
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (x) => x.textContent === "Spustiť analýzu",
        )?.disabled,
      {},
      { timeout: 180000 },
    );
    assert.ok((await page.locator("ol > li").count()) > 0, "WebKit actual AAC classification");
    const overlay = page.locator("[data-dog-caption]");
    await overlay.waitFor({state:"visible"});
    const line = page.getByRole("region",{name:"Titulky psa"}).getByRole("button").first();
    await line.click();
    await overlay.waitFor({state:"visible"});
    assert.ok((await line.innerText()).includes(await overlay.innerText()));
    await page.getByRole("region", { name: "Podrobný automatický rozbor" }).waitFor();
    const acoustic = page.getByRole("region", { name: "Detailný akustický rozbor" });
    await acoustic.waitFor();
    await acoustic.getByText("Spektrálne ťažisko (10. / 50. / 90. percentil)", { exact: true }).first().waitFor();
    assert.match(await acoustic.innerText(), /dBFS/);
    assert.ok(await page.getByLabel("Ako sedí interpretácia?").isVisible());
    if (file === "dog.mov") {
      assert.equal(await page.getByText("Detekcia nedostupná", { exact: true }).count(), 0);
      await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).waitFor({ timeout: 180000 });
      assert.match(
        await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).textContent(),
        /úseku: [1-5]/,
      );
    }
    await overlay.evaluate(el => el.scrollIntoView({block:"center"}));
    await page.screenshot({ path: out + "/" + file + ".png" });
    await page.close();
  }
  const page = await newMobilePage();
  await page.goto(path + "?body");
  await page.locator("input[type=file]").setInputFiles(out + "/dog.jpg");
  await page.getByRole("button", { name: "Analyzovať reč tela" }).click();
  await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).waitFor({ timeout: 120000 });
  assert.match(
    await page.getByText(/Najvyšší počet detegovaných rámikov v analyzovanom úseku:/).textContent(),
    /úseku: [1-5]/,
  );
  await page
    .getByText(/Rozpoznané anatomické body: (?:[1-9]|1[0-7]) zo 17/)
    .first()
    .waitFor();
  assert.ok((await page.locator("svg circle").count()) > 0, "real anatomical overlay on WebKit");
  assert.ok((await page.locator("[data-face-point]").count()) >= 24, "actual face model on WebKit iPhone profile");
  await page.getByRole("region", { name: "Podrobný automatický rozbor" }).waitFor();
  await page.screenshot({ path: out + "/photo.png", fullPage: true });
  await page.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "WebKit iPhone profile: real M4A, MOV, image, CPU fallback, no network uploads passed",
  );
} finally {
  await browser?.close();
  server.kill();
}
