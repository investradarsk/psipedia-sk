import { chromium } from "playwright";
import assert from "node:assert/strict";
import { startShopFixture } from "./shop-fixture-server.mjs";
import { resolve } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import { applyShopTestMutation, emptyShopTestRecords } from "../lib/shop-private-test-records.ts";
import {
  applyShopShippingMutation,
  initialShopShippingSettings,
} from "../lib/private-shop-shipping.ts";
const root = resolve(import.meta.dirname, "..");
async function showShopNav(page) {
  const menu = page.getByRole("button", { name: "Otvoriť menu", exact: true });
  if (await menu.isVisible()) await menu.click();
}
async function closeShopNav(page) {
  const menu = page.getByRole("button", { name: "Zavrieť menu", exact: true });
  if (await menu.isVisible()) await menu.click();
}
const evidence = resolve(root, ".e2e-artifacts", "private-shop");
mkdirSync(evidence, { recursive: true });
const server = await startShopFixture(root);
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ["--no-sandbox"],
  });
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    let releasePreview;
    const pending = new Promise((resolve) => {
      releasePreview = resolve;
    });
    const calls = [];
    try {
      await page.route("**/api/admin/eshop/**", async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/workspace-data")) {
          const view = url.searchParams.get("view");
          calls.push(view);
          if (view === "preview") {
            await pending;
            const products = Array.from({ length: 565 }, (_, i) => ({
              id: String(i),
              supplier: "Printify",
              title: "Test produkt " + i,
              description: "",
              category: "Domov",
              priceCents: 1490,
              priceCurrency: "EUR",
              live: true,
              variants: [],
              image: null,
              gallery: [],
            }));
            return route.fulfill({
              json: { products, complete: false, observedAt: Date.now(), staleSuppliers: [] },
            });
          }
          return route.fulfill({
            json: {
              catalogue: { status: "unconfigured" },
              printful: {
                templates: { status: "unconfigured" },
                store: { status: "unconfigured" },
              },
              reference: null,
              shipping: initialShopShippingSettings(),
            },
          });
        }
        if (url.pathname.endsWith("/shipping-settings"))
          return route.fulfill({ json: initialShopShippingSettings() });
        if (url.pathname.endsWith("/test-records"))
          return route.fulfill({ json: emptyShopTestRecords() });
        if (url.pathname.endsWith("/catalog"))
          return route.fulfill({
            json: { revision: 0, categories: [], edits: [], breedOptions: [] },
          });
        return route.abort();
      });
      await page.goto("http://127.0.0.1:5197/admin/eshop?deferred-workspace");
      await page.getByText("Načítavam katalóg produktov…").waitFor();
      assert.equal(calls.filter((v) => v === "diagnostics").length, 0);
      releasePreview();
      await page
        .getByRole("link", { name: "Zobraziť produkt Test produkt 0", exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole("link", { name: /Zobraziť produkt Test produkt/ }).count(),
        48,
      );
      assert.equal(calls.filter((v) => v === "diagnostics").length, 0);
      await page.getByRole("button", { name: "Správa e-shopu", exact: true }).click();
      await page.getByRole("heading", { name: "Správa e-shopu", exact: true }).waitFor();
      const panel = page.locator("#eshop-katalog");
      await panel.locator("summary").click();
      assert.equal(await panel.getByRole("button", { name: "Upraviť", exact: true }).count(), 48);
      await panel.getByLabel("Vyhľadať v správe katalógu").fill("Test produkt 564");
      assert.equal(await panel.getByRole("button", { name: "Upraviť", exact: true }).count(), 1);
      const ready = page.locator("#eshop-pripravenost");
      await ready.getByRole("button", { name: "Načítať interné údaje" }).click();
      await ready.getByRole("region", { name: "Pripravenosť spustenia e-shopu" }).waitFor();
      assert.deepEqual(calls, ["preview", "diagnostics"]);
      console.log(
        "PASS authenticated workspace shell before supplier fetch; 565 products, deferred diagnostics and searchable management",
        width,
      );
    } finally {
      releasePreview();
      await page.close();
    }
  }
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    let requests = 0;
    try {
      await page.route("**/api/admin/eshop/workspace-data?view=preview", async (route) => {
        requests++;
        if (requests === 1)
          return route.fulfill({ status: 503, body: "Worker exceeded resource limits" });
        return route.fulfill({
          json: { products: [], complete: false, observedAt: Date.now(), staleSuppliers: [] },
        });
      });
      await page.route("**/api/admin/eshop/catalog", (route) =>
        route.fulfill({ json: { revision: 0, categories: [], edits: [], breedOptions: [] } }),
      );
      await page.route("**/api/admin/eshop/shipping-settings", (route) =>
        route.fulfill({ json: initialShopShippingSettings() }),
      );
      await page.route("**/api/admin/eshop/test-records", (route) =>
        route.fulfill({ json: emptyShopTestRecords() }),
      );
      await page.goto("http://127.0.0.1:5197/admin/eshop?deferred-workspace");
      await page.getByText("Katalóg sa nepodarilo načítať. Skúste znova.").waitFor();
      assert.equal(await page.getByText("Worker exceeded resource limits").count(), 0);
      await page.getByRole("button", { name: "Skúsiť znova", exact: true }).click();
      await page.getByText("Psipedia · E-shop").waitFor();
      assert.equal(requests, 2);
      console.log("PASS supplier 503 stays inside usable Admin shell with retry");
    } finally {
      await page.close();
    }
  }
  {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    let finishShipping;
    const pending = new Promise((resolve) => {
      finishShipping = resolve;
    });
    try {
      await page.route("**/api/admin/eshop/**", async (route) => {
        if (route.request().url().endsWith("/shipping-settings")) {
          await pending;
          return route.fulfill({ json: initialShopShippingSettings() });
        }
        if (route.request().url().endsWith("/test-records"))
          return route.fulfill({ json: emptyShopTestRecords() });
        if (route.request().url().endsWith("/catalog"))
          return route.fulfill({
            json: { revision: 0, categories: [], edits: [], breedOptions: [] },
          });
        return route.abort();
      });
      await page.goto(
        "http://127.0.0.1:5197/admin/eshop/produkt/printify/test-mug?breed-editor&photo",
      );
      const editor = page.getByRole("region", { name: "Personalizácia vlastnou fotografiou" });
      await editor.waitFor();
      const png = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 1200;
        c.height = 1000;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "green";
        ctx.fillRect(0, 0, 1200, 1000);
        return c.toDataURL("image/png").split(",")[1];
      });
      await editor.getByLabel("Nahrať fotku psa").setInputFiles({
        name: "neo.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
      await editor.getByRole("img", { name: "Živý náhľad fotografie a mena" }).waitFor();
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      await editor.getByLabel("Vodorovný posun").fill("65");
      const shippingResponse = page.waitForResponse((response) =>
        response.url().endsWith("/shipping-settings"),
      );
      finishShipping();
      await shippingResponse;
      // Wait until the parent has rendered the newly-arrived shipping response.
      await page.waitForTimeout(500);
      assert.equal(await page.getByLabel("Meno psa", { exact: true }).inputValue(), "Neo");
      assert.equal(await editor.getByLabel("Vodorovný posun").inputValue(), "65");
      assert.ok(await page.getByRole("button", { name: "Do testovacieho košíka" }).isEnabled());
      console.log("PASS actual Admin product route keeps photo and names across settings refresh");
    } finally {
      finishShipping();
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      const breedOptions = [
        { id: 37, name: "Labradorský retriever" },
        { id: 41, name: "Zlatý retriever" },
      ];
      let saved = null;
      await page.route("**/api/admin/eshop/**", async (route) => {
        const req = route.request();
        if (req.url().endsWith("/test-records"))
          return route.fulfill({ json: emptyShopTestRecords() });
        if (req.url().endsWith("/shipping-settings"))
          return route.fulfill({ json: initialShopShippingSettings() });
        assert.ok(req.url().endsWith("/catalog"));
        if (req.method() === "PUT") {
          const body = req.postDataJSON();
          assert.equal(body.kind, "product");
          saved = body.value;
        }
        return route.fulfill({
          json: {
            revision: saved ? 1 : 0,
            categories: [],
            edits: saved ? [saved] : [],
            ...(req.method() === "GET" ? { breedOptions } : {}),
          },
        });
      });
      await page.goto("http://127.0.0.1:5197/admin/eshop/sprava?breed-editor");
      await page.getByText(/Správa katalógu · kategórie/).click();
      const panel = page.locator("#eshop-katalog");
      await panel
        .getByRole("listitem")
        .filter({ hasText: "Testovacie tričko" })
        .getByRole("button", { name: "Upraviť" })
        .click();
      const finder = panel.getByLabel("Hľadať v atlase");
      await finder.fill("golden");
      await panel.getByLabel("Zlatý retriever").check();
      await finder.fill("labradorsky");
      await panel.getByLabel("Labradorský retriever").check();
      await finder.fill("");
      await finder.scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(evidence, "shop-breeds-editor-" + width + ".png") });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await panel.getByRole("button", { name: "Uložiť produkt" }).click();
      await panel.getByText("Zmeny uložené do súkromného katalógu.").waitFor();
      assert.deepEqual(saved.breedIds, [41, 37]);
      await panel.getByLabel(/Kontrola motívov/).selectOption("tagged");
      assert.equal(await panel.getByRole("listitem").count(), 1);
      await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).click();
      const filter = page.getByLabel("Plemeno", { exact: true });
      await filter.selectOption("Zlatý retriever");
      assert.equal(new URL(page.url()).searchParams.get("plemeno"), "Zlatý retriever");
      await page.screenshot({ path: resolve(evidence, "shop-breeds-filter-" + width + ".png") });
      assert.equal(
        await page.getByRole("link", { name: /Zobraziť produkt Testovací hrnček/ }).count(),
        0,
      );
      await page.getByRole("link", { name: "Zobraziť produkt Testovacie tričko" }).click();
      await page.getByRole("button", { name: "Späť k produktom" }).click();
      assert.equal(await filter.inputValue(), "Zlatý retriever");
      await page.getByRole("button", { name: "Zrušiť filtre" }).click();
      assert.equal(new URL(page.url()).searchParams.has("plemeno"), false);
      await page.getByRole("link", { name: "Zobraziť produkt Testovací hrnček" }).waitFor();
      console.log("PASS atlas breed assignment and storefront filter", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto("http://127.0.0.1:5197/admin/eshop/produkty?motifs");
      await page
        .getByRole("link", { name: "Zobraziť produkt Testovacie tričko", exact: true })
        .click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      const size = page.getByLabel("Veľkosť", { exact: true });
      await size.selectOption("L");
      const gold = page.getByRole("button", { name: "Zlatý retriever", exact: true });
      await gold.click();
      assert.match(page.url(), /other-shirt/);
      assert.equal(await gold.getAttribute("aria-pressed"), "true");
      assert.equal(await size.inputValue(), "L");
      assert.equal(await page.getByLabel("Meno psa", { exact: true }).inputValue(), "Neo");
      await page
        .locator('section[aria-label="Detail produktu"] img[src*="green.svg"]')
        .first()
        .waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({
        path: resolve(evidence, "shop-motif-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Do testovacieho košíka" }).click();
      const cart = page.getByRole("region", { name: "Testovací košík" });
      await cart.waitFor();
      assert.match(await cart.innerText(), /Zlatý retriever/);
      console.log("PASS motif selection", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto("http://127.0.0.1:5197/admin/eshop/produkty?offers");
      const search = page.getByRole("searchbox");
      await search.waitFor();
      await page.screenshot({
        path: resolve(evidence, "catalog-grid-" + width + ".png"),
        fullPage: true,
      });
      await search.fill("labrador");
      await page.getByLabel("Zoradiť", { exact: true }).selectOption("title");
      await page.getByText("Bez ceny", { exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: resolve(evidence, "catalog-offer-" + width + ".png") });
      await page.getByRole("link", { name: /^Detail produktu Labrador/ }).click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      assert.equal(
        await page.getByRole("button", { name: "Do testovacieho košíka" }).isEnabled(),
        false,
      );
      assert.doesNotMatch(await page.locator("body").innerText(), /USD|24,90|Kľúčové slová/);
      await page.getByRole("button", { name: "Späť k produktom" }).click();
      assert.equal(await search.inputValue(), "labrador");
      assert.equal(await page.getByLabel("Zoradiť", { exact: true }).inputValue(), "title");
      assert.equal(
        await page.getByRole("link", { name: /^Zobraziť produkt Testovací hrnček/ }).count(),
        0,
      );
      console.log("PASS catalog currency and return", width);
    } finally {
      await page.close();
    }
  }
  // Shared preview: exact customer component, only a fixture public API, never Admin/session data.
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const token = "x".repeat(43);
    const calls = [];
    await page.route("**/missing-mockup-*.jpg", (route) =>
      route.fulfill({ status: 404, body: "not found" }),
    );
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      calls.push(req.url());
      assert.ok(req.url().endsWith("/api/shop-share-preview"));
      assert.equal(req.method(), "POST");
      assert.deepEqual(req.postDataJSON(), { token, action: "read" });
      await route.fulfill({
        json: {
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          products: [
            {
              id: "0",
              title: "Testovacie tričko",
              description: "Originálny motív.",
              motifSeries: "1",
              breedNames: ["Labradorský retriever"],
              category: "Tričká",
              priceCents: 2290,
              variantPrices: [2290, 2490],
              images: [
                "/tests/fixtures/private-shop-ui/black.svg",
                "/tests/fixtures/private-shop-ui/green.svg",
              ],
              variants: ["Black / M", "Green / M"],
              variantImageIndexes: [[0], [1]],
              sizeGuide: "M: 50 cm",
              photoPersonalization: false,
            },
            {
              id: "6",
              title: "Iné tričko",
              description: "Originálny motív.",
              motifSeries: "1",
              breedNames: ["Zlatý retriever"],
              category: "Tričká",
              priceCents: 2290,
              variantPrices: [null, 2290],
              images: [
                "/tests/fixtures/private-shop-ui/black.svg",
                "/tests/fixtures/private-shop-ui/green.svg",
              ],
              variants: ["Black / M", "Green / M"],
              variantImageIndexes: [[1], [0]],
              sizeGuide: "M: 50 cm",
              photoPersonalization: false,
            },
            {
              id: "1",
              title: "Testovací hrnček",
              description: "Hrnček.",
              category: "Hrnčeky",
              priceCents: 1490,
              images: ["/tests/fixtures/private-shop-ui/black.svg"],
              variants: ["330 ml"],
              photoPersonalization: true,
            },
            {
              id: "2",
              title: "Produkt bez fotografie",
              description: "",
              category: "Doplnky",
              priceCents: null,
              images: [],
              variants: [],
              photoPersonalization: false,
            },
            {
              id: "3",
              title: "Náhradná fotografia",
              description: "",
              category: "Doplnky",
              priceCents: 1490,
              images: ["/missing-mockup-1.jpg", "/tests/fixtures/private-shop-ui/green.svg"],
              variants: [],
              photoPersonalization: false,
            },
            {
              id: "4",
              title: "Nedostupná fotografia",
              description: "",
              category: "Doplnky",
              priceCents: 1490,
              images: ["/missing-mockup-2.jpg"],
              variants: [],
              photoPersonalization: false,
            },
          ],
        },
      });
    });
    try {
      await page.goto("http://127.0.0.1:5197/autorizacia/eshop#" + token);
      await page.getByRole("heading", { name: "Darčeky na mieru" }).waitFor();
      assert.equal(
        await page
          .getByText("Neverejný náhľad · DEMO · Žiadne skutočné objednávky ani platby.")
          .count(),
        1,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      assert.equal(await page.getByRole("button", { name: /objednať|platba/i }).count(), 0);
      assert.equal(await page.getByRole("region", { name: "Správa e-shopu" }).count(), 0);
      const pending = page
        .locator("article")
        .filter({ has: page.getByRole("heading", { name: "Produkt bez fotografie" }) });
      assert.equal(await pending.getByText("Cenu pripravujeme").count(), 1);
      assert.equal(await pending.getByText("Fotografia sa pripravuje").count(), 1);
      assert.equal(await pending.getByText("Momentálne nedostupné").count(), 1);

      const alternate = page
        .locator("article")
        .filter({ has: page.getByRole("heading", { name: "Náhradná fotografia" }) });
      await alternate.scrollIntoViewIfNeeded();
      await alternate.locator('img[src*="green.svg"]').waitFor();
      const unavailable = page
        .locator("article")
        .filter({ has: page.getByRole("heading", { name: "Nedostupná fotografia" }) });
      await unavailable.scrollIntoViewIfNeeded();
      await unavailable.getByText("Fotografia sa pripravuje").waitFor();
      assert.equal(await unavailable.locator("img").count(), 0);
      const search = page.getByLabel("Vyhľadať produkt");
      const breed = page.getByLabel("Plemeno", { exact: true });
      await breed.selectOption("Labradorský retriever");
      assert.equal(await page.locator("article").count(), 1);
      await search.fill("LABRADOR tricko");
      assert.equal(await page.locator("article").count(), 1);
      await search.fill("jazvecik");
      await page.getByText("0 produktov", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Zrušiť filtre" }).click();
      assert.equal(await search.inputValue(), "");
      assert.equal(await breed.inputValue(), "");
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: resolve(evidence, "shared-preview-" + width + ".png"),
        fullPage: true,
      });
      await page
        .locator("#shared-categories")
        .getByRole("button", { name: /Tričká/ })
        .first()
        .click();
      await page.getByRole("button", { name: "Zobraziť Testovacie tričko" }).click();
      await page.getByRole("heading", { name: "Testovacie tričko" }).waitFor();
      await page.screenshot({
        path: resolve(evidence, "shared-demo-detail-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("Green / M");
      assert.equal(
        await page.getByLabel("Variant", { exact: true }).locator("option:checked").innerText(),
        "Zelená / M",
      );
      assert.match(
        await page.getByRole("img", { name: "Testovacie tričko" }).getAttribute("src"),
        /green.svg/,
      );
      await page.getByRole("button", { name: "Zlatý retriever", exact: true }).click();
      assert.equal(await page.getByLabel("Variant", { exact: true }).inputValue(), "Green / M");
      assert.match(
        await page.getByRole("img", { name: "Iné tričko", exact: true }).getAttribute("src"),
        /black.svg/,
      );
      await page.getByRole("button", { name: "Labradorský retriever", exact: true }).click();
      await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("Black / M");
      await page.getByRole("button", { name: "Zlatý retriever", exact: true }).click();
      assert.equal(await page.getByLabel("Variant", { exact: true }).inputValue(), "Green / M");
      await page.getByRole("button", { name: "Labradorský retriever", exact: true }).click();
      await page
        .getByRole("button", { name: "Pridať do obľúbených", exact: false })
        .filter({ hasText: "Pridať do obľúbených" })
        .click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Rex");
      await page.getByLabel("Meno majiteľa (nepovinné)", { exact: true }).fill("Alex");
      await page.getByRole("button", { name: "Ukázať meno na produkte" }).click();
      const sharedZoom = page.getByRole("dialog", { name: "Zväčšená fotografia" });
      await sharedZoom.getByText("Alex & Rex", { exact: true }).waitFor();
      await sharedZoom.locator('img[src$="green.svg"]').waitFor();
      await sharedZoom.getByRole("button", { name: "Predchádzajúca fotografia" }).click();
      await sharedZoom.locator('img[src$="black.svg"]').waitFor();
      await sharedZoom.screenshot({ path: resolve(evidence, "shared-zoom-" + width + ".png") });
      await sharedZoom.getByRole("button", { name: "Zavrieť fotografiu" }).click();
      assert.equal(await page.getByLabel("Variant", { exact: true }).inputValue(), "Green / M");
      const plus = page.getByRole("button", { name: "Pridať kus", exact: true });
      const minus = page.getByRole("button", { name: "Ubrať kus", exact: true });
      assert.ok(await minus.isDisabled());
      await plus.click();
      assert.match(await page.getByText(/^Spolu /).first().innerText(), /49,80/);
      await minus.click();
      await page.getByRole("button", { name: "Pridať do skúšobného košíka" }).click();
      await page.getByRole("heading", { name: "Váš košík" }).waitFor();
      const cartPane = page.getByRole("region", { name: "Skúšobný košík" });
      await page.getByRole("region",{name:"Doplniť darčekovú súpravu"}).getByRole("button",{name:"Testovací hrnček"}).waitFor();
      await cartPane.getByLabel("Variant", { exact: true }).selectOption("Black / M");
      assert.match(await cartPane.innerText(), /22,90/);
      await cartPane.getByLabel("Variant", { exact: true }).selectOption("Green / M");
      assert.match(await cartPane.innerText(), /24,90/);
      await cartPane.locator('img[src$="green.svg"]').waitFor();
      const amount = cartPane.getByLabel("Množstvo", { exact: true });
      await amount.fill("3");
      assert.match(await cartPane.innerText(), /70,97/);
      const gift = cartPane.getByLabel(/Vyskúšať darčekový poukaz/);
      await gift.check();
      assert.match(await cartPane.innerText(), /65,97/);
      await gift.uncheck();
      await amount.fill("99");
      assert.ok(await plus.isDisabled());
      await amount.fill("");
      await amount.fill("2");
      await cartPane.getByRole("button", { name: "Odstrániť", exact: true }).click();
      await cartPane.getByRole("button", { name: "Vrátiť do košíka" }).click();
      assert.equal(await amount.inputValue(), "2");
      assert.equal(await cartPane.getByLabel("Meno psa", { exact: true }).inputValue(), "Rex");
      assert.match(await cartPane.innerText(), /49,80/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.getByRole("button", { name: "Pokračovať na skúšobnú pokladňu" }).click();
      await page.getByRole("heading", { name: "Pokladňa", exact: true }).waitFor();
      await page.getByRole("button", { name: "Vyplniť testovacie údaje" }).click();
      await page.getByRole("radio", { name: /Expresný kuriér/ }).check();
      await page.getByRole("checkbox", { name: /Potvrdzujem, že používam/ }).check();
      await page.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
      await page.getByRole("radio", { name: /Dobierka/ }).check();
      const pane = page.getByRole("region", { name: "Skúšobná pokladňa" });
      assert.match(await pane.innerText(), /55,70/);
      await pane.getByText("Obchodné podmienky skúšobného nákupu").click();
      assert.match(await pane.innerText(), /Nevzniká kúpna zmluva/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({
        path: resolve(evidence, "checkout-payment-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("checkbox", { name: "Rozumiem, že ide iba o simuláciu." }).check();
      await page.getByRole("button", { name: "Vytvoriť skúšobnú objednávku" }).click();
      await page.getByRole("heading", { name: "Skúšobná objednávka dokončená" }).waitFor();
      await page.getByRole("button", { name: "Zobraziť históriu objednávok" }).click();
      await page.getByRole("heading", { name: "Môj účet", exact: true }).waitFor();
      await page.getByRole("button", { name: "Vyskúšať registráciu / prihlásenie" }).click();
      await page.getByText("DEMO-001 · Simulácia dokončená").waitFor();
      assert.match(await page.locator("body").innerText(), /Dobierka/);
      await page.getByText("Vyskúšať recenziu s fotkou", {exact:true}).click();
      await page.getByLabel("Vaša skúsenosť").fill("Motív sedí");
      await page.getByText("Motív sedí",{exact:true}).first().waitFor();
      await page.getByRole("button", { name: "Zrušiť objednávku" }).click();
      await page.getByRole("button", { name: "Potvrdiť storno" }).click();
      await page.getByText("DEMO-001 · Objednávka zrušená").waitFor();
      await page.screenshot({
        path: resolve(evidence, "shared-demo-history-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Späť do obchodu" }).click();
      const nav = page.getByRole("navigation", {
        name: width <= 620 ? "Rýchla navigácia obchodu" : "Hlavná navigácia obchodu",
      });
      await nav.getByRole("button", { name: "Obľúbené", exact: true }).click();
      await page.getByRole("heading", { name: "Obľúbené", exact: true }).waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Zobraziť Testovacie tričko" }).count(),
        1,
      );
      assert.equal(
        await page.getByRole("button", { name: "Zobraziť Testovací hrnček" }).count(),
        0,
      );
      await nav.getByRole("button", { name: "Úvod", exact: true }).click();
      await page.getByRole("button", { name: "Zobraziť Testovací hrnček" }).click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Rex");
      const image = Buffer.from(
        await page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 640;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "green";
          ctx.fillRect(0, 0, 640, 640);
          ctx.fillStyle="blue";ctx.fillRect(120,120,400,400);
          return c.toDataURL("image/png").split(",")[1];
        }),
        "base64",
      );
      if (width === 390)
        await page.evaluate(() => {
          window.createImageBitmap = undefined;
        });
      await page
        .getByLabel("Nahrať fotku psa")
        .setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: image });
      await page.getByRole("img", { name: "Živý náhľad fotografie a mena" }).waitFor();
      await page.getByLabel("Písmo mena").selectOption("clean");
      await page.getByLabel("Umiestnenie mena").selectOption("top");
      await page.getByLabel("Pozadie výrezu").selectOption("clear");
      await page.getByLabel("Priblíženie").press("ArrowRight");
      await page.getByRole("button",{name:"Uložiť psa s pôvodnou fotkou"}).click();
      await page.getByText("Uložený profil · Rex",{exact:true}).waitFor();
      await page.getByRole("button",{name:/Späť na kolekciu/}).click();
      await page.getByRole("button",{name:"Zobraziť Testovací hrnček",exact:true}).locator('img[alt="Návrh pre psa Rex"]').waitFor();
      await page.getByRole("region",{name:"Naposledy prezerané"}).getByRole("button",{name:"Testovací hrnček"}).click();
      assert.equal(await page.getByLabel("Meno psa",{exact:true}).inputValue(),"Rex");
      const checkRex = async () => {
        await page.getByRole("img", { name: "Živý náhľad fotografie a mena" }).waitFor();
        assert.equal(await page.getByLabel("Meno psa",{exact:true}).inputValue(),"Rex");
        assert.equal(await page.getByLabel("Písmo mena").inputValue(),"clean");
        assert.equal(await page.getByLabel("Umiestnenie mena").inputValue(),"top");
        assert.equal(await page.getByLabel("Pozadie výrezu").inputValue(),"clear");
        assert.equal(await page.getByLabel("Priblíženie").inputValue(),"1.05");
      };
      await checkRex();
      const dogs=page.getByRole("group",{name:"Moje psy"});
      await dogs.getByRole("button",{name:"+ Ďalší pes"}).click();
      assert.equal(await page.getByLabel("Meno psa",{exact:true}).inputValue(),"");
      assert.equal(await page.getByRole("img",{name:"Živý náhľad fotografie a mena"}).count(),0);
      await page.getByLabel("Meno psa",{exact:true}).fill("Darcy");
      await page.getByRole("button",{name:"Uložiť profil bez fotky"}).click();
      await dogs.getByRole("button",{name:/^Darcy/,pressed:true}).waitFor();
      await dogs.getByRole("button",{name:/^Rex/}).click();
      await checkRex();
      await page.screenshot({
        path: resolve(evidence, "shared-demo-photo-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Pridať do skúšobného košíka" }).click();
      await page.getByRole("img", { name: "Pracovný fotomotív v košíku" }).waitFor();
      await cartPane.getByRole("button", { name: "Odstrániť", exact: true }).click();
      await cartPane.getByRole("button", { name: "Vrátiť do košíka" }).click();
      await cartPane.getByRole("img", { name: "Pracovný fotomotív v košíku" }).waitFor();
      const sharedPng = page.waitForEvent("download");
      await page.getByRole("button", { name: /Stiahnuť pracovný PNG/ }).click();
      const sharedBytes = readFileSync(await (await sharedPng).path());
      assert.ok(sharedBytes.readUInt32BE(16) > 480);
      assert.ok(sharedBytes.readUInt32BE(20) > 560);

      assert.equal(new URL(page.url()).hash, "#" + token);
      assert.equal(calls.length, 1);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await page.reload();
      await page.getByRole("heading", { name: "Darčeky na mieru" }).waitFor();
      assert.equal(await dogs.count(),0);
      assert.equal(await page.getByRole("img", { name: "Pracovný fotomotív v košíku" }).count(), 0);
    } finally {
      await page.close();
    }
  }
  const refreshPage = await browser.newPage({ viewport: { width: 390, height: 900 } });
  try {
    const calls = [];
    await refreshPage.route("**/api/**", async (route) => {
      const req = route.request();
      if (req.url().endsWith("/api/admin/eshop/share-preview") && req.method() === "GET") {
        await route.fulfill({
          json: { active: { expiresAt: new Date(Date.now() + 3600000).toISOString() } },
        });
      } else {
        assert.ok(req.url().endsWith("/api/admin/eshop/share-preview/mockups"));
        assert.equal(req.method(), "POST");
        const { offset } = req.postDataJSON();
        calls.push(offset);
        await route.fulfill({
          json:
            offset === 0
              ? { processed: 6, total: 9, photos: 6, nextOffset: 6 }
              : { processed: 9, total: 9, photos: 9, nextOffset: null },
        });
      }
    });
    await refreshPage.goto(
      "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?share-refresh",
    );
    await refreshPage.getByRole("button", { name: "Doplniť fotografie náhľadu" }).click();
    await refreshPage
      .getByText("Skontrolovaných 9 z 9 produktov Printify. Fotografie: 9 z 9.")
      .waitFor();
    assert.deepEqual(calls, [0, 6]);
    assert.equal(await refreshPage.getByText("Aktívny do:", { exact: false }).count(), 1);
  } finally {
    await refreshPage.close();
  }
  const invalidPage = await browser.newPage({ viewport: { width: 390, height: 900 } });
  try {
    let calls = 0;
    await invalidPage.route("**/api/**", async (route) => {
      calls++;
      assert.ok(route.request().url().endsWith("/api/shop-share-preview"));
      await route.fulfill({ status: 404, json: { error: "Neplatný odkaz" } });
    });
    await invalidPage.goto("http://127.0.0.1:5197/autorizacia/eshop#invalid");
    await invalidPage.getByText("Odkaz už nie je platný. Požiadajte o nový odkaz.").waitFor();
    assert.equal(calls, 0);
    await invalidPage.goto("http://127.0.0.1:5197/autorizacia/eshop#" + "x".repeat(43));
    // The preview reloads itself whenever its bearer changes.
    await invalidPage.getByText("Odkaz už nie je platný. Požiadajte o nový odkaz.").waitFor();
    assert.equal(calls, 1);
    assert.equal(await invalidPage.getByText("Darčeky na mieru").count(), 0);
  } finally {
    await invalidPage.close();
  }
  // An active shared demo disappears promptly on expiry or revocation; no local cart data survives.
  for (const mode of ["expire", "revoke"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    try {
      let calls = [];
      const token = "z".repeat(43);
      await page.clock.install();
      const expiresAt = new Date(Date.now() + (mode === "expire" ? 3000 : 3600000)).toISOString();
      await page.route("**/api/**", async (route) => {
        const body = route.request().postDataJSON();
        calls.push(body.action);
        assert.ok(route.request().url().endsWith("/api/shop-share-preview"));
        if (body.action === "check")
          return route.fulfill({ status: 404, json: { error: "Neplatný odkaz" } });
        return route.fulfill({
          json: {
            expiresAt,
            products: [
              {
                id: "0",
                title: "Demo produkt",
                description: "",
                category: "Tričká",
                priceCents: 1900,
                images: [],
                variants: ["M"],
                variantImageIndexes: [[]],
                sizeGuide: "",
                photoPersonalization: false,
              },
            ],
          },
        });
      });
      await page.goto("http://127.0.0.1:5197/autorizacia/eshop#" + token);
      await page.getByRole("button", { name: "Zobraziť Demo produkt" }).click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Rex");
      await page.getByRole("button", { name: "Pridať do skúšobného košíka" }).click();
      await page.getByRole("heading", { name: "Váš košík" }).waitFor();
      await page.clock.fastForward(mode === "expire" ? 4000 : 61000);
      await page.getByText("Odkaz už nie je platný. Požiadajte o nový odkaz.").waitFor();
      assert.deepEqual(calls, mode === "expire" ? ["read"] : ["read", "check"]);
      assert.equal(await page.getByText("Demo produkt", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("heading", { name: "Váš košík" }).count(), 0);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440])
    for (const configured of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (error) => console.error(error.message));
      try {
        await page.goto(
          "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html" +
            (configured ? "?shipping" : ""),
        );
        await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).waitFor();
        assert.equal(
          await page.getByRole("region", { name: "Správa e-shopu", exact: true }).count(),
          0,
        );
        await page.getByRole("button", { name: "Správa e-shopu", exact: true }).click();
        await page.getByRole("heading", { name: "Správa e-shopu", exact: true }).waitFor();
        assert.equal(await page.getByRole("button", { name: "Tričká", exact: true }).count(), 0);
        await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).click();
        if (configured && (width === 390 || width === 1440))
          await page.screenshot({
            path: resolve(evidence, `storefront-${width}.png`),
            fullPage: true,
          });
        await showShopNav(page);
        await page.getByRole("button", { name: "Nakupovať Hrnčeky" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        await showShopNav(page);
        await page.getByRole("button", { name: "Úvod", exact: true }).click();
        assert.equal(await page.locator("main article").count(), 2);
        await page.getByRole("button", { name: "Prejsť na kategóriu Hrnčeky" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        await page.getByRole("button", { name: "Obľúbený produkt: Testovací hrnček" }).click();
        await page.getByRole("button", { name: "Obľúbené (1)" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1),
        );
        if (configured && (width === 390 || width === 1440)) {
          await page.screenshot({
            path: resolve(evidence, `favorites-${width}.png`),
            fullPage: true,
          });
        }
        await page.reload();
        await page.getByRole("button", { name: "Obľúbené (1)" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        await page.getByRole("button", { name: "Obľúbený produkt: Testovací hrnček" }).click();
        await page
          .getByText("Zatiaľ nemáte uložené žiadne obľúbené produkty.", { exact: false })
          .waitFor();
        await page.getByRole("button", { name: "Zrušiť filtre" }).click();
        await page.getByLabel("Vyhľadať produkt").fill("tricko");
        assert.equal(await page.locator("main article").count(), 1);
        await page.getByRole("button", { name: "Zrušiť filtre" }).click();
        await showShopNav(page);
        await page.getByRole("button", { name: "Nakupovať Tričká" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        await page.getByRole("button", { name: "Zobraziť produkt Testovacie tričko" }).click();
        const detail = page.getByRole("region", { name: "Detail produktu", exact: true });
        await detail.waitFor();
        assert.match(page.url(), /#produkt=Printify%3Atest-shirt$/);
        assert.equal(await page.getByRole("dialog").count(), 0);
        await detail.getByRole("heading", { name: "Testovacie tričko", level: 1 }).waitFor();
        await detail.getByRole("button", { name: "Zväčšiť fotografiu" }).click();
        const zoom = page.getByRole("dialog", { name: "Zväčšená fotografia" });
        await zoom.waitFor();
        const zoomPhoto = zoom.locator("img");
        assert.match(await zoomPhoto.getAttribute("src"), /black.svg$/);
        await zoom.getByRole("button", { name: "Ďalšia fotografia" }).click();
        await zoom.locator('img[src$="green.svg"]').waitFor();
        await zoom.getByRole("button", { name: "Predchádzajúca fotografia" }).click();
        await zoom.locator('img[src$="black.svg"]').waitFor();
        await page.keyboard.press("ArrowLeft");
        await zoom.locator('img[src$="green.svg"]').waitFor();
        await zoomPhoto.dispatchEvent("touchstart", {
          touches: [{ identifier: 1, clientX: 240, clientY: 120 }],
        });
        await zoomPhoto.dispatchEvent("touchend", {
          changedTouches: [{ identifier: 1, clientX: 95, clientY: 130 }],
          touches: [],
        });
        await zoom.locator('img[src$="black.svg"]').waitFor();

        await zoom.getByRole("button", { name: "Zavrieť fotografiu" }).click();
        await detail.getByRole("button", { name: "Pozrieť darček Testovací hrnček" }).waitFor();
        if (configured && (width === 390 || width === 1440))
          await page.screenshot({
            path: resolve(evidence, `product-detail-${width}.png`),
            fullPage: true,
          });
        assert.equal(await detail.getByLabel("Farba", { exact: true }).inputValue(), "Black");
        assert.equal(await detail.getByLabel("Veľkosť", { exact: true }).inputValue(), "M");
        await detail.getByLabel("Farba", { exact: true }).selectOption("Forest Green");
        assert.equal(await detail.getByLabel("Veľkosť", { exact: true }).inputValue(), "L");
        await detail
          .getByLabel("Veľkosť", { exact: true })
          .locator('option[value="M"][disabled]')
          .waitFor({ state: "attached" });
        assert.equal(
          await detail
            .getByLabel("Veľkosť", { exact: true })
            .locator('option[value="M"]')
            .evaluate((el) => el.disabled),
          true,
        );
        assert.ok(
          (await detail.getByRole("img").first().getAttribute("src")).endsWith("green.svg"),
        );
        assert.match(await detail.innerText(), /24,90\s*€/);
        assert.doesNotMatch(await detail.innerText(), /8,97|USD/);
        await detail.getByLabel("Meno majiteľa (nepovinné)").fill("Martin");
        await detail.getByLabel("Meno psa").fill("Neo");

        await detail.getByRole("button", { name: "Ukázať meno na produkte" }).click();
        await zoom.getByText("Martin & Neo", { exact: true }).waitFor();
        await zoom.getByLabel("Pôvodná fotka bez mena").check();
        assert.equal(await zoom.locator("svg text").count(), 0);
        await zoom.getByLabel("Pôvodná fotka bez mena").uncheck();
        await zoom.getByLabel("Poloha mena").press("ArrowRight");
        assert.equal(await zoom.locator("svg text").getAttribute("y"), "56");
        await zoom.locator('img[src$="green.svg"]').waitFor();
        assert.ok(await zoom.evaluate((el) => el.scrollWidth - el.clientWidth <= 1));
        if (configured)
          await zoom.screenshot({ path: resolve(evidence, "zoom-name-" + width + ".png") });
        await page.keyboard.press("Escape");
        await zoom.waitFor({ state: "hidden" });
        await detail.getByLabel("Počet kusov").fill("2");
        const dimensions = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth - innerWidth,
          detail: (() => {
            const d = document.querySelector('[aria-label="Detail produktu"]');
            return d.scrollWidth - d.clientWidth;
          })(),
        }));
        assert.ok(dimensions.page <= 1 && dimensions.detail <= 1, JSON.stringify(dimensions));
        await detail.getByRole("button", { name: "Do testovacieho košíka" }).click();
        const dialog = page.getByRole("dialog", { name: "Testovací košík" });
        await dialog.getByRole("button", { name: /Upraviť položku/ }).waitFor();
        assert.match(await dialog.innerText(), /49,80\s*€/);
        if (configured && width !== 320)
          await dialog.screenshot({
            path: resolve(evidence, "printify-eur-cart-" + width + ".png"),
          });
        await dialog.getByRole("button", { name: /Upraviť položku/ }).click();
        assert.equal(await dialog.getByLabel("Meno majiteľa (nepovinné)").inputValue(), "Martin");
        assert.equal(await dialog.getByLabel("Meno psa").inputValue(), "Neo");
        assert.equal(await dialog.getByLabel("Variant", { exact: true }).inputValue(), "id:4");
        await dialog.getByLabel("Meno psa").fill("Darcy");
        await dialog.getByRole("button", { name: "Uložiť úpravu" }).click();
        await dialog.getByRole("button", { name: /Zvýšiť počet/ }).click();
        assert.match(await dialog.innerText(), /74,70/);
        await dialog.getByRole("button", { name: "Pokračovať k pokladni" }).click();
        await dialog.getByRole("heading", { name: "Pokladňa bez registrácie" }).waitFor();
        await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await dialog.getByText("Zadajte meno a priezvisko.", { exact: true }).waitFor();
        assert.equal(
          await dialog
            .getByLabel("Meno a priezvisko", { exact: true })
            .getAttribute("aria-invalid"),
          "true",
        );
        await dialog.getByRole("button", { name: "Vyplniť testovacie údaje" }).click();
        await dialog.getByLabel("E-mail", { exact: true }).fill("nespravny");
        await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await dialog.getByText("Zadajte platný e-mail.", { exact: true }).waitFor();
        await dialog.getByLabel("E-mail", { exact: true }).fill("objednavka@example.invalid");
        await dialog
          .getByRole("checkbox", { name: "Fakturačná adresa je iná ako dodacia" })
          .check();
        await dialog
          .getByRole("checkbox", { name: "Potvrdzujem, že používam iba fiktívne údaje." })
          .check();
        await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await dialog.getByText("Zadajte meno a priezvisko.", { exact: true }).waitFor();
        await dialog.getByLabel("Fakturačné meno", { exact: true }).fill("Fakturačná Ukážka");
        await dialog.getByLabel("Fakturačná ulica a číslo", { exact: true }).fill("Testovacia 2");
        await dialog.getByLabel("Fakturačné mesto", { exact: true }).fill("Ukážka");
        await dialog.getByLabel("Fakturačné PSČ", { exact: true }).fill("12345");
        await dialog.getByLabel("Fakturačná krajina", { exact: true }).selectOption("CZ");
        assert.ok(
          (await page.evaluate(() => {
            const d = document.querySelector("dialog");
            return d.scrollWidth - d.clientWidth;
          })) <= 1,
        );
        if (configured) {
          await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
          await dialog.getByText("Vyberte platný spôsob doručenia.", { exact: true }).waitFor();
          assert.equal(await dialog.getByRole("radio").count(), 1);
          const skRadio = dialog.getByRole("radio", { name: /Testovací kuriér SK/ });
          await skRadio.check();
          assert.match(await dialog.innerText(), /0,00/);
          await dialog.getByLabel("Krajina doručenia", { exact: true }).selectOption("CZ");
          assert.equal(await skRadio.count(), 0);
          const czRadio = dialog.getByRole("radio", { name: /Testovací kuriér CZ/ });
          assert.equal(await czRadio.isChecked(), false);
          await czRadio.check();
          assert.match(await dialog.innerText(), /81,60/);
          await dialog.getByLabel("Krajina doručenia", { exact: true }).selectOption("SK");
          assert.equal(await skRadio.isChecked(), false);
          await skRadio.check();
        } else {
          assert.equal(await dialog.getByRole("radio").count(), 0);
          assert.match(await dialog.innerText(), /Zatiaľ neznáme/);
        }
        await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await dialog.getByRole("heading", { name: "Kontrola testovacej objednávky" }).waitFor();
        assert.match(await dialog.innerText(), /objednavka@example\.invalid/);
        assert.match(await dialog.innerText(), /Fakturačná Ukážka/);
        assert.match(await dialog.innerText(), /123 45 Ukážka, Česko/);
        assert.match(
          await dialog.innerText(),
          configured ? /Doprava · Testovací kuriér SK/ : /Zatiaľ neznáme/,
        );
        await dialog.getByRole("button", { name: "Upraviť kontaktné a adresné údaje" }).click();
        assert.equal(
          await dialog.getByLabel("E-mail", { exact: true }).inputValue(),
          "objednavka@example.invalid",
        );
        assert.equal(
          await dialog.getByLabel("Fakturačné meno", { exact: true }).inputValue(),
          "Fakturačná Ukážka",
        );
        if (configured)
          assert.equal(
            await dialog.getByRole("radio", { name: /Testovací kuriér SK/ }).isChecked(),
            true,
          );
        await dialog
          .getByRole("checkbox", { name: "Potvrdzujem, že používam iba fiktívne údaje." })
          .check();
        await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await dialog.getByRole("heading", { name: "Kontrola testovacej objednávky" }).waitFor();
        assert.match(await dialog.innerText(), /Darcy/);
        assert.match(await dialog.innerText(), /Martin/);
        assert.match(await dialog.innerText(), /Lesná zelená \/ L/);
        if (configured) {
          await dialog.getByRole("button", { name: "Späť do košíka" }).click();
          await dialog.getByRole("button", { name: /Znížiť počet/ }).click();
          await dialog.getByRole("button", { name: "Pokračovať k pokladni" }).click();
          assert.equal(
            await dialog.getByRole("radio", { name: /Testovací kuriér SK/ }).isChecked(),
            true,
          );
          assert.match(await dialog.innerText(), /54,70/);
          await dialog
            .getByRole("checkbox", { name: "Potvrdzujem, že používam iba fiktívne údaje." })
            .check();
          await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
          await dialog.getByRole("heading", { name: "Kontrola testovacej objednávky" }).waitFor();
          assert.match(await dialog.innerText(), /54,70/);
        }
        if (configured) {
          await dialog.getByLabel(/Vyskúšať zamietnutie karty/).check();
          await dialog.getByRole("button", { name: "Objednať · bez platby" }).click();
          await dialog.getByText(/Skúšobná platba bola zamietnutá/).waitFor();
          assert.equal(await dialog.getByLabel(/Vyskúšať zamietnutie karty/).isChecked(), false);
        }
        await dialog.getByRole("radio", { name: /Bankový prevod/ }).check();
        await dialog.getByRole("button", { name: "Objednať · bez platby" }).click();
        await dialog.getByText(/Spôsob platby · Bankový prevod/).waitFor();
        await dialog.getByRole("button", { name: "Zrušiť objednávku" }).click();
        await dialog.getByRole("button", { name: "Ponechať objednávku" }).click();
        assert.match(await dialog.innerText(), /Simulácia dokončená/);
        assert.doesNotMatch(
          await dialog.innerText(),
          /objednavka@example\.invalid|Fakturačná Ukážka/,
        );
        assert.ok(
          (await page.evaluate(() => {
            const d = document.querySelector("dialog");
            return d.scrollWidth - d.clientWidth;
          })) <= 1,
        );
        await dialog.getByRole("button", { name: "Prejsť na testovacie objednávky" }).click();
        await page.getByRole("heading", { name: "Správa e-shopu", exact: true }).waitFor();
        await page.getByText("Testovacie objednávky (1)", { exact: true }).click();
        await page.getByText("Príprava podľa dodávateľa", { exact: true }).click();
        const board = page
          .locator("details")
          .filter({ has: page.getByText("Testovacie objednávky (1)", { exact: true }) });
        assert.match(await board.innerText(), /Forest Green \/ L/);
        assert.match(await board.innerText(), /Martin & Darcy/);
        assert.match(await board.innerText(), /Dodávateľ: neodoslané/);
        if (configured && (width === 390 || width === 1440))
          await board.screenshot({ path: resolve(evidence, `demo-order-${width}.png`) });
        assert.doesNotMatch(
          await board.innerText(),
          /objednavka@example\.invalid|Fakturačná Ukážka/,
        );
        await board.getByRole("combobox", { name: /Zmeniť stav DEMO-/ }).selectOption("artwork");
        await board
          .getByRole("combobox", { name: "Stav objednávky", exact: true })
          .selectOption("ready");
        await board.getByText("Žiadna objednávka nezodpovedá filtru.", { exact: true }).waitFor();
        await board
          .getByRole("combobox", { name: "Stav objednávky", exact: true })
          .selectOption("all");
        assert.ok(
          (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1,
        );
        if (configured) {
          await board.getByRole("combobox", { name: /Zmeniť stav DEMO-/ }).selectOption("ready");
          const parcel = board.getByRole("region", { name: "Zásielka Printify" });
          for (const name of [
            "Odovzdať do výroby",
            "Začať výrobu",
            "Nahlásiť problém",
            "Vyriešiť problém",
            "Odovzdať kuriérovi",
          ])
            await parcel.getByRole("button", { name, exact: true }).click();
          await parcel.getByText(/Priebeh zásielky/).click();
          assert.equal(await board.getByRole("combobox", { name: /Zmeniť stav DEMO-/ }).count(), 0);
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1),
          );
          await parcel.screenshot({ path: resolve(evidence, "shipment-" + width + ".png") });
          await parcel.getByRole("button", { name: "Potvrdiť doručenie" }).click();
          await board.getByText("Doručená (test)", { exact: true }).waitFor();
          assert.equal(await parcel.getByRole("button").count(), 0);
        }
        await board.getByRole("button", { name: "Odstrániť test", exact: true }).click();
        await board.getByRole("button", { name: "Potvrdiť odstránenie", exact: true }).click();
        await page.getByText("Testovacie objednávky (0)", { exact: true }).waitFor();
        await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).click();
        await page.getByRole("button", { name: "Košík 0", exact: true }).waitFor();
        await page.getByRole("button", { name: "Zrušiť filtre", exact: true }).click();
        assert.equal(await page.locator("main article").count(), 2);
        await showShopNav(page);
        await page.getByRole("button", { name: "Nakupovať Hrnčeky" }).click();
        await page.getByRole("button", { name: "Zobraziť produkt Testovací hrnček" }).click();
        assert.match(await detail.innerText(), /Všeobecná fotografia produktu/);
        assert.equal(await detail.getByRole("group", { name: "Fotografie produktu" }).count(), 0);
        await detail.getByRole("button", { name: "Späť k produktom" }).click();
        assert.equal(await page.locator("main article").count(), 1);
        await page.goBack();
        await detail.getByRole("heading", { name: "Testovací hrnček", level: 1 }).waitFor();
        await page.reload();
        await detail.getByRole("heading", { name: "Testovací hrnček", level: 1 }).waitFor();
        console.log(
          "PASS",
          width,
          configured ? "configured-shipping" : "unknown-shipping",
          "gallery+variant+cart+guest-checkout+demo+no-overflow",
        );
      } catch (e) {
        console.error(
          "Shop fixture failed at width",
          width,
          await page
            .locator("body")
            .innerText()
            .catch(() => "unavailable"),
        );
        throw e;
      } finally {
        await page.close();
      }
    }
  for (const persistent of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    let records = emptyShopTestRecords();
    try {
      if (persistent)
        await page.route("**/api/admin/eshop/test-records", async (route) => {
          if (route.request().method() === "PUT") {
            const body = route.request().postDataJSON();
            assert.equal(body.revision, records.revision);
            records = applyShopTestMutation(records, body.change);
          }
          await route.fulfill({ json: records });
        });
      await page.goto(
        "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?shipping" +
          (persistent ? "&persistent" : ""),
      );
      await page.getByRole("button", { name: "Konto", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Vytvoriť testovacie konto" }).click();
      await dialog.getByRole("alert").first().waitFor();
      await dialog.getByRole("button", { name: "Vyplniť fiktívne údaje" }).click();
      await dialog.getByRole("button", { name: "Vytvoriť testovacie konto" }).click();
      await dialog.getByRole("heading", { name: "História objednávok (0)" }).waitFor();
      await dialog.getByLabel("Testovacia krajina").selectOption("CZ");
      await dialog.getByRole("button", { name: "Pokračovať v nakupovaní" }).click();
      await page.getByRole("button", { name: "Zobraziť produkt Testovacie tričko" }).click();
      const detail = page.getByRole("region", { name: "Detail produktu", exact: true });
      await detail.getByLabel("Meno psa").fill("Ukážkový pes");
      await detail.getByRole("button", { name: "Do testovacieho košíka" }).click();
      await dialog.getByRole("button", { name: "Pokračovať k pokladni" }).click();
      assert.equal(
        await dialog.getByLabel("E-mail", { exact: true }).inputValue(),
        "zakaznik1@example.invalid",
      );
      assert.equal(
        await dialog.getByLabel("Krajina doručenia", { exact: true }).inputValue(),
        "CZ",
      );
      await dialog.getByRole("radio", { name: /Testovací kuriér CZ/ }).check();
      await dialog
        .getByRole("checkbox", { name: "Potvrdzujem, že používam iba fiktívne údaje." })
        .check();
      await dialog.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
      await dialog.getByRole("button", { name: "Objednať · bez platby" }).click();
      await dialog.getByRole("button", { name: "Ukončiť ukážku" }).click();
      await page.getByRole("button", { name: "Konto" }).click();
      await dialog.getByRole("heading", { name: "História objednávok (1)" }).waitFor();
      assert.match(await dialog.innerText(), /Ukážkový pes/);
      assert.match(await dialog.innerText(), /31,80/);
      assert.ok(
        (await page.evaluate(
          () =>
            document.querySelector("dialog").scrollWidth -
            document.querySelector("dialog").clientWidth,
        )) <= 1,
      );
      await dialog.screenshot({ path: resolve(evidence, "customer-history-390.png") });
      await dialog.getByRole("button", { name: "Odhlásiť testovacie konto" }).click();
      await dialog.getByRole("button", { name: "Registrácia", exact: true }).click();
      await dialog.getByRole("button", { name: "Vyplniť fiktívne údaje" }).click();
      await dialog.getByRole("button", { name: "Vytvoriť testovacie konto" }).click();
      await dialog.getByRole("heading", { name: "História objednávok (0)" }).waitFor();
      assert.doesNotMatch(await dialog.innerText(), /Ukážkový pes/);
      await dialog.getByRole("button", { name: "Odhlásiť testovacie konto" }).click();
      await dialog.getByRole("button", { name: /Testovací zákazník 1/ }).click();
      await dialog.getByRole("heading", { name: "História objednávok (1)" }).waitFor();
      await dialog.getByRole("button", { name: "Pokračovať v nakupovaní" }).click();
      await page.reload();
      await page.getByRole("button", { name: "Konto", exact: true }).click();
      await dialog.getByRole("heading", { name: "Vytvor si skúšobné konto" }).waitFor();
      if (persistent) {
        assert.equal(records.orders.length, 1);
        assert.equal(records.customers.length, 2);
        // No real checkout data sent or stored; account selection is reset on reload.
        assert.doesNotMatch(
          JSON.stringify(records.orders),
          /example.invalid|Ukážková ulica|000 000 000/,
        );
        await dialog.getByRole("button", { name: "Prihlásenie", exact: true }).click();
        await dialog.getByRole("button", { name: /Testovací zákazník 1/ }).click();
        await dialog.getByRole("heading", { name: "História objednávok (1)" }).waitFor();
        await dialog.screenshot({ path: resolve(evidence, "persistent-customer-history-390.png") });
        await dialog.getByRole("button", { name: "Zrušiť objednávku" }).click();
        await dialog.getByRole("button", { name: "Potvrdiť storno" }).click();
        await dialog.getByText("Zrušená (test)", { exact: true }).waitFor();
        assert.equal(records.orders[0].state, "cancelled");
        await dialog.getByRole("button", { name: "Pokračovať v nakupovaní" }).click();
        await page.getByRole("button", { name: /Správa e-shopu/ }).click();
        await page.getByRole("button", { name: "Vymazať všetky testovacie údaje" }).click();
        await page.getByRole("button", { name: "Potvrdiť vymazanie všetkých testov" }).click();
        await page.getByText("Testovacie objednávky (0)", { exact: true }).waitFor();
        assert.equal(records.orders.length, 0);
        assert.equal(records.customers.length, 0);
      }
      console.log(
        "PASS customer account, test address, own order history and reload privacy",
        persistent ? "with persisted API fixture" : "in memory",
      );
    } finally {
      await page.close();
    }
  }
  {
    const page = await browser.newPage({
      viewport: { width: 390, height: 900 },
      acceptDownloads: true,
    });
    try {
      await page.goto("http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html");
      await page.getByRole("button", { name: "Správa e-shopu", exact: true }).click();
      await page.getByText("Personalizácia · editor náhľadu potlače", { exact: true }).click();
      await page.getByLabel("Čistý podklad (PNG alebo JPG)", { exact: true }).setInputFiles({
        name: "test-clean-art.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAABFUlEQVR4nO3BMQEAAADCoPVP7WsIoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeAMBPAABPO1TCQAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
      await page.getByText("Podklad: test-clean-art.png", { exact: true }).waitFor();
      await page.getByLabel("Skúšobné meno psa", { exact: true }).fill("Darcy");
      const editor = page
        .getByRole("region", { name: "Živý náhľad personalizácie", exact: true })
        .filter({ visible: true });
      await editor.getByRole("img", { name: "Náhľad textu Martin & Darcy", exact: true }).waitFor();
      const download = page.waitForEvent("download");
      await editor
        .getByRole("button", { name: "Stiahnuť pracovný PNG náhľad", exact: true })
        .click();
      assert.equal((await download).suggestedFilename(), "psipedia-pracovny-nahlad-potlace.png");
      await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).click();
      await page.getByRole("button", { name: "Zobraziť produkt Testovacie tričko" }).click();
      const detail = page.getByRole("region", { name: "Detail produktu", exact: true });
      await detail.getByLabel("Meno majiteľa (nepovinné)").fill("Martin");
      await detail.getByLabel("Meno psa").fill("Neo");
      await detail.getByRole("img", { name: "Náhľad textu Martin & Neo", exact: true }).waitFor();
      assert.match(await detail.innerText(), /Pracovný náhľad potlače/);
      assert.match(await detail.innerText(), /256 × 256 px/);
      assert.ok(
        (await page.evaluate(
          () =>
            document.querySelector('[aria-label="Detail produktu"]').scrollWidth -
            document.querySelector('[aria-label="Detail produktu"]').clientWidth,
        )) <= 1,
      );
      await detail.screenshot({ path: resolve(evidence, "personalization-proof-390.png") });
      console.log("PASS live artwork proof, output and customer view");
    } finally {
      await page.close();
    }
  }
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
    try {
      await page.goto("http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html");
      await page.getByRole("button", { name: "Správa e-shopu", exact: true }).click();
      await page
        .getByText("Príprava spustenia · obchodné a právne dokumenty", { exact: true })
        .click();
      await page
        .getByLabel("Obchodné meno predajcu", { exact: true })
        .fill("Fiktívny testovací predajca");
      const draft = page.getByLabel("Obchodné podmienky – náhľad návrhu", { exact: true });
      assert.match(await draft.inputValue(), /Fiktívny testovací predajca/);
      assert.match(await draft.inputValue(), /NEZVEREJŇOVAŤ/);
      await page.getByRole("button", { name: "Reklamácie a odstúpenie", exact: true }).click();
      assert.match(
        await page.getByLabel("Reklamácie a odstúpenie – náhľad návrhu").inputValue(),
        /online funkcia na odstúpenie/,
      );
      await page.getByRole("checkbox", { name: /Predajca a účtovanie/ }).check();
      await page.getByText("1 / 10", { exact: true }).waitFor();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Stiahnuť všetky pracovné návrhy (.txt)" }).click();
      assert.equal((await download).suggestedFilename(), "psipedia-eshop-pracovne-navrhy.txt");
      assert.ok(
        (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1,
      );
      await page.screenshot({
        path: resolve(evidence, `launch-checklist-${width}.png`),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Náhľad obchodu", exact: true }).click();
      assert.equal(
        await page
          .getByText("Príprava spustenia · obchodné a právne dokumenty", { exact: true })
          .isVisible(),
        false,
      );
      console.log("PASS private legal drafts, checklist, export", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    let persisted = initialShopShippingSettings();
    await page.route("**/api/admin/eshop/shipping-settings", async (route) => {
      const request = route.request();
      if (request.method() === "PUT") {
        try {
          persisted = applyShopShippingMutation(
            persisted,
            request.postDataJSON(),
            () => "test-courier",
          );
          await route.fulfill({ status: 200, json: persisted });
        } catch (e) {
          await route.fulfill({ status: 400, json: { error: e.message } });
        }
      } else if (request.method() === "GET") await route.fulfill({ status: 200, json: persisted });
      else await route.fulfill({ status: 405, json: { error: "Not allowed" } });
    });
    try {
      await page.goto(
        "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?shipping-editor",
      );
      await page.getByRole("button", { name: "Pridať spôsob", exact: true }).click();
      const entry = page.getByRole("group", { name: "Spôsob dopravy 1" });
      await page.getByRole("button", { name: "Uložiť ceny dopravy", exact: true }).click();
      await page.getByRole("alert").waitFor();
      await entry.getByRole("textbox", { name: "Názov", exact: true }).fill("Test kuriér");
      await entry.getByLabel("Cena dopravy (€)", { exact: true }).fill("4,90");
      await entry.getByLabel("Doprava zdarma od (€)", { exact: true }).fill("70");
      await entry.getByRole("checkbox", { name: "Povoliť zákazníkom" }).check();
      await page.getByRole("button", { name: "Uložiť ceny dopravy", exact: true }).click();
      await page.getByRole("status").waitFor();
      assert.equal(persisted.methods[0].priceCents, 490);
      assert.equal(persisted.methods[0].freeFromCents, 7000);
      assert.equal(persisted.methods[0].enabled, true);
      assert.ok(
        (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1,
      );
      await entry.getByRole("checkbox", { name: "Povoliť zákazníkom" }).uncheck();
      await page.getByRole("button", { name: "Uložiť ceny dopravy", exact: true }).click();
      await page.getByRole("status").waitFor();
      assert.equal(persisted.methods[0].enabled, false);
      assert.equal(persisted.revision, 2);
      console.log("PASS", width, "shipping-admin-editor+persist+disable");
    } catch (error) {
      console.error(
        "Shipping editor failed at width",
        width,
        await page.locator("body").innerText(),
      );
      throw error;
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      const mutations = [];
      page.on("request", (r) => {
        if (r.method() !== "GET") mutations.push(r.url());
      });
      if (width === 390)
        await page.addInitScript(() => {
          window.createImageBitmap = async () => {
            throw Error("Native bitmap decoder unavailable");
          };
        });
      await page.route(
        "**/api/admin/eshop/printify-photo-area/test-mug?variant=5",
        async (route) => {
          assert.equal(route.request().method(), "GET");
          return route.fulfill({
            json: {
              status: "connected",
              productId: "test-mug",
              variantId: 5,
              blueprintId: 68,
              providerId: 9,
              provider: "Test dodávateľ",
              country: "CZ",
              position: "front",
              width: 2400,
              height: 1200,
            },
          });
        },
      );
      await page.goto(
        "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?photo#produkt=Printify%3Atest-mug",
      );
      const section = page.getByRole("region", { name: "Personalizácia vlastnou fotografiou" });
      await section.waitFor();
      const upload = section.getByLabel("Nahrať fotku psa");
      await upload.setInputFiles({
        name: "invalid.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from("<svg/>"),
      });
      await section.getByRole("alert").waitFor();
      const image = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 1000;
        c.height = 800;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#a4bd9e";
        ctx.fillRect(0, 0, 1000, 800);
        ctx.fillStyle = "#422c21";
        ctx.fillRect(250, 160, 230, 380);
        ctx.fillStyle = "#d2a970";
        ctx.fillRect(480, 200, 230, 340);
        return c.toDataURL("image/png").split(",")[1];
      });
      await upload.setInputFiles({
        name: "test-photo.png",
        mimeType: "image/png",
        buffer: Buffer.from(image, "base64"),
      });
      const canvas = section.getByRole("img", { name: "Živý náhľad fotografie a mena" });
      await canvas.waitFor();
      await section.getByText("Fotografia načítaná: test-photo.png").waitFor();
      const overlay = section.getByRole("img", { name: "Orientačný fotomotív" });
      await overlay.waitFor();
      const initialOverlay = await overlay.getAttribute("src");
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      await page.waitForFunction(
        (initial) =>
          document.querySelector('img[alt="Orientačný fotomotív"]')?.getAttribute("src") !==
          initial,
        initialOverlay,
      );
      const before = await canvas.evaluate((c) => c.toDataURL());
      await section.getByLabel("Priblíženie").fill("2");
      await page.waitForFunction(
        (old) =>
          document.querySelector('[aria-label="Živý náhľad fotografie a mena"]').toDataURL() !==
          old,
        before,
      );
      assert.equal(
        await page.getByRole("button", { name: "Vyberte kvalitnú fotografiu" }).isDisabled(),
        true,
      );
      const exportButton = section.getByRole("button", { name: "Stiahnuť pracovný PNG" });
      assert.equal(await exportButton.isDisabled(), true);
      assert.match(await section.innerText(), /400 × 400 px/);
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      const xBefore = Number(await section.getByLabel("Vodorovný posun").inputValue());
      await canvas.scrollIntoViewIfNeeded();
      const visibleBounds = await canvas.boundingBox();
      const start = {
        x: visibleBounds.x + visibleBounds.width / 2,
        y: visibleBounds.y + visibleBounds.height / 3,
      };
      if (width === 390) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: start.x + 45, y: start.y }],
        });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
      } else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 45, start.y, { steps: 4 });
        await page.mouse.up();
      }
      await page.waitForFunction((previous) => {
        const slider = [...document.querySelectorAll("label")].find((label) =>
          label.textContent.includes("Vodorovný posun"),
        );
        return Number(slider?.querySelector("input")?.value) < previous;
      }, xBefore);
      if (width === 390) {
        const cdp = await page.context().newCDPSession(page);
        const zoomBefore = Number(await section.getByLabel("Priblíženie").inputValue());
        const points = [
          { x: start.x - 25, y: start.y, id: 1 },
          { x: start.x + 25, y: start.y, id: 2 },
        ];
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { ...points[0], x: points[0].x - 10 },
            { ...points[1], x: points[1].x + 10 },
          ],
        });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
        await page.waitForFunction((previous) => {
          const label = [...document.querySelectorAll("label")].find((item) =>
            item.textContent.includes("Priblíženie"),
          );
          return Number(label?.querySelector("input")?.value) > previous;
        }, zoomBefore);
      }
      await section.getByLabel("Priblíženie").fill("1");
      assert.equal(await exportButton.isEnabled(), true);
      assert.match(await section.innerText(), /800 × 800 px/);
      const round = await canvas.evaluate((c) => c.toDataURL());
      await section.getByLabel("Tvar fotografie").selectOption("square");
      await page.waitForFunction(
        (old) =>
          document.querySelector('[aria-label="Živý náhľad fotografie a mena"]').toDataURL() !==
          old,
        round,
      );
      await section.getByLabel("Farba mena").selectOption("white");
      const downloadEvent = page.waitForEvent("download");
      await exportButton.click();
      const download = await downloadEvent;
      assert.equal(download.suggestedFilename(), "psipedia-pracovny-fotomotiv.png");
      const bytes = readFileSync(await download.path());
      assert.equal(bytes.readUInt32BE(16), 990);
      assert.equal(bytes.readUInt32BE(20), 1155);
      const alpha = await page.evaluate(async (base64) => {
        const image = new Image();
        image.src = "data:image/png;base64," + base64;
        await image.decode();
        const c = document.createElement("canvas");
        c.width = image.width;
        c.height = image.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(image, 0, 0);
        return [ctx.getImageData(0, 0, 1, 1).data[3], ctx.getImageData(200, 200, 1, 1).data[3]];
      }, bytes.toString("base64"));
      assert.deepEqual(alpha, [0, 255]);
      await section.getByRole("button", { name: "Overiť tlačovú plochu" }).click();
      await section.getByText("Test dodávateľ · front · 2400 × 1200 px").waitFor();
      const areaPreview = section.getByLabel("Pracovný návrh tlačovej plochy");
      await areaPreview.waitFor();
      const areaBefore = await areaPreview.evaluate((c) => c.toDataURL());
      await section.getByLabel("Umiestnenie motívu vodorovne").fill("100");
      await page.waitForFunction(
        (old) =>
          document.querySelector('[aria-label="Pracovný návrh tlačovej plochy"]').toDataURL() !==
          old,
        areaBefore,
      );
      const areaDownloadEvent = page.waitForEvent("download");
      await section.getByRole("button", { name: "Stiahnuť návrh pre vybraný variant" }).click();
      const areaDownload = await areaDownloadEvent;
      const areaBytes = readFileSync(await areaDownload.path());
      assert.equal(areaBytes.readUInt32BE(16), 2400);
      assert.equal(areaBytes.readUInt32BE(20), 1200);

      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `customer-photo-${width}.png`),
          fullPage: true,
        });
      await section.getByRole("button", { name: "Odstrániť fotku" }).click();
      assert.equal(await canvas.count(), 0);
      await upload.setInputFiles({
        name: "test-photo.png",
        mimeType: "image/png",
        buffer: Buffer.from(image, "base64"),
      });
      await canvas.waitFor();
      await page.getByRole("button", { name: "Do testovacieho košíka" }).click();
      await page.getByRole("dialog", { name: "Testovací košík" }).waitFor();
      const cartDownloadEvent = page.waitForEvent("download");
      await page.getByRole("button", { name: "Stiahnuť pracovný PNG (2400 × 1200 px)" }).click();
      const cartDownload = await cartDownloadEvent;
      const cartBytes = readFileSync(await cartDownload.path());
      assert.equal(cartBytes.readUInt32BE(16), 2400);
      assert.equal(cartBytes.readUInt32BE(20), 1200);
      const manifestEvent = page.waitForEvent("download");
      await page.getByRole("button", { name: "Stiahnuť údaje tlačového návrhu" }).click();
      const manifest = JSON.parse(readFileSync(await (await manifestEvent).path(), "utf8"));
      assert.equal(manifest.productionAllowed, false);
      assert.equal(manifest.variantKey, "id:5");
      assert.equal(manifest.printArea.width, 2400);
      assert.equal(manifest.artwork.bytes, cartBytes.length);
      const expectedHash = Buffer.from(await crypto.subtle.digest("SHA-256", cartBytes)).toString(
        "hex",
      );
      assert.equal(manifest.artwork.sha256, expectedHash);

      assert.match(
        await page.getByRole("dialog").locator("img").first().getAttribute("src"),
        /^data:image/,
      );
      await page.goto(
        "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?photo#produkt=Printify%3Atest-mug",
      );
      await page.reload();
      await section.waitFor();
      assert.equal(await canvas.count(), 0);
      if (width === 390) {
        const big = await page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = 8000;
          c.height = 4000;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#a4bd9e";
          ctx.fillRect(0, 0, 8000, 4000);
          const data = c.toDataURL("image/png");
          c.width = 0;
          c.height = 0;
          return data.split(",")[1];
        });
        await upload.setInputFiles({
          name: "large-phone-image.png",
          mimeType: "image/png",
          buffer: Buffer.from(big, "base64"),
        });
        await section.getByText(/Veľká fotografia bola bezpečne zmenšená/).waitFor();
        await section.getByRole("img", { name: "Živý náhľad fotografie a mena" }).waitFor();
      }
      assert.equal(mutations.length, 0);
      console.log("PASS customer photo preview, crop, privacy and local photo cart", width);
    } finally {
      await page.close();
    }
  }
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await page.route("**/api/admin/eshop/printful-photo-area/123?variant=5", async (route) => {
        assert.equal(route.request().method(), "GET");
        return route.fulfill({
          json: {
            status: "connected",
            supplier: "Printful",
            productId: "123",
            variantId: 5,
            catalogProductId: 162,
            printfileId: 1,
            technique: "DTG",
            provider: "Printful",
            country: null,
            position: "front",
            width: 1800,
            height: 2400,
            dpi: 150,
          },
        });
      });
      await page.goto(
        "http://127.0.0.1:5197/tests/fixtures/private-shop-ui/index.html?photo&photo-printful#produkt=Printful%3A123",
      );
      const section = page.getByRole("region", { name: "Personalizácia vlastnou fotografiou" });
      await section.waitFor();
      const png = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 1000;
        c.height = 1000;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#a4bd9e";
        ctx.fillRect(0, 0, 1000, 1000);
        return c.toDataURL("image/png").split(",")[1];
      });
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      await section.getByLabel("Nahrať fotku psa").setInputFiles({
        name: "fixture.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
      await section.getByRole("button", { name: "Overiť tlačovú plochu" }).click();
      await section.getByText("Printful · front · 1800 × 2400 px").waitFor();
      await section.getByText(/150 DPI/).waitFor();
      const download = page.waitForEvent("download");
      await section.getByRole("button", { name: "Stiahnuť návrh pre vybraný variant" }).click();
      const bytes = readFileSync(await (await download).path());
      assert.equal(bytes.readUInt32BE(16), 1800);
      assert.equal(bytes.readUInt32BE(20), 2400);
      await page.getByRole("button", { name: "Do testovacieho košíka" }).click();
      await page.getByRole("button", { name: "Stiahnuť pracovný PNG (1800 × 2400 px)" }).waitFor();
      console.log("PASS Printful template-specific photo proof and cart");
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1348, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto("http://127.0.0.1:5197/admin/eshop?dense-shop");
      await page.getByRole("heading", { name: /Darček s menom psa/ }).waitFor();
      const nav = page.locator("#shop-category-menu");
      await showShopNav(page);
      // Production stylesheet chunks can be inserted in either order. Replay
      // the generic .store a rule *after* the navigation CSS to reproduce it.
      const storeClass = await nav.evaluate((el) => el.closest("[data-routed-shop]").classList[0]);
      await page.addStyleTag({ content: `.${storeClass} a { color: inherit; }` });
      const result = await nav.evaluate((el) => {
        const rgb = (value) =>
          value
            .match(/[\d.]+/g)
            .slice(0, 3)
            .map(Number);
        const lum = (triplet) =>
          triplet.reduce((sum, channel, i) => {
            const n = channel / 255;
            return (
              sum +
              [0.2126, 0.7152, 0.0722][i] *
                (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
            );
          }, 0);
        const contrast = (a, b) =>
          (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
        const desk = innerWidth >= 1200;
        const gradient = getComputedStyle(el).backgroundImage.match(/rgba?\([^)]*\)/g) || [];
        const desktopBackgrounds = gradient.length
          ? gradient.map(rgb)
          : [rgb(getComputedStyle(el).backgroundColor)];
        const items = [...el.querySelectorAll("a,button")].filter(
          (item) => item.getClientRects().length,
        );
        return items.map((item) => {
          const foreground = rgb(getComputedStyle(item).color);
          const style = getComputedStyle(item);
          const activeBg = style.backgroundColor.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
          const backgrounds = desk
            ? desktopBackgrounds
            : [rgb(getComputedStyle(el).backgroundColor)];
          const opacity = activeBg[3] ?? 1;
          const contrastRatios = backgrounds.map((bg) =>
            contrast(
              foreground,
              bg.map((c, i) => c * (1 - opacity) + activeBg[i] * opacity),
            ),
          );
          return {
            name: item.textContent.trim(),
            color: style.color,
            ratio: Math.min(...contrastRatios),
          };
        });
      });
      assert.ok(result.length >= 17, JSON.stringify(result));
      assert.ok(
        result.every((item) => Number.isFinite(item.ratio) && item.ratio >= 4.5),
        JSON.stringify(result),
      );
      if (width >= 1200) {
        assert.ok(
          result.every((item) => item.color === "rgb(255, 255, 255)"),
          JSON.stringify(result),
        );
        const layout = await page
          .getByRole("region", { name: "Nakupujte podľa kategórie" })
          .evaluate((section) =>
            [...section.querySelectorAll('a[aria-label^="Prejsť na kategóriu"]')].map((card) => {
              const title = card.querySelector("strong");
              const count = card.querySelector("small");
              const singleLine = (node, start, end) => {
                const range = document.createRange();
                range.setStart(node, start);
                range.setEnd(node, end);
                return range.getClientRects().length === 1;
              };
              const text = title.firstChild;
              const wholeWords = [...text.textContent.matchAll(/\S+/g)].every((word) =>
                singleLine(text, word.index, word.index + word[0].length),
              );
              // Count has three React text nodes: number, space, and noun.
              const countRange = document.createRange();
              countRange.selectNodeContents(count);
              const lines = new Set(
                [...countRange.getClientRects()]
                  .filter((r) => r.width > 0)
                  .map((r) => Math.round(r.top)),
              );
              const inside = [title, count].every((el) => el.scrollWidth <= el.clientWidth + 1);
              return {
                title: title.innerText,
                count: count.innerText,
                wholeWords,
                countLines: lines.size,
                inside,
              };
            }),
          );
        assert.equal(layout.length, 15);
        assert.ok(
          layout.every((item) => item.wholeWords && item.countLines === 1 && item.inside),
          JSON.stringify(layout),
        );
      }
      await closeShopNav(page);
      if (width <= 680) {
        const categoryRegion = page.getByRole("region", { name: "Nakupujte podľa kategórie" });
        const cards = categoryRegion.getByRole("link", { name: /^Prejsť na kategóriu / });
        assert.equal(await cards.count(), 4);
        assert.ok(await categoryRegion.isVisible());
        const boxes = await cards.evaluateAll((items) =>
          items.map((item) => {
            const box = item.getBoundingClientRect();
            return { width: box.width, top: box.top, left: box.left, right: box.right };
          }),
        );
        assert.ok(boxes.every((box) => Math.abs(box.width - boxes[0].width) < 1));
        assert.equal(boxes[0].top, boxes[1].top);
        assert.equal(boxes[2].top, boxes[3].top);
        const toggle = categoryRegion.getByRole("button", { name: "Všetky kategórie (15)" });
        await toggle.click();
        assert.equal(await cards.count(), 15);
        assert.equal(
          await categoryRegion
            .getByRole("button", { name: "Zobraziť menej kategórií" })
            .getAttribute("aria-expanded"),
          "true",
        );
        assert.ok(await cards.last().isVisible());
        await categoryRegion.getByRole("button", { name: "Zobraziť menej kategórií" }).click();
        assert.equal(await cards.count(), 4);
        await cards.first().scrollIntoViewIfNeeded();
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      await page.screenshot({
        path: resolve(evidence, `shop-dense-navigation-${width}.png`),
        fullPage: true,
      });
      console.log("PASS dense shop navigation contrast and category labels", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto("http://127.0.0.1:5197/admin/eshop");
      await page.getByRole("heading", { name: /Darček s menom psa/ }).waitFor();
      const collection = page.getByRole("region", { name: "Vybrané darčeky" });
      assert.equal(await collection.getByRole("link", { name: /Objaviť kolekciu/ }).count(), 1);
      const heroImageLoaded = await collection.evaluate(async (element) => {
        const image = new Image();
        const art = element.querySelector("[aria-hidden='true']");
        const background = Array.from(element.querySelectorAll("div"))
          .map((node) => getComputedStyle(node).backgroundImage)
          .find((value) => value.includes("hero-labrador"));
        if (!background || !art) return false;
        image.src = background.match(/url\(["']?(.*?)["']?\)/)?.[1] ?? "";
        await image.decode();
        return image.naturalWidth > 0;
      });
      assert.equal(heroImageLoaded, true, "existing Psipedia editorial photograph loads");
      const art = await collection.locator('div[aria-hidden="true"]').evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const hero = node.parentElement.getBoundingClientRect();
        return {
          radius: getComputedStyle(node).borderRadius,
          ratio: rect.width / hero.width,
          height: hero.height,
        };
      });
      assert.equal(art.radius, "0px", "no oval cutout");
      if (width <= 680) {
        assert.ok(art.ratio >= 0.98 && art.height <= 260, JSON.stringify(art));
        await showShopNav(page);
        const links = page.getByRole("navigation", { name: "Hlavná navigácia obchodu" });
        assert.ok(
          await links.evaluate((nav) => {
            const box = nav.getBoundingClientRect();
            return Array.from(nav.querySelectorAll("a,button")).every((link) => {
              const rect = link.getBoundingClientRect();
              return rect.left >= box.left && rect.right <= box.right + 1;
            });
          }),
          "all category links fit on mobile, no clipped items",
        );
        await closeShopNav(page);
      }
      for (const [label, expected] of [
        ["Testovacie tričko", "/admin/eshop/produkt/printify/test-shirt"],
        ["Testovací hrnček", "/admin/eshop/produkt/printify/test-mug"],
      ]) {
        const card = page.getByRole("link", { name: "Zobraziť produkt " + label });
        assert.equal(await card.getAttribute("href"), expected);
        await card.locator("img").evaluate((image) => image.decode());
        assert.ok(await card.locator("img").evaluate((image) => image.naturalWidth > 0));
        assert.equal(
          await page.getByRole("link", { name: "Detail produktu " + label }).getAttribute("href"),
          expected,
        );
      }
      const cardTitle = page.getByRole("heading", { name: "Testovacie tričko", level: 3 });
      const typography = await cardTitle.evaluate((title) => ({
        size: parseFloat(getComputedStyle(title).fontSize),
        padding: parseFloat(getComputedStyle(title.parentElement).paddingLeft),
        inside:
          title.getBoundingClientRect().right <=
          title.closest("article").getBoundingClientRect().right,
      }));
      assert.ok(typography.padding >= 12 && typography.inside, JSON.stringify(typography));
      if (width <= 680) {
        assert.ok(typography.size <= 13.5);
        const quickNav = page.getByRole("navigation", { name: "Mobilná navigácia obchodu" });
        assert.ok(await quickNav.isVisible());
        assert.equal(await quickNav.getByRole("button", { name: "Otvoriť košík" }).count(), 1);
      }
      const heroBox = await collection.boundingBox();
      assert.ok(heroBox && heroBox.height <= (width >= 681 ? 365 : 240), JSON.stringify(heroBox));
      const categories = page.getByRole("region", { name: "Nakupujte podľa kategórie" });
      const benefits = page.getByRole("region", { name: "Čo môžete prispôsobiť" });
      if (width <= 680) {
        assert.ok(
          await categories.isVisible(),
          "home category cards must remain visible on mobile",
        );
        const categoryLink = categories.getByRole("link", { name: "Prejsť na kategóriu Hrnčeky" });
        assert.ok(await categoryLink.isVisible());
        assert.ok(
          (await categories.boundingBox()).y <
            (await page.getByRole("heading", { name: "Darčeky na mieru", level: 2 }).boundingBox())
              .y,
        );
        assert.ok(await page.getByRole("button", { name: "Otvoriť menu" }).isVisible());
        await showShopNav(page);
        assert.ok(await page.getByRole("link", { name: "Nakupovať Tričká" }).isVisible());
        await closeShopNav(page);
        assert.equal(await page.locator('[aria-label="Kategórie produktov"]').count(), 0);
      } else {
        assert.ok((await categories.boundingBox()).y < (await benefits.boundingBox()).y);
      }
      assert.ok(
        (await page.getByRole("heading", { name: "Darčeky na mieru", level: 2 }).boundingBox()).y <
          (await benefits.boundingBox()).y,
      );
      const nav = page.getByRole("navigation", { name: "Hlavná navigácia obchodu" });
      await showShopNav(page);
      assert.equal(
        await nav.getByRole("link", { name: "Úvod", exact: true }).getAttribute("aria-current"),
        "page",
      );
      await closeShopNav(page);
      const cartLink = page.getByRole("link", { name: "Košík 0" });
      assert.equal(await cartLink.evaluate((el) => getComputedStyle(el).color), "rgb(23, 77, 58)");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `premium-home-${width}.png`),
          fullPage: true,
        });
      await page.getByRole("link", { name: /Objaviť kolekciu/ }).click();
      const title = page.getByRole("heading", { name: "Darčeky na mieru", level: 1 });
      await title.waitFor();
      await showShopNav(page);
      assert.equal(
        await nav.getByRole("link", { name: "Úvod", exact: true }).getAttribute("aria-current"),
        null,
      );
      await closeShopNav(page);
      assert.ok(
        await title.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize) >= 24),
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `premium-catalog-${width}.png`),
          fullPage: true,
        });
      await showShopNav(page);
      await page.getByRole("link", { name: "Nakupovať Hrnčeky" }).click();

      await page.getByRole("heading", { name: "Hrnčeky", level: 1 }).waitFor();
      assert.equal(await page.locator("main article").count(), 1);
      await page.getByRole("link", { name: "Zobraziť produkt Testovací hrnček" }).click();
      await page.getByRole("heading", { name: "Testovací hrnček", level: 1 }).waitFor();
      assert.match(page.url(), /\/admin\/eshop\/produkt\/printify\/test-mug$/);
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `premium-product-${width}.png`),
          fullPage: true,
        });
      await page.reload();
      await page.getByRole("heading", { name: "Testovací hrnček", level: 1 }).waitFor();
      await page.goBack();
      await page.getByRole("heading", { name: "Hrnčeky", level: 1 }).waitFor();
      await showShopNav(page);
      await page.getByRole("link", { name: "Nakupovať Tričká" }).click();
      await page.getByRole("heading", { name: "Tričká", level: 1 }).waitFor();
      await page.getByRole("link", { name: "Zobraziť produkt Testovacie tričko" }).click();
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      await page.getByRole("button", { name: "Do testovacieho košíka" }).click();
      await page.getByRole("region", { name: "Testovací košík" }).waitFor();
      assert.match(page.url(), /\/kosik$/);
      await page.getByRole("button", { name: "Pokračovať k pokladni" }).click();
      await page.getByRole("heading", { name: "Pokladňa bez registrácie" }).waitFor();
      assert.match(page.url(), /\/pokladna$/);
      await page.goBack();
      await page.getByRole("heading", { name: "Obsah košíka" }).waitFor();
      assert.equal(await page.getByRole("dialog", { name: "Testovací košík" }).count(), 0);
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `shop-route-cart-${width}.png`),
          fullPage: true,
        });
      if (width === 390) {
        await page.getByRole("button", { name: "Pokračovať k pokladni" }).click();
        await page.getByRole("button", { name: "Vyplniť testovacie údaje" }).click();
        const choices = page.getByRole("radio");
        if (await choices.count()) await choices.first().check();
        await page.getByRole("checkbox", { name: /Potvrdzujem, že používam/ }).check();
        await page.getByRole("button", { name: "Skontrolovať testovacie údaje" }).click();
        await page.getByRole("radio", { name: /Karta/ }).check();
        await page.getByRole("button", { name: "Objednať · bez platby" }).click();
        await page.getByRole("heading", { name: "Simulácia dokončená" }).waitFor();
        await page.screenshot({
          path: resolve(evidence, "admin-confirmation-390.png"),
          fullPage: true,
        });
        await page.goBack();
        await page.getByText("Košík je zatiaľ prázdny.").waitFor();
      }
      if (width <= 620) await page.getByRole("button", { name: "Konto", exact: true }).click();
      else await page.getByRole("link", { name: "Môj účet", exact: true }).click();
      await page.getByRole("region", { name: "Môj účet" }).waitFor();
      assert.match(page.url(), /\/ucet$/);
      await page.reload();
      await page.getByRole("region", { name: "Môj účet" }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      await page.goto("http://127.0.0.1:5197/admin/eshop/produkt/printify/neexistuje");
      await page.getByRole("heading", { name: "Stránka sa nenašla" }).waitFor();
      console.log("PASS private storefront real URL routes", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const calls = new Set();
    let active = 0,
      peak = 0;
    try {
      await page.route("**/api/admin/eshop/printify-mockups/**", async (route) => {
        const id = new URL(route.request().url()).pathname.split("/").at(-1);
        assert.equal(calls.has(id), false, "deduplicated photo fetch");
        calls.add(id);
        active++;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 30));
        await route.fulfill({
          json: {
            status: "connected",
            images: [
              {
                src: "https://images.printify.com/mockup/" + id + "/1/111/front.jpg",
                variantIds: [1, 2],
                isDefault: true,
                position: "front",
              },
              {
                src: "https://images.printify.com/mockup/" + id + "/4/111/back.jpg",
                variantIds: [4],
                isDefault: false,
                position: "back",
              },
            ],
          },
        });
        active--;
      });
      await page.route("https://images.printify.com/mockup/**", (route) =>
        route.fulfill({
          path: resolve(root, "tests/fixtures/private-shop-ui/black.svg"),
          contentType: "image/svg+xml",
        }),
      );
      await page.goto("http://127.0.0.1:5197/admin/eshop?large-shop");
      const cards = page
        .locator("article")
        .filter({ has: page.getByRole("heading", { name: /Testovací veľký produkt/ }) });
      assert.equal(await cards.count(), 48);
      await page.getByText("Zobrazených 48 z 101 produktov").waitFor();
      const first = cards.first();
      await first.scrollIntoViewIfNeeded();
      await first.locator("img").waitFor();
      await first.locator("img").evaluate((img) => img.decode());
      assert.ok(await first.locator("img").evaluate((img) => img.naturalWidth > 0));
      assert.ok(calls.size < 20, "only nearby products load");
      const more = page.getByRole("button", { name: /Zobraziť ďalšie produkty/ });
      await more.click();
      assert.equal(await cards.count(), 96);
      await more.click();
      assert.equal(await cards.count(), 101);
      assert.equal(await more.count(), 0);
      const last = cards.last();
      await last.scrollIntoViewIfNeeded();
      await last.locator("img").waitFor();
      await last.locator("img").evaluate((img) => img.decode());
      assert.ok(await last.locator("img").evaluate((img) => img.naturalWidth > 0));
      assert.ok(calls.has((101).toString(16).padStart(24, "0")));
      assert.ok(calls.size < 40, "scrolling to last card does not prefetch entire catalog");
      assert.ok(peak <= 4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      await last.getByRole("link", { name: /Zobraziť produkt/ }).click();
      await page.getByRole("group", { name: "Fotografie produktu" }).waitFor();
      await page.getByLabel("Meno psa", { exact: true }).fill("Neo");
      assert.equal(await page.getByLabel("Meno psa", { exact: true }).inputValue(), "Neo");
      await page.getByRole("button", { name: "Späť k produktom" }).click();
      assert.equal(await cards.count(), 101);
      await page.waitForFunction(() => window.scrollY > 1000);
      await page.getByRole("searchbox").fill("Testovací veľký produkt 101");
      assert.equal(await cards.count(), 1);
      await page.getByRole("searchbox").fill("");
      const photoFilter = page.getByRole("checkbox", {
        name: "Len produkty s vlastnou fotkou psa",
      });
      await photoFilter.check();
      assert.equal(await cards.count(), 2);
      await page.getByRole("combobox", { name: /Plemeno/i }).selectOption("Labradorský retriever");
      assert.equal(await cards.count(), 1);
      await cards
        .first()
        .getByRole("link", { name: /Zobraziť produkt/ })
        .click();
      await page.getByLabel("Nahrať fotku psa").waitFor();
      await page.getByRole("button", { name: "Späť k produktom" }).click();
      assert.equal(await photoFilter.isChecked(), true);
      assert.equal(await cards.count(), 1);
      await page.getByRole("button", { name: "Zrušiť filtre" }).click();
      assert.equal(await photoFilter.isChecked(), false);
      assert.ok((await cards.count()) >= 48);
      console.log(
        "PASS private 101-product viewport lazy photos, progressive rendering and photo filter",
        width,
        calls.size,
        peak,
      );
    } finally {
      await page.close();
    }
  }
  // A share-link customer can browse all products, including those outside the first batch.
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.route("**/api/shop-share-preview", (route) =>
        route.fulfill({
          json: {
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
            products: Array.from({ length: 101 }, (_, i) => ({
              id: String(i + 1),
              title: "Testovací zdieľaný produkt " + (i + 1),
              description: "",
              category: "Tričká",
              priceCents: 2490,
              images: [],
              variants: ["M"],
              variantImageIndexes: [[]],
              sizeGuide: "",
              photoPersonalization: i >= 99,
              breedNames: i === 100 ? ["Labradorský retriever"] : [],
            })),
          },
        }),
      );
      await page.goto("http://127.0.0.1:5197/autorizacia/eshop#" + "x".repeat(43));
      const cards = page.getByRole("button", { name: /^Zobraziť Testovací zdieľaný produkt/ });
      await page.getByText("Zobrazených 48 z 101 produktov").waitFor();
      assert.equal(await cards.count(), 48);
      const more = page.getByRole("button", { name: /Zobraziť ďalšie produkty/ });
      await more.click();
      assert.equal(await cards.count(), 96);
      await more.click();
      assert.equal(await cards.count(), 101);
      await cards.last().click();
      await page.getByRole("button", { name: /Späť na kolekciu/ }).click();
      assert.equal(await cards.count(), 101);
      await page.waitForFunction(() => window.scrollY > 1000);
      await page.getByRole("combobox", { name: /Plemeno/i }).selectOption("Labradorský retriever");
      assert.equal(await cards.count(), 1);
      assert.match(await cards.first().getAttribute("aria-label"), /101$/);
      await page.getByRole("combobox", { name: /Plemeno/i }).selectOption("");
      const photoFilter = page.getByRole("checkbox", {
        name: "Len produkty s vlastnou fotkou psa",
      });
      await photoFilter.check();
      assert.equal(await cards.count(), 2);
      await page.getByRole("combobox", { name: /Plemeno/i }).selectOption("Labradorský retriever");
      assert.equal(await cards.count(), 1);
      await cards.first().click();
      await page.getByLabel("Nahrať fotku psa").waitFor();
      await page.getByRole("button", { name: /Späť na kolekciu/ }).click();
      assert.equal(await photoFilter.isChecked(), true);
      assert.equal(await cards.count(), 1);
      await page.getByRole("button", { name: "Zrušiť filtre" }).click();
      assert.equal(await photoFilter.isChecked(), false);
      assert.ok((await cards.count()) >= 48);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      console.log("PASS shared 101-product progressive rendering and full-catalog filter", width);
    } finally {
      await page.close();
    }
  }
  // Filter state must survive the round trip from a product detail.
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto("http://127.0.0.1:5197/obchod?many=1");
      const search = page.getByRole("searchbox");
      const breed = page.getByRole("combobox", { name: /Plemeno/i });
      const more = page.getByRole("button", { name: /Zobraziť ďalšie produkty/i });
      const cards = page.getByRole("link", { name: /Vychádzka|Testovacie tričko/ });
      await more.waitFor();
      await search.fill("vlciak");
      await breed.selectOption("Nemecký ovčiak");
      await page.getByRole("combobox", { name: /Kategória/i }).selectOption("Tričká");
      await page.getByRole("combobox", { name: /Cena/i }).selectOption("20-az-30");
      await page.getByRole("combobox", { name: /Veľkosť/i }).selectOption("M");
      await page.getByRole("combobox", { name: /Zoradiť/i }).selectOption("nazov");
      assert.equal(await cards.count(), 24);
      const controls = page.getByRole("search", { name: "Filtrovanie produktov" });
      assert.equal(
        await controls
          .locator('[aria-controls="zoznam-produktov"][aria-describedby="pocet-vysledkov"]')
          .count(),
        6,
      );
      await more.press("Enter");
      assert.equal(await cards.count(), 48);
      await page.waitForFunction(
        () =>
          document.activeElement === document.querySelector("#zoznam-produktov li:nth-child(25) a"),
      );
      const saved = page.url();
      assert.equal(new URL(saved).searchParams.get("strany"), "2");
      await page.getByRole("link", { name: /Testovacie tričko/ }).click();
      await page.getByRole("heading", { name: "Testovacie tričko" }).waitFor();
      await page.goBack();
      await page.getByText(/Zobrazených 48 z 301/).waitFor();
      assert.equal(page.url(), saved);
      assert.equal(await search.inputValue(), "vlciak");
      assert.equal(await breed.inputValue(), "Nemecký ovčiak");
      assert.equal(await cards.count(), 48);
      await page.reload();
      await page.getByText(/Zobrazených 48 z 301/).waitFor();
      await breed.selectOption("Labradorský retriever");
      assert.equal(await cards.count(), 1);
      assert.ok(!new URL(page.url()).searchParams.has("strany"));
      await search.fill("labrador");
      assert.match(
        await page.getByRole("combobox", { name: /Cena/i }).locator("option:checked").innerText(),
        /\(1\)/,
      );
      assert.match(
        await page
          .getByRole("combobox", { name: /Veľkosť/i })
          .locator("option:checked")
          .innerText(),
        /\(1\)/,
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({
        path: resolve(evidence, "catalog-breeds-" + width + ".png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: /Odstrániť filter veľkosti M/ }).press("Enter");
      assert.ok(!new URL(page.url()).searchParams.has("velkost"));
      assert.equal(await breed.inputValue(), "Labradorský retriever");
      await search.fill("neexistujucemeno");
      await page
        .locator("#zoznam-produktov")
        .getByText(/Pre zadané kritériá/)
        .waitFor();
      await page.getByRole("button", { name: "Zrušiť filter", exact: true }).click();
      assert.equal(await cards.count(), 23);
      assert.equal(new URL(page.url()).search, "?many=1");
      console.log("PASS catalog filters and back", width);
    } finally {
      await page.close();
    }
  }
  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      const writes = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") writes.push(request.url());
      });
      await page.goto("http://127.0.0.1:5197/obchod");
      await page.getByRole("heading", { name: "Obchod Psipedia.sk" }).waitFor();
      const hero = page.getByRole("region", { name: "Obchod Psipedia.sk" });
      await hero.getByText("Predaj zatiaľ nie je spustený.", { exact: false }).waitFor();
      const heroProduct = hero.getByRole("link", { name: "Testovací hrnček", exact: true });
      assert.equal(await heroProduct.getAttribute("href"), `/obchod/printify-${"b".repeat(24)}`);
      await heroProduct.locator("img").evaluate((image) => image.decode());
      assert.ok(await heroProduct.locator("img").evaluate((image) => image.naturalWidth > 0));
      const editorial = await hero.locator('div[aria-hidden="true"]').evaluate((node) => ({
        radius: getComputedStyle(node).borderRadius,
        border: getComputedStyle(node).borderLeftWidth,
      }));
      assert.deepEqual(editorial, { radius: "0px", border: "0px" });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      if (width === 390) {
        assert.ok(await hero.evaluate((element) => element.getBoundingClientRect().height <= 460));
      }
      const cardPhoto = page.getByRole("link", { name: /Testovacie tričko/ }).locator("img");
      assert.ok(
        await cardPhoto.evaluate((image) => {
          const { width, height } = image.getBoundingClientRect();
          return width > 0 && Math.abs(width - height) < 2;
        }),
      );
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `gated-public-catalog-${width}.png`),
          fullPage: true,
        });
      await page.getByRole("link", { name: "Tričká", exact: true }).click();
      await page.getByRole("heading", { name: "Tričká", level: 1 }).waitFor();
      assert.match(page.url(), /\/kategoria\/tricka$/);
      await page.getByRole("link", { name: /Testovacie tričko/ }).click();
      await page.getByRole("heading", { name: "Testovacie tričko" }).waitFor();
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `gated-public-product-${width}.png`),
          fullPage: true,
        });
      await page.getByLabel("Meno na produkte (nepovinné)").fill("Rex");
      await page.getByRole("button", { name: "Pridať do košíka" }).click();
      await page.getByRole("link", { name: "Pozrieť košík" }).click();
      await page.getByText("Meno: Rex").waitFor();
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `gated-public-cart-${width}.png`),
          fullPage: true,
        });
      await page.getByRole("link", { name: "Pokračovať do pokladne" }).click();
      await page.getByRole("button", { name: "Skontrolovať údaje" }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
      assert.equal(writes.length, 0);
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `gated-public-checkout-${width}.png`),
          fullPage: true,
        });
      const quotes = [];
      await page.route("**/api/obchod/checkout-quote", async (route) => {
        const payload = route.request().postDataJSON();
        quotes.push(payload);
        const line = payload.items[0];
        await route.fulfill({
          json: {
            quote: {
              currency: "EUR",
              lines: [{ ...line, unitPriceCents: 2490, lineTotalCents: 2490 }],
              couponCode: null,
              subtotalCents: 2490,
              discountCents: 0,
              shippingCents: 490,
              totalCents: quotes.length === 1 ? 2981 : 2980,
            },
          },
        });
      });
      for (const [field, value] of Object.entries({
        contactName: "Test Tester",
        email: "test@example.com",
        phone: "0900123456",
        street: "Testovacia 1",
        city: "Nitra",
        postalCode: "94901",
        note: "Never send",
      }))
        await page.locator("#checkout-" + field).fill(value);
      await page.getByRole("radio", { name: /Testovací kuriér SK/ }).check();
      const verify = page.getByRole("button", { name: "Skontrolovať údaje" });
      await verify.click();
      await page.locator("#checkout-terms-error").waitFor();
      assert.equal(writes.length, 0);
      await page.getByRole("checkbox", { name: /Súhlasím s obchodnými/ }).check();
      await verify.click();
      await page.getByText(/Cenu sa nepodarilo potvrdiť/).waitFor();
      await verify.click();
      await page.getByText(/Cena je overená/).waitFor();
      assert.equal(quotes.length, 2);
      for (const body of quotes)
        assert.deepEqual(body, {
          items: [
            { slug: "printify-" + "a".repeat(24), variant: body.items[0].variant, quantity: 1 },
          ],
          country: "SK",
          shippingMethodId: "sk-courier",
          couponCode: "",
        });
      await page.locator("#checkout-city").fill("Trnava");
      assert.equal(await page.getByText(/Cena je overená/).count(), 0);
      await page
        .getByRole("navigation", { name: "Navigácia skúšobného obchodu" })
        .getByRole("link", { name: "Moje konto", exact: true })
        .click();
      await page.getByRole("heading", { name: "Moje konto", level: 1 }).waitFor();
      await page.getByRole("heading", { name: "Prihlásenie a registrácia" }).waitFor();
      assert.deepEqual(writes, Array(2).fill("http://127.0.0.1:5197/api/obchod/checkout-quote"));
      if (width !== 320)
        await page.screenshot({
          path: resolve(evidence, `gated-public-account-${width}.png`),
          fullPage: true,
        });
    } finally {
      await page.close();
    }
  }
} finally {
  if (browser) await browser.close();
  await server.close();
}
