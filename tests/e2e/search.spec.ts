import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(1);
}

async function expectAxeClean(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
  const details = violations.map((item) => `${item.id} (${item.impact}): ${item.help}`).join("\n");
  expect(violations, `${label}: serious/critical Axe violations\n${details}`).toEqual([]);
}

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

test("local veterinarian intent works with preposition and without diacritics", async ({ page }) => {
  for (const query of ["veterinár Trnava", "veterinár v Trnave", "veterinar trnava", "veterina Trnava"]) {
    await page.goto(`/hladat?q=${encodeURIComponent(query)}`);
    await expect(page.getByRole("heading", { name: `„${query}“` })).toBeVisible();
    await expect(page.getByRole("link", { name: /SEARCH E2E Ambulancia 001/ })).toBeVisible();
    await expect(page.getByText("Veterinár", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Zrušiť filter typu Veterinári" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Zrušiť filter lokality Trnava" })).toBeVisible();
  }
});

test("type and location filters are URL-addressable and survive reload, back and forward", async ({ page }) => {
  await page.goto(`/hladat?q=${encodeURIComponent("veterinár v Trnave")}`);
  // An URL-prefilled query is not an active autocomplete session and must not cover filters.
  await expect(page.locator('[data-public-live-search]')).toHaveCount(0);

  const typeFilter = page.getByLabel("Typ výsledku");
  const locationFilter = page.getByLabel("Lokalita");
  await expect(typeFilter).toHaveValue("veterinari");
  await expect(locationFilter).toHaveValue("Trnava");

  await typeFilter.selectOption("treneri");
  await locationFilter.fill("Trnava");
  await page.getByRole("button", { name: "Upraviť výsledky" }).click();

  await expect(page).toHaveURL(/\/hladat\?.*typ=treneri.*lokalita=Trnava/);
  await expect(page.getByRole("link", { name: /SEARCH E2E Tréner Trnava/ })).toBeVisible();
  await expect(page.getByText("Trnava · Trnavský kraj", { exact: true }).first()).toBeVisible();
  const mapLink = page.getByRole("link", { name: "Zobraziť na mape" });
  await expect(mapLink).toHaveAttribute(
    "href",
    "/mapa?category=services&subcategory=treneri&region=Trnavsk%C3%BD+kraj&district=Trnava&city=Trnava",
  );

  await page.reload();
  await expect(page.getByLabel("Typ výsledku")).toHaveValue("treneri");
  await expect(page.getByLabel("Lokalita")).toHaveValue("Trnava");
  await expect(page.getByRole("link", { name: /SEARCH E2E Tréner Trnava/ })).toBeVisible();

  await page.getByLabel("Lokalita").fill("Nitra");
  await page.getByRole("button", { name: "Upraviť výsledky" }).click();
  await expect(page).toHaveURL(/\/hladat\?.*typ=treneri.*lokalita=Nitra/);
  await expect(page.getByRole("link", { name: /SEARCH E2E Tréner Nitra/ })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/lokalita=Trnava/);
  await expect(page.getByRole("link", { name: /SEARCH E2E Tréner Trnava/ })).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL(/lokalita=Nitra/);
  await expect(page.getByRole("link", { name: /SEARCH E2E Tréner Nitra/ })).toBeVisible();
});

test("zero-result local intent keeps filters and offers bounded broader scopes", async ({ page }) => {
  await page.goto(
    `/hladat?q=${encodeURIComponent("search2-no-match")}&typ=veterinari&lokalita=${encodeURIComponent("mesto:Trnava")}`,
  );
  await expect(page.getByRole("heading", { name: "Nenašli sme presnú zhodu" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Zrušiť filter typu Veterinári" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Zrušiť filter lokality Trnava" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rozšíriť na okres Trnava" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rozšíriť na Trnavský kraj" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hľadať bez obmedzenia lokality" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hľadať vo všetkých typoch výsledkov" })).toBeVisible();
});

test("exact directory profile remains searchable beyond 500 published rows", async ({ page }) => {
  await page.goto(`/hladat?q=${encodeURIComponent("SEARCH E2E Zzz Veterina 506")}`);
  const target = page.locator('a[href="/adresar/veterinari/search-e2e-target-506"]:not([role="option"])');
  await expect(target).toBeVisible();
  await expect(target).toHaveAttribute("href", "/adresar/veterinari/search-e2e-target-506");
  await expect(page.getByText("Overené", { exact: true })).toHaveCount(0);
});

test("zero-result state is actionable without unrelated popular content", async ({ page }) => {
  await page.goto(`/hladat?q=${encodeURIComponent("zzzxxyy-no-search-result")}`);
  const searchResults = page.locator("main#obsah");
  await expect(searchResults.getByRole("heading", { name: "Nenašli sme presnú zhodu" })).toBeVisible();
  await expect(searchResults.getByText(/momentálne nemáme zodpovedajúci publikovaný výsledok/)).toBeVisible();
  // Global navigation/footer may legitimately link to all articles. The zero-result
  // search surface itself must not inject unrelated popular-content fallbacks.
  await expect(searchResults.getByRole("link", { name: "Všetky články" })).toHaveCount(0);
});

test("search page is keyboard-accessible, responsive and axe-clean", async ({ page, isMobile }) => {
  await page.goto(`/hladat?q=${encodeURIComponent("veterinár Trnava")}`);
  await expect(page.getByRole("link", { name: /SEARCH E2E Ambulancia 001/ })).toBeVisible();
  await expectNoHorizontalOverflow(page, isMobile ? "390px search" : "desktop search");
  await expectAxeClean(page, isMobile ? "390px search" : "desktop search");

  await page.keyboard.press("Tab");
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(focusedTag).not.toBe("BODY");
});

test("header search restores focus after Escape and submits the shared query contract", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop keyboard modal contract is covered once; mobile result layout is tested separately");
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie" });
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  await trigger.focus();
  await trigger.press("Enter");
  const input = page.getByRole("textbox", { name: "Hľadaný výraz" });
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();

  // Target the focused trigger directly so the test exercises native keyboard
  // activation without racing React's modal-unmount focus restoration.
  await trigger.press("Enter");
  await expect(input).toBeFocused();
  await input.fill("veterinár v Trnave");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/hladat\?q=veterin%C3%A1r%20v%20Trnave/);
  await expect(page.getByRole("link", { name: /SEARCH E2E Ambulancia 001/ })).toBeVisible();
});

test("hover does not capture Enter; ArrowUp can select the last suggestion", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the regression involves a desktop pointer and keyboard");
  await page.route(/\/api\/public\/search\/suggestions(?:\?|$)/, async (route) => {
    await route.fulfill({
      json: {
        groups: [
          {
            id: "sections",
            label: "Sekcie Psipedie",
            items: [
              { href: "/plemena", title: "Testovací návrh plemien", type: "Sekcia" },
              { href: "/podujatia", title: "Testovací návrh podujatí", type: "Sekcia" },
            ],
          },
        ],
        total: 2,
      },
    });
  });
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie" });
  const input = page.getByRole("textbox", { name: "Hľadaný výraz" });
  const last = page.getByRole("option", { name: /Testovací návrh podujatí/ });

  await page.goto("/");
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  await trigger.click();
  await input.fill("veterinár v Trnave");
  await last.hover();
  await expect(last).toHaveAttribute("aria-selected", "false");
  await expect(input).not.toHaveAttribute("aria-activedescendant", /.+/);
  await input.press("Enter");
  await expect(page).toHaveURL(
    (url) => url.pathname === "/hladat" && url.searchParams.get("q") === "veterinár v Trnave",
  );

  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  await trigger.click();
  await input.fill("skúška");
  await expect(last).toBeVisible();
  await input.press("ArrowUp");
  await expect(last).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(page).toHaveURL((url) => url.pathname === "/podujatia");
});

test("long zero-result query does not overlap empty-state heading", async ({ page }) => {
  const query = "zzzxxyy-neexistujuci-vysledok Dobrovoľníctvo a venčenie psov v Útulku Skalica";
  await page.goto(`/hladat?q=${encodeURIComponent(query)}&typ=&lokalita=`);
  const state = page.locator(".portal-search-start");
  const label = state.getByText(`Výsledky pre „${query}“`, { exact: true });
  const heading = state.getByRole("heading", { name: "Nenašli sme presnú zhodu" });
  await expect(label).toBeVisible();
  await expect(heading).toBeVisible();
  await expect(label).toHaveCSS("display", "block");
  const bounds = await label.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getBoundingClientRect();
    return { bottom: Math.max(rect.bottom, text.bottom), right: text.right };
  });
  const headingBounds = await heading.boundingBox();
  const stateBounds = await state.boundingBox();
  expect(headingBounds).not.toBeNull();
  expect(stateBounds).not.toBeNull();
  expect(bounds.bottom).toBeLessThanOrEqual(headingBounds!.y + 1);
  expect(bounds.right).toBeLessThanOrEqual(stateBounds!.x + stateBounds!.width + 1);
  await expectNoHorizontalOverflow(page, "long empty-state query");
});


test("locality scopes are exact and livestock listings are transparent", async ({ page }) => {
  const query = "veterinár ScopeQA v Trnave";
  const route = `/hladat?q=${encodeURIComponent(query)}`;
  const city=page.locator('a[href="/adresar/veterinari/search-e2e-scope-city"]');
  const district=page.locator('a[href="/adresar/veterinari/search-e2e-scope-district"]');
  const region=page.locator('a[href="/adresar/veterinari/search-e2e-scope-region"]');
  await page.goto(route);
  await expect(city).toBeVisible();
  await expect(district).toHaveCount(0);
  await expect(region).toHaveCount(0);
  await page.getByRole("link",{name:"Rozšíriť na okres Trnava"}).click();
  await expect(city).toBeVisible();
  await expect(district).toBeVisible();
  await expect(region).toHaveCount(0);
  await page.getByRole("link",{name:"Rozšíriť na Trnavský kraj"}).click();
  await expect(city).toBeVisible();
  await expect(district).toBeVisible();
  await expect(region).toContainText("Profil uvádza služby pre hospodárske zvieratá");
  await expectNoHorizontalOverflow(page,"locality scope");
});


test("service-review catalog finds accented Slovak names and localities with or without diacritics", async ({ page }) => {
  const params = new URLSearchParams({ typ: "sluzby", kategoria: "veterinari", q: "SCOPEQA HOSPODARSKE ZVIERATA" });
  await page.goto(`/recenzie?${params}`);
  const catalog = page.locator("#hodnotenia-sluzieb");
  const target = catalog.getByRole("link", { name: "ScopeQA Hospodárske zvieratá", exact: true });
  await expect(target).toBeVisible();
  await expect(catalog.getByText("1 profil", { exact: true })).toBeVisible();
  const search = catalog.getByRole("textbox", { name: "Vyhľadať službu alebo lokalitu" });
  await search.fill("Velky Meder");
  await catalog.getByRole("button", { name: "Zobraziť", exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("q") === "Velky Meder");
  await expect(target).toBeVisible();
  await expectNoHorizontalOverflow(page, "service review catalog");
});

test("global search provides short-query feedback, static shortcuts and usable return focus", async ({ page, isMobile }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie", exact: true });
  const drawer = page.locator("#mobile-menu");
  const suggestionRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/public/search/suggestions") suggestionRequests.push(request.url());
  });
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  if (isMobile) {
    await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
    await expect(drawer).toHaveAttribute("aria-hidden", "false");
    await drawer.getByRole("button", { name: "Hľadať na Psipedii", exact: true }).click();
    await expect(drawer).toHaveAttribute("aria-hidden", "true");
  } else {
    await trigger.click();
  }
  const dialog = page.getByRole("dialog", { name: "Vyhľadávanie" });
  const input = dialog.getByRole("textbox", { name: "Hľadaný výraz" });
  const shortcuts = dialog.getByRole("navigation", { name: "Rýchle odkazy" });
  const submit = dialog.getByRole("button", { name: "Hľadať", exact: true });
  const validation = dialog.getByRole("alert");
  await expect(input).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(shortcuts).toBeVisible();
  for (const [label, href] of [
    ["Plemená", "/plemena"], ["Veterinári", "/adresar/veterinari"],
    ["Podujatia", "/podujatia"], ["Pomoc psom", "/pomoc-psom"],
  ]) {
    const link = shortcuts.getByRole("link", { name: label, exact: true });
    await expect(link).toHaveAttribute("href", href);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(dialog.locator("[data-public-live-search]")).toHaveCount(0);
  const lastShortcut = shortcuts.getByRole("link", { name: "Pomoc psom", exact: true });
  await lastShortcut.focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Zavrieť vyhľadávanie", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(lastShortcut).toBeFocused();

  for (const query of ["", "a", "  "]) {
    await input.fill(query);
    await submit.click();
    await expect(validation).toHaveText("Zadaj aspoň dva znaky.");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription("Zadaj aspoň dva znaky.");
    await expect(input).toBeFocused();
    await expect(page).toHaveURL("/");
  }
  expect(suggestionRequests).toEqual([]);
  const accessibility = await new AxeBuilder({ page }).include(".search-modal")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations.filter(item => item.impact === "critical" || item.impact === "serious")).toEqual([]);
  await expectNoHorizontalOverflow(page, "global search validation");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(input).toBeFocused();
  await expect(validation).toHaveCount(0);
  await input.fill("Labrador");
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await expect(shortcuts).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Zobraziť všetky výsledky pre „Labrador“" })).toBeVisible();
  await submit.click();
  await expect(page).toHaveURL(url => url.pathname === "/hladat" && url.searchParams.get("q") === "Labrador");
  await expect(dialog).toHaveCount(0);
});

test("global search shortcuts close the dialog and navigate without entering text", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Otvoriť vyhľadávanie", exact: true });
  await expect(trigger).toHaveAttribute("data-search-ready", "true");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Vyhľadávanie" });
  await dialog.getByRole("navigation", { name: "Rýchle odkazy" }).getByRole("link", { name: "Plemená", exact: true }).click();
  await expect(page).toHaveURL("/plemena");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("main#obsah")).toBeVisible();
});

test("e-shop hero searches published shops in place and clears the query", async ({ page }) => {
  await page.goto("/recenzie?typ=eshopy", { waitUntil: "domcontentloaded" });
  const input = page.locator("#reviews-hub-query");
  const shop = page.locator('main a[href="/recenzie/eshopy/spokojny-pes"]').first();
  const other = page.locator('main a[href="/recenzie/eshopy/abc-zoo"]').first();
  await expect(shop).toBeVisible();
  await expect(other).toBeVisible();
  await input.fill("SPOKOJNY PES");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/recenzie\?typ=eshopy&q=SPOKOJNY\+PES/);
  await expect(input).toHaveValue("SPOKOJNY PES");
  await expect(shop).toBeVisible();
  await expect(other).toHaveCount(0);
  await input.fill("zz-neznamy-eshop-82736");
  await input.press("Enter");
  await expect(page.getByText("Nenašli sa žiadne e-shopy.", { exact: true })).toBeVisible();
  await expect(shop).toHaveCount(0);
  await page.getByRole("link", { name: "Zrušiť vyhľadávanie" }).click();
  await expect(input).toHaveValue("");
  await expect(shop).toBeVisible();
  await expect(other).toBeVisible();
});
