import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("editorial topic search shows its actual scope and broadens without losing the query", async ({ page }) => {
  const q = "ScopeArticleQA zubky";
  await page.goto("/hladat?" + new URLSearchParams({ q, sekcia: "steniatka", podsekcia: "krmenie", page: "4" }));
  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { name: "Šteniatka · Kŕmenie" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Hľadať vo vybranom rozsahu" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Nenašli sme presnú zhodu" })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ })).toHaveCount(0);
  await expect(main.getByText("Pre dotaz „ScopeArticleQA zubky“ sme vo vybranom rozsahu nenašli výsledok.", { exact: false })).toBeVisible();
  await expect(main.getByRole("link", { name: "Hľadať v celej sekcii Šteniatka" })).toHaveAttribute("href", "/hladat?q=ScopeArticleQA+zubky&sekcia=steniatka");
  await main.getByRole("link", { name: "Hľadať v celej sekcii Šteniatka" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === q && url.searchParams.get("sekcia") === "steniatka" && !url.searchParams.has("podsekcia") && !url.searchParams.has("page"));
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky dospelého psa/ })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Hľadať v celej sekcii Šteniatka" })).toHaveCount(0);
  await main.getByRole("link", { name: "Hľadať na celej Psipedii" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === q && !url.searchParams.has("sekcia") && !url.searchParams.has("podsekcia"));
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky dospelého psa/ })).toBeVisible();
  await expect(main.getByRole("button", { name: "Nájsť všetko" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("positive editorial topic results keep topic on repeated searches and hide out-of-scope fallback", async ({ page }) => {
  const q = "ScopeArticleQA";
  await page.goto("/hladat?" + new URLSearchParams({ q, sekcia: "steniatka", podsekcia: "hygiena" }));
  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { name: "Šteniatka · Hygiena" })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA krmivo šteniatka/ })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Hľadať v celej sekcii Šteniatka" })).toBeVisible();
  await main.getByRole("textbox", { name: "Hľadať na Psipedii" }).fill("labrador");
  await main.getByRole("button", { name: "Hľadať vo vybranom rozsahu" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "labrador" && url.searchParams.get("podsekcia") === "hygiena");
  await expect(main.getByRole("heading", { name: "Nenašli sme presnú zhodu" })).toBeVisible();
  await expect(main.getByRole("link", { name: /Prvý rok labradora/ })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Hľadať na celej Psipedii" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("unknown topic is ignored consistently in both displayed scope and form", async ({ page }) => {
  await page.goto("/hladat?q=ScopeArticleQA&sekcia=steniatka&podsekcia=neznamy-filter");
  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { name: "Šteniatka", exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ })).toBeVisible();
  await expect(main.getByRole("link", { name: /ScopeArticleQA krmivo šteniatka/ })).toBeVisible();
  await expect(main.locator('input[name="podsekcia"]')).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Hľadať v celej sekcii Šteniatka" })).toHaveCount(0);
});

test("help entity search does not pretend to filter editorial subtopics", async ({ page }) => {
  await page.goto("/hladat?q=zzzxxyy-no-search-result&sekcia=pomoc-psom&podsekcia=docasna-opatera");
  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { name: "Pomoc psom", exact: true })).toBeVisible();
  await expect(main.locator('input[name="podsekcia"]')).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Hľadať na celej Psipedii" })).toBeVisible();
});


test("search results identify the actual editorial section instead of the broad category", async ({ page }, testInfo) => {
  const q = "ScopeArticleQA zubky";
  await page.goto("/hladat?" + new URLSearchParams({ q, sekcia: "steniatka", podsekcia: "hygiena" }));
  const results = page.locator('[aria-label="Výsledky vyhľadávania"]');
  const puppy = results.getByRole("link", { name: /ScopeArticleQA zúbky šteniatka/ });
  await expect(puppy.getByText("Šteniatka", { exact: true })).toBeVisible();
  await expect(puppy.getByText("Zdravie", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("search-section-scoped.png"), fullPage: true });
  await page.getByRole("link", { name: "Hľadať na celej Psipedii" }).click();
  await expect(puppy.getByText("Šteniatka", { exact: true })).toBeVisible();
  const adult = results.getByRole("link", { name: /ScopeArticleQA zúbky dospelého psa/ });
  await expect(adult.getByText("Zdravie a starostlivosť", { exact: true })).toBeVisible();
  await expect(adult.getByText("Zdravie", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("search-section-global.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
