import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const out = resolve(".e2e-artifacts/dog-voice-lab");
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
    args: ["--no-sandbox"],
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
  await page.goto(path);
  const title = page.getByRole("heading", { name: "Čo nám pes naznačuje?" });
  await title.waitFor();
  await page
    .locator("input[type=file]")
    .setInputFiles(resolve("tests/fixtures/dog-voice-lab/labrador.webm"));
  await page
    .getByRole("textbox", { name: "Čo sa vtedy dialo?" })
    .fill("Neo štekal, keď zazvonil zvonček a prišla návšteva.");
  await page
    .getByText("Použitý kontext: Reakcia na podnet (odhad z opisu).", { exact: true })
    .waitFor();
  const start = page.getByRole("button", { name: "Spustiť analýzu", exact: true });
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll("button")).find(
        (e) => e.textContent === "Spustiť analýzu",
      )?.disabled,
  );
  const mark = page.getByRole("button", { name: "Označiť oblasť papule kliknutím do obrazu" });
  const bounds = await mark.boundingBox();
  assert.ok(bounds);
  await mark.click({ position: { x: bounds.width * 0.55, y: bounds.height * 0.64 } });
  await start.click();
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll("button")).find(
        (e) => e.textContent === "Spustiť analýzu",
      )?.disabled,
    {},
    { timeout: 180000 },
  );
  const rows = page.locator("ol li");
  assert.ok((await rows.count()) >= 1, "real classifier recognized bark");
  await rows.first().getByRole("button").click();
  await page.getByText("INTERPRETÁCIA PSIPEDIA", { exact: true }).waitFor();
  await page.getByText("Počuj, niečo sa deje!", { exact: true }).waitFor();
  assert.equal(await page.getByText("PES", { exact: true }).count(), 1);
  await page.screenshot({ path: out + "/desktop.png", fullPage: true });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.screenshot({ path: out + "/mobile-" + width + ".png", fullPage: true });
  }
  const exportEvent = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: "Exportovať video", exact: true }).click();
  const download = await exportEvent;
  assert.match(download.suggestedFilename(), /\.(webm|mp4)$/);
  await download.saveAs(out + "/" + download.suggestedFilename());
  assert.deepEqual(failures, []);
  assert.deepEqual(external, []);
  console.log("Real YAMNet/vision/overlay, mobile, local export and network isolation passed.");
} finally {
  await browser?.close();
  server.kill();
}
