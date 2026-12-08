import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const legacyShelterPath = "/pomoc-psom/utulky/e2e-organizacia";
const canonicalShelterPath = "/organizacie/e2e-organizacia";

const cases = [
  { path: "/pomoc-psom/docasna-opatera/e2e-docasna-opatera", title: "Max", facts: "Organizácia" },
  { path: "/pomoc-psom/zbierky/e2e-zbierka", title: "E2E finančná výzva", facts: "Odkaz na zbierku" },
  { path: "/pomoc-psom/dobrovolnictvo/e2e-dobrovolnictvo", title: "E2E dobrovoľnícka výzva", facts: "Organizácia" },
] as const;

for (const entry of cases) {
  test(`${entry.path}: preserves public Help content, layout and accessibility`, async ({ page }) => {
    const response = await page.goto(entry.path, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const main = page.locator("main#obsah");
    await expect(main.getByRole("heading", { level: 1, name: entry.title })).toBeVisible();
    await expect(main.locator("article")).toBeVisible();
    await expect(main.getByRole("complementary", { name: "Praktické informácie" })).toBeVisible();
    await expect(main.locator("dt", { hasText: entry.facts })).toHaveCount(1);
    await expect(main.getByRole("heading", { name: "Pomáhajte bezpečne" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([]);
  });
}

test("legacy shelter detail redirects to canonical organization without a legacy help_cases row", async ({ page }) => {
  const response = await page.goto(legacyShelterPath, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe(canonicalShelterPath);

  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { level: 1, name: "E2E pomocná organizácia" })).toBeVisible();
  await expect(main.getByText("Canonical profil pre ORG-6C E2E.", { exact: true })).toBeVisible();
  await expect(main.getByText("Overenie profilu organizácie.", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("heading", { name: "Základné informácie" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Kontakty" })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([]);
});

test("contact actions remain operable; absent contact data omits placeholder text", async ({ page }) => {
  await page.goto(legacyShelterPath);
  expect(new URL(page.url()).pathname).toBe(canonicalShelterPath);
  await expect(page.getByRole("link", { name: "+421 900 123 456" })).toHaveAttribute("href", "tel:+421900123456");
  await expect(page.getByRole("link", { name: "help-e2e@example.invalid" })).toHaveAttribute("href", "mailto:help-e2e@example.invalid");
  await expect(page.locator("[data-public-contact-panel]").getByRole("link", { name: "Otvoriť web", exact: true })).toHaveAttribute("href", "https://example.org/");
  await expect(page.getByText(/Dobrovoľníctvo: venčenie/)).toBeVisible();

  await page.goto(cases[0].path);
  await expect(page.locator("[data-public-contact-empty]")).toHaveCount(0);
  await expect(page.getByText("Priamy kontakt zatiaľ nie je uvedený.", { exact: true })).toHaveCount(0);
  await expect(page.locator("dt", { hasText: "Vek" })).toHaveCount(0);
  await expect(page.getByText("Nezistené", { exact: true })).toHaveCount(0);

  await page.goto(cases[1].path);
  await expect(page.getByRole("heading", { name: "Stav zbierky" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Priebeh zbierky" })).toHaveAttribute("aria-valuenow", "35");
  await expect(page.getByRole("link", { name: /Podporiť/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Prečo odkaz nemusí byť dostupný" })).toBeVisible();
});

test("Admin Help keeps bulk selection page-scoped and publishes only the current view without writing local D1", async ({ page }) => {
  await page.goto("/admin/pomoc?q=E2E+bulk&status=draft", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  // AdminHelpDashboard now renders the shared AdminRecordTable instead of
  // legacy .admin-help-row elements. Scope row assertions to the Help table.
  const table = page.getByRole("region", { name: "Prípady Pomoci psom – tabuľka" });
  const rows = table.locator('[data-testid="admin-record-row"]');
  await expect(rows).toHaveCount(50);
  await expect(page.locator(".admin-help-results")).toContainText("Nájdené: 65");

  const rowChecks = rows.locator("[data-help-row-select]");
  await rowChecks.nth(0).check();
  await expect(page.getByText("Označené: 1", { exact: true })).toBeVisible();
  await rowChecks.nth(1).check();
  await expect(page.getByText("Označené: 2", { exact: true })).toBeVisible();
  await rowChecks.nth(1).uncheck();
  await expect(page.getByText("Označené: 1", { exact: true })).toBeVisible();

  const selectPage = page.getByLabel("Označiť všetky na tejto strane", { exact: true });
  await selectPage.check();
  await expect(page.getByText("Označené: 50", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Označiť všetkých .* výsledkov filtra/ })).toHaveCount(0);
  await expect(page.getByText("Výber patrí iba aktuálnej filtrovanej strane.", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Ďalšia →", exact: true }).click();
  await expect(rows).toHaveCount(15);
  await expect(page.getByText("Označené: 0", { exact: true })).toBeVisible();

  await page.getByLabel("Označiť všetky na tejto strane", { exact: true }).check();
  await expect(page.getByText("Označené: 15", { exact: true })).toBeVisible();

  let preflights = 0;
  let applies = 0;
  await page.route("**/api/admin/help/bulk", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "preflight") {
      preflights++;
      expect(body.targetStatus).toBe("published");
      expect(body.selection.mode).toBe("ids");
      expect(body.selection.ids).toHaveLength(15);
      const items = body.selection.ids.map((id: number, index: number) => ({
        id,
        status: "draft",
        updatedAt: `snapshot-${index + 1}`,
      }));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ selectedCount: 15, changeCount: 15, items, targetStatus: "published" }),
      });
      return;
    }
    applies++;
    expect(body.action).toBe("apply");
    expect(body.confirmedCount).toBe(15);
    expect(body.items).toHaveLength(15);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ requested: 15, changed: 15 }),
    });
  });

  // Admin routes do not render the public cookie-consent overlay.
  await expect(page.locator(".cookie-consent")).toHaveCount(0);

  const publishButton = page.getByRole("button", { name: "Publikovať", exact: true });
  await expect(publishButton).toBeVisible();
  await publishButton.click();

  const dialog = page.getByRole("dialog", { name: "Publikovať vybrané prípady pomoci" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Zmení sa\s*15\s*z 15 označených záznamov\./)).toBeVisible();
  await dialog.getByRole("button", { name: "Publikovať", exact: true }).click();

  await expect(page.getByText("Zmenených záznamov: 15 z 15 potvrdených.", { exact: true })).toBeVisible();
  expect(preflights).toBe(1);
  expect(applies).toBe(1);
  await expect(page.getByText("Označené: 0", { exact: true })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});


test("Help filters retain the chosen sort and restart on the first page", async ({ page }) => {
  await page.goto("/admin/pomoc?sort=title&direction=asc&page=2");
  const form = page.getByRole("search", { name: "Filtrovať prípady pomoci" });
  await expect(form).toHaveAttribute("data-hydrated", "true");
  const query = "E2E neexistujúci prípad";
  await form.getByLabel("Hľadať").fill(query);
  await expect(form.getByLabel("Hľadať")).toHaveValue(query);
  await form.getByRole("button", { name: "Použiť filtre" }).click();
  await expect(page).toHaveURL(url => url.pathname === "/admin/pomoc" && url.searchParams.get("q") === query);
  await expect(page.getByRole("heading", { name: "Žiadne prípady pomoci pre tento výber" })).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get("sort")).toBe("title");
  expect(params.get("direction")).toBe("asc");
  expect(params.has("page")).toBe(false);
  await expect(page.getByRole("navigation", { name: "Stránkovanie prípadov pomoci" })).toHaveCount(0);
});
