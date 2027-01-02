import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("compact header name-day link opens independent canonical month calendar", async ({ page }) => {
  await page.goto("/");
  // Approved S-01 removed the large, standalone homepage name-day entry.
  await expect(page.locator("[data-home-dog-name-day]")).toHaveCount(0);
  // The shared header shows the link when there are published names for today.
  const link = page.getByRole("link", { name: "Otvoriť kalendár psích menín" }).first();
  if (await link.count()) await link.click();
  else await page.goto("/psie-meniny");
  await expect(page).toHaveURL(/\/psie-meniny/);
  await expect(page.locator("[data-name-day-calendar]")).toBeVisible();
  const count = await page.locator("[data-name-day-date]").count();
  expect(count).toBeGreaterThanOrEqual(28);
  expect(count).toBeLessThanOrEqual(31);
});

test("native keyboard controls, Slovak months and December/January boundary", async ({ page }) => {
  await page.goto("/psie-meniny?mesiac=2026-12");
  await expect(page.getByRole("heading", { name: "december 2026" })).toBeVisible();
  const next = page.getByRole("link", { name: "Nasledujúci mesiac" });
  await next.focus();
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "január 2027" })).toBeVisible();
  await page.locator('[data-name-day-date="2027-01-01"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-name-day-selected-date="2027-01-01"]')).toBeVisible();
  await expect(page.locator('[data-name-day-selected-date="2027-01-01"]')).toContainText(/Psie meniny/);
  await page.getByRole("link", { name: "Prejsť na dnešný dátum" }).click();
  await expect(page.locator('[data-name-day-date][aria-current="date"]')).toHaveCount(1);
});

test("leap year, desktop/mobile viewport, focus, axe and visual captures", async ({ page }, testInfo) => {
  for (const width of [375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/psie-meniny?mesiac=2028-02&den=2028-02-29");
    await expect(page.getByRole("heading", { name: "február 2028" })).toBeVisible();
    await expect(page.locator('[data-name-day-date="2028-02-29"]')).toHaveAttribute("data-selected", "true");
    await expect(page.locator("[data-name-day-date]")).toHaveCount(29);
    const delta = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(delta, "horizontal overflow at " + width + "px").toBeLessThanOrEqual(1);
    const rect = await page.locator('[data-name-day-date="2028-02-29"]').boundingBox();
    expect(rect?.width ?? 0, "tap target at " + width + "px").toBeGreaterThanOrEqual(40);
    expect(rect?.height ?? 0).toBeGreaterThanOrEqual(44);

    if (width === 390 || width === 1440) {
      const violations = (await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze())
        .violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""));
      expect(violations).toEqual([]);
      await testInfo.attach("dog-name-day-calendar-" + width + "px.png", {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  }
  await page.goto("/psie-meniny?mesiac=2027-02");
  await expect(page.locator("[data-name-day-date]")).toHaveCount(28);
});

test("leap-day search opens the real name-day, and failed refresh preserves known names", async ({ page, baseURL }, testInfo) => {
  const localOrigin = new URL(baseURL!).origin;
  // This fixture must never create data outside CI's isolated local D1.
  expect(new URL(localOrigin).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const headers = { origin: localOrigin, "sec-fetch-site": "same-origin" };
  const unique = `E2E-Leap-Polly-${testInfo.project.name}-${Date.now()}`;
  const create = await page.request.post("/api/admin/name-days", { headers, data: {
    month: 2, day: 29, name: unique, status: "published", source: "Isolated calendar E2E",
  } });
  expect(create.status()).toBe(201);
  const { record } = await create.json() as { record: { id: number } };
  const monthApi = "**/api/name-days/month?month=02";
  try {
    await page.goto("/psie-meniny?mesiac=2027-01&meno=" + encodeURIComponent(unique));
    const result = page.getByRole("link", { name: new RegExp(unique) });
    await expect(result).toHaveAttribute("href", "/psie-meniny?mesiac=2028-02&den=2028-02-29");
    await expect(result).toContainText("2028 (priestupný rok)");
    await result.click();
    await expect(page.locator('[data-name-day-selected-date="2028-02-29"]')).toContainText(unique);
    await expect(page.locator("[data-name-day-refresh-unavailable]")).toHaveCount(0);

    // Reproduce a network outage without touching real production data.
    await page.route(monthApi, route => route.fulfill({ status: 503, json: { error: "Fixture unavailable" } }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-name-day-refresh-unavailable]")).toContainText("posledné načítané údaje");
    await expect(page.locator('[data-name-day-selected-date="2028-02-29"]')).toContainText(unique);
    await expect(page.locator('[data-name-day-date="2028-02-29"]')).toHaveAttribute("aria-label", new RegExp(unique));

    await page.unroute(monthApi);
    await page.route(monthApi, route => route.fulfill({ status: 200, json: { records: { invalid: true } } }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-name-day-refresh-unavailable]")).toBeVisible();
    await expect(page.locator('[data-name-day-selected-date="2028-02-29"]')).toContainText(unique);

    // A real successful empty snapshot is different from a failed request.
    await page.unroute(monthApi);
    await page.route(monthApi, route => route.fulfill({ status: 200, json: { records: [] } }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-name-day-selected-date="2028-02-29"]')).toContainText("nemáme evidované publikované psie meniny");
    await expect(page.locator("[data-name-day-refresh-unavailable]")).toHaveCount(0);
    await page.unroute(monthApi);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-name-day-selected-date="2028-02-29"]')).toContainText(unique);
  } finally {
    await page.unroute(monthApi);
    const archive = await page.request.delete("/api/admin/name-days/" + record.id, { headers });
    expect(archive.ok()).toBeTruthy();
  }
});
