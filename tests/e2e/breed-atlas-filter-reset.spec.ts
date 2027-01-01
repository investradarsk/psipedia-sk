import { expect, test } from "@playwright/test";

test("instant breed filters reset through both reset links and navigation, preserving URL-backed state", async ({ page, isMobile, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  await page.goto("/plemena");
  const count = page.locator(".result-count");
  const search = page.getByRole("textbox", { name: "Hľadať plemeno" });
  const country = page.getByLabel("Krajina pôvodu");
  const group8 = page.getByRole("button", { name: /FCI skupina 8:/ });
  const allGroups = page.getByRole("button", { name: "Všetky", exact: true });
  const section = page.getByRole("combobox", { name: /FCI sekcia/i });
  const form = page.locator('form[data-public-search-form="breeds"]');
  const tags = page.locator("[data-public-active-filters]");
  await expect(page.getByRole("heading", { name: "CI Atlas Čuvač", exact: true })).toBeVisible();
  const baseline = (await count.textContent())!.trim();
  expect(parseInt(baseline, 10)).toBeGreaterThanOrEqual(4);
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "index, follow");

  async function filterToEmpty() {
    await search.fill("CI Atlas");
    await expect(page).toHaveURL(url => url.searchParams.get("q") === "CI Atlas");
    await country.selectOption("Slovensko");
    await expect(page).toHaveURL(url => url.searchParams.get("origin") === "Slovensko");
    await expect(count).toHaveText("2 plemená");
    await group8.click();
    await expect(page).toHaveURL(url => url.searchParams.get("fciGroup") === "8");
    await section.selectOption("1");
    await expect(page).toHaveURL(url => url.searchParams.get("fciSection") === "1");
    await expect(count).toHaveText("0 plemien");
    await expect(form.locator('input[name="origin"]')).toHaveValue("Slovensko");
    await expect(form.locator('input[name="fciGroup"]')).toHaveValue("8");
    await expect(form.locator('input[name="fciSection"]')).toHaveValue("1");
  }
  async function expectClean() {
    await expect(page).toHaveURL("/plemena");
    await expect(country).toHaveValue("all");
    await expect(allGroups).toHaveAttribute("aria-pressed", "true");
    await expect(section).toBeDisabled();
    await expect(section).toHaveValue("");
    await expect(search).toHaveValue("");
    await expect(tags).toHaveCount(0);
    await expect(form.locator('input[type="hidden"]')).toHaveCount(0);
    await expect(count).toHaveText(baseline);
  }
  await filterToEmpty();
  await page.getByRole("link", { name: "Vymazať všetko", exact: true }).click();
  await expectClean();
  // The reset creates a navigable URL, and going back must restore the exact
  // previous instant-filter state instead of ignoring it as our own write.
  await page.goBack();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "CI Atlas" && url.searchParams.get("origin") === "Slovensko" && url.searchParams.get("fciGroup") === "8" && url.searchParams.get("fciSection") === "1");
  await expect(count).toHaveText("0 plemien");
  await expect(country).toHaveValue("Slovensko");
  await expect(section).toHaveValue("1");
  await page.goForward();
  await expectClean();

  await filterToEmpty();
  // The compact mobile panel intentionally hides the redundant header reset.
  // Its active-filter reset must still work repeatedly, and the header reset
  // is exercised through its actual visible desktop entry point.
  if (isMobile) {
    await expect(page.locator("[data-public-filter-panel] header a[href='/plemena']")).toBeHidden();
    await page.getByRole("link", { name: "Vymazať všetko", exact: true }).click();
  } else {
    await page.getByRole("link", { name: "Zrušiť filtre", exact: true }).click();
  }
  await expectClean();

  await filterToEmpty();
  if (isMobile) {
    await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
    await page.getByRole("navigation", { name: "Mobilná navigácia" }).getByRole("link", { name: "Plemená", exact: true }).click();
  } else {
    await page.getByRole("navigation", { name: "Hlavná navigácia" }).getByRole("link", { name: "Plemená", exact: true }).click();
  }
  await expectClean();
  // Verify a fresh query after the reset does not carry old facets either.
  await search.fill("CI Atlas Čuvač");
  await expect(count).toHaveText("1 plemeno");
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "CI Atlas Čuvač" && !url.searchParams.has("origin") && !url.searchParams.has("fciGroup"));
});

test("direct atlas links stay noindex, canonical and individual facet removal preserves the other filters", async ({ page, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  await page.goto("/plemena?q=CI+Atlas&fciGroup=8&fciSection=1&origin=Slovensko");
  await expect(page.locator(".result-count")).toHaveText("0 plemien");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex, follow");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://psipedia.sk/plemena");
  await page.getByRole("link", { name: "Odstrániť filter FCI skupina: 8", exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "CI Atlas" && url.searchParams.get("origin") === "Slovensko" && !url.searchParams.has("fciGroup") && !url.searchParams.has("fciSection"));
  await expect(page.locator(".result-count")).toHaveText("2 plemená");
  await expect(page.getByLabel("Krajina pôvodu")).toHaveValue("Slovensko");
  await expect(page.getByRole("textbox", { name: "Hľadať plemeno" })).toHaveValue("CI Atlas");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex, follow");
  await page.goBack();
  await expect(page.locator(".result-count")).toHaveText("0 plemien");
  await expect(page.getByRole("combobox", { name: /FCI sekcia/i })).toHaveValue("1");
  await page.goForward();
  await expect(page.locator(".result-count")).toHaveText("2 plemená");
});
