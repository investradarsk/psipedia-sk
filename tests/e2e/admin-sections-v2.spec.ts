import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

async function expectAxeClean(page: import("@playwright/test").Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
  expect(violations, violations.map((item) => `${item.id}: ${item.help}`).join("\n")).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("section management explains hierarchy, counts and secondary settings", async ({ page }) => {
  const response = await page.goto("/admin/sekcie", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);

  await expect(page.getByRole("heading", { name: "Sekcie a podsekcie", exact: true })).toBeVisible();
  await expect(page.getByTestId("admin-section-management")).toBeVisible();
  await expect(page.getByText("Hlavná sekcia").first()).toBeVisible();
  await expect(page.getByText(/podsekcií/).first()).toBeVisible();

  const firstToggle = page.locator("button[aria-controls^='section-editor-']").first();
  if ((await firstToggle.getAttribute("aria-expanded")) !== "true") await firstToggle.click();

  // Scope the action to the section editor: the sidebar also has a button named "Nastavenia".
  const settings = page.getByTestId("admin-section-management").getByRole("button", { name: "Nastavenia", exact: true }).first();
  await settings.click();
  const drawer = page.locator("dialog[data-admin-drawer]");
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("SEO title", { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: "Zavrieť panel" }).click();
  await expect(settings).toBeFocused();

  await expectAxeClean(page);
});

test("section management stays inside the 390px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/admin/sekcie", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);

  await expect(page.getByTestId("admin-section-management")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const interactive = page.locator("[data-testid='admin-section-management'] button:visible, [data-testid='admin-section-management'] a:visible");
  const count = await interactive.count();
  for (let index = 0; index < Math.min(count, 12); index += 1) {
    const box = await interactive.nth(index).boundingBox();
    if (box) expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test("section management stays readable at desktop widths 1280 and 1440", async ({ page }) => {
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/admin/sekcie", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBeLessThan(400);
    const manager = page.getByTestId("admin-section-management");
    await expect(manager).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const interactive = manager.locator("button:visible, a:visible");
    const count = await interactive.count();
    for (let index = 0; index < Math.min(count, 12); index++) {
      const box = await interactive.nth(index).boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(44);
    }
  }
});


test("section shortcuts fit the editor on desktop and keep the compact mobile selector", async ({ page }) => {
  await page.setViewportSize({ width: 1363, height: 936 });
  await page.goto("/admin/sekcie");
  const navigation = page.getByRole("navigation", { name: "Sekcie pracovného editora" });
  const reviews = navigation.getByRole("link", { name: "Recenzie a testy", exact: true });
  await expect(reviews).toHaveAttribute("href", "#portal-section-recenzie");
  const fit = await reviews.evaluate(link => {
    const row = link.parentElement!;
    const linkBox = link.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    return { full: linkBox.left >= rowBox.left - 1 && linkBox.right <= rowBox.right + 1,
      excess: row.scrollWidth - row.clientWidth };
  });
  expect(fit.full).toBe(true);
  expect(fit.excess).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reviews).toBeHidden();
  await expect(navigation.getByRole("combobox", { name: "Sekcia editora" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
