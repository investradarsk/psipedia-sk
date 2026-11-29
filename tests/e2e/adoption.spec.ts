import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { getReviewedAdoptionManifest } from "../fixtures/adoption-sql-migration-fixture.mjs";

const migrationManifest = getReviewedAdoptionManifest();

test.beforeEach(async ({ page }) => {
  // The catalogue journeys intentionally test adoption, not undecided cookies.
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

const catalogPath = "/pomoc-psom/adopcia";
const rexPath = `${catalogPath}/e2e-adoption-rex-active`;
const nonPublicCanonicalPaths = [
  "e2e-adoption-draft-private",
  "e2e-adoption-adopted-private",
  "e2e-adoption-archived-private",
];
const privateNames = ["E2E Draft Private", "E2E Adopted Private", "E2E Archived Private"];

async function expectNoCriticalAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  const critical = result.violations.filter((violation) => violation.impact === "critical");
  expect(critical, JSON.stringify(critical, null, 2)).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport + 1);
}


test("adoption editor keeps unsaved input on cancelled navigation and discards only on confirmation", async ({ page }) => {
  const response = await page.goto("/admin/adopcie/novy", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const form = page.locator("form.admin-event-editor");
  await expect(form).toHaveAttribute("data-hydrated", "true");

  const name = form.locator("#adoption-name");
  await name.fill("Rozpracovaný adopčný profil");
  const footer = form.locator("[data-admin-editor-footer]");
  await expect(footer).toHaveAttribute("data-editor-work-state", "dirty");
  await expect(footer.getByRole("status")).toHaveText("Neuložené zmeny");
  const writes: string[] = [];
  page.on("request", request => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
        request.url().includes("/api/admin/adoptions")) writes.push(request.url());
  });

  await form.getByRole("link", { name: "Zrušiť", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Neuložené zmeny" });
  await expect(dialog).toBeVisible();
  const stay = dialog.getByRole("button", { name: "Pokračovať v úpravách" });
  await expect(stay).toBeFocused();
  await stay.click();
  await expect(name).toHaveValue("Rozpracovaný adopčný profil");
  await expect(page).toHaveURL(/\/admin\/adopcie\/novy$/);

  await form.getByRole("link", { name: "Zrušiť", exact: true }).click();
  await dialog.getByRole("button", { name: "Zahodiť zmeny a zavrieť" }).click();
  await expect(page).toHaveURL(/\/admin\/adopcie$/);
  expect(writes).toEqual([]);
});

for (const width of [1440, 390, 320]) {
  test(`adoption editor preserves FormData and controls when navigating mounted panels at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/admin/adopcie/novy", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const form = page.locator("form.admin-event-editor");
    await expect(form).toHaveAttribute("data-hydrated", "true");
    const nav = form.getByRole("navigation", { name: "Sekcie editora adopcií" });
    await expect(nav.locator("select option")).toHaveCount(8);
    const name = form.locator("#adoption-name");
    await name.fill("Rozpracovaný profil Ben");
    const writes: string[] = [];
    page.on("request", request => {
      if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
          request.url().includes("/api/admin/adoptions")) writes.push(request.url());
    });
    const activate = async (id: string, label: string) => {
      const select = nav.getByRole("combobox");
      if (await select.isVisible()) await select.selectOption(id);
      else await nav.getByRole("button", { name: label, exact: true }).click();
      await expect(form.locator("#" + id)).toBeVisible();
      await expect(form.locator("#" + id)).toBeFocused();
    };
    await activate("adoption-dog", "Plemeno a profil");
    await form.locator("#adoption-breed-name").fill("Kríženec labradora");
    await activate("adoption-location", "Lokalita");
    await form.locator("#adoption-city").fill("Nitra");
    await activate("adoption-personality", "Povaha a kompatibilita");
    await form.locator("#adoption-temperament").fill("Pokojný a spoločenský");
    await activate("adoption-medical", "Zdravie");
    await expect(form.locator("#adoption-health")).toBeVisible();
    await activate("adoption-contact", "Organizácia a kontakt");
    await form.locator("#adoption-email").fill("utulok@example.sk");
    await activate("adoption-media", "Fotografie");
    await expect(form.locator("#adoption-main-image")).toBeVisible();
    await activate("adoption-verification", "Stav a overenie");
    await expect(form.locator("#adoption-verified")).toBeVisible();
    await activate("adoption-location", "Lokalita");
    await expect(form.locator("#adoption-city")).toHaveValue("Nitra");
    await activate("adoption-contact", "Organizácia a kontakt");
    await expect(form.locator("#adoption-email")).toHaveValue("utulok@example.sk");
    await activate("adoption-dog", "Plemeno a profil");
    await expect(form.locator("#adoption-breed-name")).toHaveValue("Kríženec labradora");
    await activate("adoption-basics", "Základné údaje");
    await expect(name).toHaveValue("Rozpracovaný profil Ben");
    const serialized = await form.evaluate(el => Object.fromEntries(new FormData(el as HTMLFormElement)));
    expect(serialized.city).toBe("Nitra");
    expect(serialized.breedName).toBe("Kríženec labradora");
    expect(serialized.contactEmail).toBe("utulok@example.sk");
    expect(writes).toEqual([]);
    await expectNoHorizontalOverflow(page);
  });
}

test("seeded adoption catalogue, filters and detail stay public-safe and accessible", async ({ page }) => {
  const response = await page.goto(catalogPath, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Psy na adopciu" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Rex", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Luna", exact: true })).toBeVisible();
  for (const name of privateNames) await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  await expectNoCriticalAxeViolations(page);
  await expectNoHorizontalOverflow(page);

  const heroSearch = page.locator('[data-unified-hero-portal-search] [data-public-search-form="adoptions"]');
  await expect(heroSearch).toHaveCount(1);
  await heroSearch.getByRole("textbox", { name: "Hľadať psa na adopciu" }).fill("E2E Rex");
  await heroSearch.getByRole("button", { name: "Hľadať", exact: true }).click();
  await expect(page).toHaveURL(/q=E2E(?:\+|%20)Rex/);
  await expect(page.getByRole("link", { name: "E2E Rex", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Luna", exact: true })).toHaveCount(0);

  await page.goto(`${catalogPath}?stav=RESERVED`, { waitUntil: "domcontentloaded" });
  await expect(page.getByLabel("Stav", { exact: true })).toHaveValue("RESERVED");
  await expect(page.getByRole("link", { name: "E2E Luna", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Rex", exact: true })).toHaveCount(0);

  await page.goto(catalogPath, { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "E2E Rex", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${rexPath}$`));
  await expect(page.getByRole("heading", { level: 1, name: "E2E Rex" })).toBeVisible();
  await expect(page.getByText("Na adopciu", { exact: true })).toBeVisible();
  await expect(page.getByText("Labradorský retriever", { exact: true })).toBeVisible();
  await expect(page.getByText(/E2E útulok Nitra/)).toBeVisible();
  await expectNoCriticalAxeViolations(page);
  await expectNoHorizontalOverflow(page);
});

test("non-public canonical lifecycle never falls back to matching published legacy adoption", async ({ page }) => {
  for (const slug of nonPublicCanonicalPaths) {
    const response = await page.goto(`${catalogPath}/${slug}`, { waitUntil: "domcontentloaded" });
    expect(response?.status(), slug).toBe(404);
    await expect(page.locator('[data-adoption-source="canonical"]')).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
});

test("missing canonical adoption never falls back to an existing published legacy adoption", async ({ page }) => {
  const response = await page.goto(`${catalogPath}/e2e-adopcia`, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "E2E adopcia psa" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test("all 36 activated migration profiles resolve to canonical detail", async ({ request }) => {
  expect(migrationManifest.ready).toHaveLength(36);
  for (const dog of migrationManifest.ready) {
    // SQLite exposes generic SQL value types; validate the expected text
    // columns before passing them to Playwright's string-only assertions.
    if (typeof dog.slug !== "string" || typeof dog.dogName !== "string") {
      throw new Error("Invalid immutable SQL adoption fixture");
    }
    const response = await request.get(`${catalogPath}/${dog.slug}`);
    expect(response.status(), dog.slug).toBe(200);
    const html = await response.text();
    expect(html, dog.slug).toContain('data-adoption-source="canonical"');
    expect(html, dog.slug).toContain(dog.dogName);
  }
});

test("adoption administration uses readable cards rather than a wide table on iPhone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile layout regression");
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/admin/adopcie", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const cards = page.locator('section[aria-label="Zoznam adopcií – mobilné karty"]');
  const table = page.locator('div[aria-label="Zoznam adopcií – tabuľka"]');
  await expect(cards).toBeVisible();
  await expect(table).toBeHidden();
  await expect(page.locator('nav[aria-label="Globálne počty adopcií"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const firstCard = cards.locator("article").first();
  if (await firstCard.count()) {
    await expect(firstCard.getByRole("link", { name: /Upraviť/ })).toBeVisible();
    await expect(firstCard).toContainText("Organizácia");
    await expect(firstCard).toContainText("Lokalita");
  }
});

