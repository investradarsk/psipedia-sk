import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

async function expectAxeClean(page: import("@playwright/test").Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = result.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
  expect(serious, serious.map((item) => `${item.id}: ${item.help}`).join("\n")).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("article admin search finds an accented article beyond page one and keeps URL state", async ({ page }) => {
  const response = await page.goto("/admin/clanky", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);

  const filterForm = page.locator('form[role="search"][action="/admin/clanky"]');
  const search = filterForm.getByPlaceholder("Názov, slug, perex alebo téma");
  // Verify the actual V3 layout at 1440px; do not bypass pointer hit-testing.
  await page.setViewportSize({ width: 1440, height: 900 });
  await search.fill("zubky");
  await filterForm.locator('select[name="status"]').selectOption("draft");
  await filterForm.locator('select[name="section"]').selectOption("clanky");
  const submit = filterForm.getByRole("button", { name: "Filtrovať" });
  await expect(submit).toBeInViewport();
  await submit.click();

  await expect(page).toHaveURL(/query=zubky/);
  await expect(page).toHaveURL(/status=draft/);
  await expect(page).toHaveURL(/section=clanky/);
  await expect(page.getByRole("heading", { name: "Žlté zúbky ADMIN SEARCH cieľ" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Nájdené" })).toContainText("Nájdené: 1");

  await page.reload({ waitUntil: "domcontentloaded" });
  const restoredFilterForm = page.locator('form[role="search"][action="/admin/clanky"]');
  await expect(restoredFilterForm.getByPlaceholder("Názov, slug, perex alebo téma")).toHaveValue("zubky");
  await expect(restoredFilterForm.locator('select[name="status"]')).toHaveValue("draft");
  await expect(restoredFilterForm.locator('select[name="section"]')).toHaveValue("clanky");
  await expect(page.getByRole("heading", { name: "Žlté zúbky ADMIN SEARCH cieľ" })).toBeVisible();

  await page.getByRole("heading", { name: "Žlté zúbky ADMIN SEARCH cieľ" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/clanky\/973061/);
});

test("article admin list is keyboard-usable, axe-clean and fits desktop/mobile viewports", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/admin/clanky?query=ADMIN+SEARCH&status=draft&page=2", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const search = page.getByPlaceholder("Názov, slug, perex alebo téma");
  await search.focus();
  await expect(search).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Nájdené" })).toContainText("61");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);
  if (testInfo.project.name === "mobile-chromium") {
    await page.setViewportSize({ width: 320, height: 800 });
    const submit = page.locator('form[role="search"][action="/admin/clanky"]').getByRole("button", { name: "Filtrovať" });
    // Responsive filters legitimately wrap below the fold at 320px.
    // Require real browser scrolling, then verify the button is reachable.
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("article inline edit focuses the perex and returns to the same row on cancel", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chromium", "Inline table editing is desktop-only.");
  await page.setViewportSize({ width: 1440, height: 900 });
  const result = await page.goto("/admin/clanky?query=zubky&status=draft&section=clanky", { waitUntil: "load" });
  expect(result?.ok()).toBe(true);
  const title = "Žlté zúbky ADMIN SEARCH cieľ";
  const row = page.locator("[data-admin-article-row]").filter({ has: page.getByRole("heading", { name: title }) });
  const edit = row.getByRole("button", { name: "Upraviť v tabuľke", exact: true });
  const excerpt = row.getByRole("textbox", { name: `Krátky popis článku ${title}` });
  await expect(edit).toBeEnabled();
  await edit.press("Enter");
  await expect(excerpt).toBeFocused();
  await excerpt.fill("Dočasný text, ktorý sa nesmie uložiť.");
  await row.getByRole("button", { name: "Zrušiť", exact: true }).press("Enter");
  await expect(edit).toBeFocused();
  await expect(row.getByText("Dočasný text, ktorý sa nesmie uložiť.")).toHaveCount(0);
});
