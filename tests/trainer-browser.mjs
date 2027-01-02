import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
const url = "http://localhost:5173";
mkdirSync(".e2e-artifacts/trainer", { recursive: true });
const browser = await chromium.launch(
  process.env.TRAINER_CHROMIUM_PATH ? { executablePath: process.env.TRAINER_CHROMIUM_PATH } : {},
);
try {
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(12000);
    page.on("pageerror", (err) => console.error(err.message));
    const button = (name) => page.getByRole("button", { name, exact: true }).first().click();
    const check = async (stage) => {
      const diff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await page.screenshot({ path: ".e2e-artifacts/trainer/" + stage + width + ".png" });
      assert.equal(diff, 0, stage + " " + width);
    };
    let stage = "authorization";
    try {
      const noAccount = await page.request.post(url + "/api/trener", {
        headers: { Origin: url },
        data: { action: "read" },
      });
      assert.equal(noAccount.status(), 401);
      const wrong = await page.request.post(url + "/api/trener", {
        headers: { Origin: "https://other.invalid" },
        data: { action: "read" },
      });
      assert.equal(wrong.status(), 403);
      stage = "home-banner";
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const banner = page.getByRole("link", { name: "Vytvoriť tréningový plán" }).first();
      await banner.scrollIntoViewIfNeeded();
      await banner.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await check("banner");
      await banner.click();
      await page.waitForURL(/\/trener/);
      stage = "profile-setup";
      await page.getByLabel("Meno psa").fill("Neo");
      await page.getByLabel("Plemeno", { exact: true }).fill("Labradorský retriever");
      await page.getByRole("combobox", { name: "Línia", exact: true }).selectOption("pracovná");
      await page
        .getByLabel("Zdravie", { exact: true })
        .selectOption("po zákroku alebo obmedzený pohyb");
      await page
        .getByLabel("Správanie a bezpečnosť", { exact: true })
        .selectOption("bez varovných prejavov");
      assert(await page.getByRole("button", { name: "Pokračovať", exact: true }).isDisabled());
      await page.getByLabel("Zdravie", { exact: true }).selectOption("bez obmedzení");
      await check("setup");
      await button("Pokračovať");
      stage = "catalogue-search";
      await page.getByLabel("Kategória tréningu").selectOption("Pracovné psy");
      await page.getByLabel("Vyhľadaj tréning").fill("píšťalkou");
      await page.getByRole("button", { name: "Privolanie píšťalkou", exact: true }).waitFor();
      await page.getByLabel("Vyhľadaj tréning").fill("");
      await page.getByLabel("Kategória tréningu").selectOption("Všetky");
      stage = "goals";
      await button("★ Privolanie psa");
      await button("★ Aportovanie");
      await page
        .getByText("Čo chcete zvládnuť?", { exact: true })
        .evaluate((e) => e.scrollIntoView({ block: "start" }));
      await check("goals");
      await button("Pokračovať");
      await button("20 min");
      await button("Vytvoriť plán");
      await page.getByText("Spoločný tréning", { exact: true }).waitFor();
      await page
        .getByText("Spoločný tréning", { exact: true })
        .evaluate((e) => e.scrollIntoView({ block: "center" }));
      await check("plan");
      stage = "offline-session";
      await page.context().setOffline(true);
      await button("Začať tréning");
      await button("Nevyšlo");
      await page.getByLabel("Poznámka", { exact: true }).fill("Skúška vonku");
      await button("Uložiť tréning");
      await page.getByRole("status").filter({ hasText: "ľahšej" }).first().waitFor();
      await page.context().setOffline(false);
      stage = "persisted-diary";
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("Neo • váš plán").waitFor();
      await page.getByText("Všetky záznamy (1)").click();
      await page.getByText("Skúška vonku", { exact: false }).first().waitFor();
      stage = "second-dog";
      await button("+ Ďalší pes");
      await page.getByLabel("Meno psa").fill("Darcy");
      await page.getByLabel("Zdravie", { exact: true }).selectOption("bez obmedzení");
      await page
        .getByLabel("Správanie a bezpečnosť", { exact: true })
        .selectOption("bez varovných prejavov");
      await button("Pokračovať");
      await button("★ Voľná vôdzka");
      await button("Pokračovať");
      await button("Vytvoriť plán");
      await page.getByText("Všetky záznamy (0)").waitFor();
      await button("Neo");
      await page.getByText("Všetky záznamy (1)").waitFor();
      stage = "account-isolation";
      const tokens = JSON.parse(readFileSync("trainer-local.sessions", "utf8"));
      const transfer = (n, data) =>
        page.request.post(url + "/api/trener", {
          headers: { Origin: url, Cookie: "__Host-psipedia_partner_session=" + tokens[n] },
          data,
        });
      const dogs = await page.evaluate(() =>
        JSON.parse(localStorage.getItem("psipedia.trener.v1")),
      );
      const saved = await transfer(0, { action: "save", revision: null, dogs });
      assert.equal(saved.status(), 200);
      const { revision } = await saved.json();
      const read = await transfer(0, { action: "read" });
      assert.deepEqual((await read.json()).dogs, dogs);
      assert.deepEqual((await (await transfer(1, { action: "read" })).json()).dogs, []);
      assert.equal((await transfer(1, { action: "delete", revision })).status(), 409);
      assert.equal((await transfer(0, { action: "save", revision: null, dogs })).status(), 409);
      assert.equal((await transfer(0, { action: "delete", revision })).status(), 200);
      assert.deepEqual((await (await transfer(0, { action: "read" })).json()).dogs, []);
      console.log(width, "OK");
    } catch (err) {
      await page.screenshot({ path: ".e2e-artifacts/trainer/failure" + width + ".png" });
      console.error(
        (
          await page
            .locator("body")
            .innerText({ timeout: 1500 })
            .catch(() => "")
        ).slice(0, 600),
      );
      const diagnostic = `Width ${width}, stage ${stage}: ${err.message}`;
      console.error(diagnostic);
      // GitHub annotations expose the failing assertion without an authenticated log download.
      if (process.env.GITHUB_ACTIONS === "true") {
        const escaped = diagnostic.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
        console.log(`::error title=Trainer acceptance::${escaped.slice(0, 1500)}`);
      }
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
