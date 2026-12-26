import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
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
  await page.getByText("Nepovinné údaje o psovi a situácii", { exact: true }).click();
  await page.getByLabel("Plemeno z atlasu Psipedia").selectOption("42");
  await page.getByLabel("Vek psa").selectOption("young");
  await page.getByLabel("Čo sa stalo pred záznamom?").fill("Zazvonil zvonček.");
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
  const rows = page.locator("ol li");
  assert.ok((await rows.count()) >= 1, "real classifier recognized bark");
  await rows.first().getByRole("button").click();
  await page.getByText("INTERPRETÁCIA PSIPEDIA", { exact: true }).waitFor();
  await page.getByText("Počuj, niečo sa deje!", { exact: true }).waitFor();
  assert.equal(await page.getByText("PES", { exact: true }).count(), 1);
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
  await page.screenshot({ path: out + "/desktop.png", fullPage: true });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.screenshot({ path: out + "/mobile-" + width + ".png", fullPage: true });
  }
  await page.getByLabel("Ako sedí interpretácia?").selectOption("partial");
  await page
    .getByLabel("Ako by ste to opísali vlastnými slovami?", { exact: false })
    .fill("Možno upozorňuje na návštevu.");
  assert.equal(await page.getByRole("button", { name: "Prispieť výsledkom" }).isDisabled(), true);
  const localExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stiahnuť vlastný záznam JSON" }).click();
  const jsonFile = await localExport;
  await jsonFile.saveAs(out + "/feedback.json");
  const saved = JSON.parse(readFileSync(out + "/feedback.json", "utf8"));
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
  assert.deepEqual(failures, []);
  assert.deepEqual(external, []);
  console.log("Real YAMNet/vision/overlay, mobile, local export and network isolation passed.");
} finally {
  await browser?.close();
  server.kill();
}
