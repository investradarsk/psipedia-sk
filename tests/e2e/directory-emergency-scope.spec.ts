import { expect, test } from "@playwright/test";

const base = "/adresar/veterinari";
const q = "E2E Emergency Scope";
const yes = base + "/e2e-emergency-scope-yes";
const no = base + "/e2e-emergency-scope-no";
const missing = base + "/e2e-emergency-scope-missing";

test.beforeEach(async ({ page, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("emergency plus a region with no matching profile returns an honest empty state", async ({ page }) => {
  const params = new URLSearchParams({ q, region: "Trnavský kraj" });
  await page.goto(base + "?" + params, { waitUntil: "domcontentloaded" });
  const results = page.locator("[data-directory-results]");
  await expect(results.locator('a[href="' + no + '"]')).toBeVisible();
  await expect(results.locator('a[href="' + missing + '"]')).toBeVisible();
  await expect(results.locator('a[href="' + yes + '"]')).toHaveCount(0);

  const mobile = (page.viewportSize()?.width ?? 1440) <= 820;
  if (mobile) {
    await page.locator('[data-directory-mobile-filters] button[aria-haspopup="dialog"]').click();
    await expect(page.locator("#directory-filter-dialog")).toBeVisible();
  }
  const form = page.locator('[data-directory-filter-form][data-directory-modal="' + mobile + '"]');
  await expect(form.locator('select[name="region"]')).toHaveValue("Trnavský kraj");
  await form.locator('input[name="f.veterinari.emergency"][value="yes"]').check();
  await Promise.all([
    page.waitForURL(url => url.searchParams.get("region") === "Trnavský kraj" &&
      url.searchParams.get("f.veterinari.emergency") === "yes"),
    form.locator('button[type="submit"]').click(),
  ]);
  await expect(results.getByText("0 profilov", { exact: true })).toBeVisible();
  await expect(results.getByText("Nenašli sme zhodu")).toBeVisible();
  await expect(results.locator("[data-directory-list]")).toHaveCount(0);
  const chips = page.locator("[data-directory-active-filters]");
  await expect(chips.getByRole("link", { name: /Odstrániť filter Kraj: Trnavský kraj/ })).toBeVisible();
  await expect(chips.getByRole("link", { name: /Odstrániť filter Pohotovosť: Áno/ })).toBeVisible();
  // Retain unavailable selection in the native control as well as the URL/tag.
  await expect(form.locator('select[name="region"]')).toHaveValue("Trnavský kraj");
  await chips.getByRole("link", { name: /Odstrániť filter Kraj: Trnavský kraj/ }).click();
  await expect(results.getByText("1 profil", { exact: true })).toBeVisible();
  await expect(results.locator('a[href="' + yes + '"]')).toBeVisible();
  await expect(results.locator('a[href="' + no + '"]')).toHaveCount(0);
  await expect(results.locator('a[href="' + missing + '"]')).toHaveCount(0);

  // The actual public detail agrees with the listing for explicit yes/no
  // while retaining a conflicting old fact as a labelled reference.
  for (const [path, canonical, legacy] of [
    [yes, "Áno", "Nie"],
    [no, "Nie", "Áno"],
    [missing, "Neznáme (bez explicitnej voľby V3)", "Áno"],
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const panel = page.getByRole("heading", { name: "Veterinárna starostlivosť a vybavenie" }).locator("xpath=ancestor::section[1]");
    const canonicalSection = path === missing ? panel
      : page.getByRole("heading", { name: "Vlastnosti profilu" }).locator("xpath=ancestor::section[1]");
    const canonicalLabel = canonicalSection.getByText("Pohotovosť", { exact: true });
    const historicalLabel = panel.getByText("Starší údaj o pohotovosti (overte telefonicky)", { exact: true });
    await expect(canonicalLabel).toBeVisible();
    if (path !== missing) await expect(panel.getByText("Pohotovosť", { exact: true })).toHaveCount(0);
    await expect(historicalLabel).toBeVisible();
    await expect(canonicalLabel.locator("xpath=..")).toContainText(canonical);
    await expect(historicalLabel.locator("xpath=..")).toContainText(legacy);
  }
});
