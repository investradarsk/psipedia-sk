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

test("alerts center, shared bell and four inbox views are accessible and responsive", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/admin/operations", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);

  await expect(page.getByRole("heading", { name: "Upozornenia", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Overovanie zdrojov psov", exact: true })).toHaveAttribute("href", "/admin/operations/overovanie-zdrojov");
  // Old automation source discoveries and change suggestions are no longer
  // operational alerts; their historical data must not inflate the bell.
  await expect(page.getByRole("heading", { name: "Automatizácie", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Automatizačné zdroje", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Automatizácie na kontrolu", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Neisté zhody entít", exact: true })).toHaveCount(0);
  await expect(page.getByTestId("admin-attention-queue")).toBeVisible();

  await expect(page.getByRole("list", { name: "Aktívne upozornenia podľa zdroja" })).toHaveCount(0);
  await expect(page.locator('[data-source="AUTOMATION_ACTION"]')).toHaveCount(0);

  const bell = page.getByTestId("admin-notification-bell");
  await expect(bell).toBeVisible();
  await expect(bell).toHaveAttribute("href", "/admin/operations");
  await expect(bell).toHaveAttribute("aria-label", /^Upozornenia:/);
  const bellBox = await bell.boundingBox();
  expect(bellBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(bellBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await bell.focus();
  await expect(bell).toBeFocused();

  const filter = page.getByRole("search", { name: "Filtrovať upozornenia" });
  await expect(filter).toHaveAttribute("method", "get");
  await expect(page.getByRole("navigation", { name: "Zobrazenie upozornení" }).getByRole("link", { name: /^Neprečítané/ })).toHaveAttribute("aria-current", "page");
  await expect(filter.getByLabel("Zdroj")).toHaveValue("all");
  await expect(filter.getByLabel("Priorita")).toHaveValue("all");

  const mobile = testInfo.project.name === "mobile-chromium";
  const menuButton = page.getByRole("button", { name: "Menu", exact: true });
  if (mobile) {
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(page.getByRole("dialog", { name: "Navigácia administrácie" })).toBeVisible();
  }

  const adminNavigation = page.getByRole("navigation", { name: "Redakčné moduly" });
  if (!mobile) {
    // On another Admin route, the Prehľad header is a home-navigation action,
    // not an accordion disclosure. Keyboard activation must work as well.
    const overview = adminNavigation.getByRole("link", { name: "Prejsť na pracovný prehľad" });
    await expect(adminNavigation).toHaveAttribute("data-admin-hydrated", "true");
    await expect(overview).toHaveAttribute("href", "/admin");
    await expect(overview).not.toHaveAttribute("aria-expanded", /.+/);
    await overview.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/?$/);
    await expect(page.getByRole("heading", { name: "Pracovný prehľad", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/operations$/);
    await expect(adminNavigation).toHaveAttribute("data-admin-hydrated", "true");
  }
  await expect(adminNavigation.getByRole("link", { name: "Upozornenia", exact: true })).toBeVisible();
  await expect(adminNavigation.getByRole("link", { name: "Upozornenia", exact: true })).toHaveAttribute("aria-current", "page");
  if (!mobile) await adminNavigation.getByText("Systém", { exact: true }).click();
  await expect(adminNavigation.getByRole("link", { name: "Mapy", exact: true })).toHaveAttribute("href", "/admin/mapy");
  await expect(adminNavigation.getByRole("link", { name: "Nástroje", exact: true })).toHaveAttribute("href", "/admin/nastroje");
  if (!mobile) await adminNavigation.getByRole("button", { name: "Partneri", exact: true }).click();
  await expect(adminNavigation.getByRole("link", { name: "Profilové recenzie", exact: true })).toHaveAttribute("href", "/admin/recenzie-profilov");
  // Partner intake unifies public requests and partner submissions in one inbox.
  await expect(adminNavigation.getByRole("link", { name: "Podania a dopyty", exact: true })).toHaveAttribute("href", "/admin/podania");
  if (!mobile) await adminNavigation.getByRole("button", { name: "Redakcia", exact: true }).click();
  await expect(adminNavigation.getByRole("link", { name: "Tipy", exact: true })).toHaveAttribute("href", "/admin/tipy");
  await expect(adminNavigation.getByRole("link", { name: "Hodnotenia", exact: true })).toHaveAttribute("href", "/admin/hodnotenia");
  await expect(adminNavigation.getByRole("link", { name: "Návrhy úprav", exact: true })).toHaveCount(0);
  await expect(adminNavigation.getByRole("link", { name: "Operácie", exact: true })).toHaveCount(0);

  if (mobile) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Navigácia administrácie" })).toHaveCount(0);
    await expect(menuButton).toBeFocused();
  } else {
    await expect(page.locator("[data-admin-sidebar-shell]")).toHaveCSS("position", "sticky");
    await expect(adminNavigation).toHaveCSS("position", "static");
  }
  await expect(page.getByRole("heading", { name: "Lokality pre budúcu mapu", exact: true })).toHaveCount(0);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);
});

test("retired automation alerts cannot be selected or counted in the active queue", async ({ page }) => {
  const response = await page.goto("/admin/operations?view=pending&source=AUTOMATION_ACTION", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);

  const filter = page.getByRole("search", { name: "Filtrovať upozornenia" });
  // An old bookmarked source degrades safely to all *current* sources.
  await expect(filter.getByLabel("Zdroj")).toHaveValue("all");
  await expect(filter.getByLabel("Zdroj").locator('option[value="AUTOMATION_ACTION"]')).toHaveCount(0);
  const sourceCounts = page.getByRole("list", { name: "Aktívne upozornenia podľa zdroja" });
  await expect(sourceCounts.getByRole("listitem").filter({ hasText: "Automatizácie" })).toHaveCount(0);
  await expect(page.locator('[data-source="AUTOMATION_ACTION"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Overovanie zdrojov psov", exact: true })).toHaveAttribute("href", "/admin/operations/overovanie-zdrojov");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);
});

test("Attention pagination reaches items beyond the former source cap and ignores retired sources", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 390, height: 844 });
  let response = await page.goto("/admin/operations?source=NEWS_TIP", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);

  const filter = page.getByRole("search", { name: "Filtrovať upozornenia" });
  await expect(filter.getByLabel("Zdroj")).toHaveValue("NEWS_TIP");
  const firstPageCards = page.locator('[data-source="NEWS_TIP"]');
  await expect(firstPageCards).toHaveCount(24);
  const resultStatus = page.getByRole("status").filter({ hasText: "Nájdené" });
  const initialResultText = await resultStatus.textContent();
  const initialResultCount = Number(initialResultText?.match(/Nájdené(?: v dostupných zdrojoch)?:\s*(\d+)/)?.[1] ?? 0);
  expect(initialResultCount).toBeGreaterThan(50);
  const initialBellLabel = await page.getByTestId("admin-notification-bell").getAttribute("aria-label");
  const initialBellCount = Number(initialBellLabel?.match(/(\d+)/)?.[1] ?? 0);
  expect(initialBellCount).toBeGreaterThanOrEqual(initialResultCount);

  const firstTitles = await firstPageCards.locator("h2").allTextContents();
  const next = page.getByRole("link", { name: "Ďalšia strana →" });
  await expect(next).toBeVisible();
  await next.click();
  await expect(page).toHaveURL(/source=NEWS_TIP.*cursor=/);

  const secondPageCards = page.locator('[data-source="NEWS_TIP"]');
  await expect(secondPageCards).toHaveCount(24);
  const secondTitles = await secondPageCards.locator("h2").allTextContents();
  expect(secondTitles.some((title) => firstTitles.includes(title))).toBe(false);

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/admin\/operations\?source=NEWS_TIP(?:#centrum-pozornosti)?$/);
  await expect(page.getByRole("search", { name: "Filtrovať upozornenia" }).getByLabel("Zdroj")).toHaveValue("NEWS_TIP");
  await expect(page.locator('[data-source="NEWS_TIP"]')).toHaveCount(24);
  expect(await page.locator('[data-source="NEWS_TIP"] h2').allTextContents()).toEqual(firstTitles);

  response = await page.goto("/admin/operations?source=NEWS_TIP&cursor=not-a-valid-cursor", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole("alert").filter({ hasText: "Odkaz na stránku už nie je platný" })).toBeVisible();
  await expect(page.locator('[data-source="NEWS_TIP"]')).toHaveCount(24);

  const canonicalLink = page.locator('[data-source="NEWS_TIP"]').first().getByRole("link", { name: "Otvoriť" });
  await canonicalLink.click();
  await expect(page).toHaveURL(/\/admin\/tipy#tip-\d+$/);
  const tipHash = new URL(page.url()).hash;
  const canonicalTip = page.locator(tipHash);
  await canonicalTip.scrollIntoViewIfNeeded();
  if (testInfo.project.name === "mobile-chromium") {
    // The original quick-status action is deliberately retained on mobile.
    await canonicalTip.getByRole("button", { name: "Spracovaný", exact: true }).click();
  } else {
    // On desktop the shared inline editor replaces the old direct status buttons.
    await canonicalTip.getByRole("button", { name: "Upraviť v tabuľke" }).click();
    await canonicalTip.getByRole("combobox", { name: /^Stav tipu / }).selectOption("used");
    await canonicalTip.getByRole("button", { name: "Uložiť", exact: true }).click();
  }
  await expect(page.getByRole("status").filter({ hasText: "Tip je označený" })).toContainText("Spracovaný");

  response = await page.goto("/admin/operations?source=NEWS_TIP", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const resolvedResultText = await page.getByRole("status").filter({ hasText: "Nájdené" }).textContent();
  const resolvedResultCount = Number(resolvedResultText?.match(/Nájdené(?: v dostupných zdrojoch)?:\s*(\d+)/)?.[1] ?? -1);
  expect(resolvedResultCount).toBe(initialResultCount - 1);
  const resolvedBellLabel = await page.getByTestId("admin-notification-bell").getAttribute("aria-label");
  const resolvedBellCount = Number(resolvedBellLabel?.match(/(\d+)/)?.[1] ?? -1);
  expect(resolvedBellCount).toBe(initialBellCount - 1);

  response = await page.goto("/admin/operations?source=PROFILE_REVIEW_MODERATION", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Zvolený zdroj nemá otvorené položky" })).toBeVisible();

  // An old bookmarked source is no longer selectable and must not query the retired table.
  response = await page.goto("/admin/operations?source=DIRECTORY_CHANGE_REQUEST", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const retiredFilter = page.getByRole("search", { name: "Filtrovať upozornenia" }).getByLabel("Zdroj");
  await expect(retiredFilter).toHaveValue("all");
  await expect(retiredFilter.locator('option[value="DIRECTORY_CHANGE_REQUEST"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Overovanie zdrojov psov", exact: true })).toHaveAttribute("href", "/admin/operations/overovanie-zdrojov");

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);
});

test("technical tools and maps have separate working admin entries without horizontal overflow", async ({ page }) => {
  let response = await page.goto("/admin/nastroje", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Nástroje", exact: true })).toBeVisible();
  const importLink = page.getByRole("navigation", { name: "Základné nástroje" })
    .getByRole("link", { name: /Import dát/ });
  await expect(importLink).toBeVisible();
  await expect(importLink).toHaveAttribute("href", "/admin/import");
  const outreachLink = page.getByRole("navigation", { name: "Základné nástroje" })
    .getByRole("link", { name: /Profilový outreach/ });
  await expect(outreachLink).toBeVisible();
  await expect(outreachLink).toHaveAttribute("href", "/admin/operations/outreach");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);

  response = await page.goto("/admin/mapy", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole("heading", { name: "Mapy", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Technické GEO detaily", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  response = await page.goto("/admin/operations/geo", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);
  await expect(page).toHaveURL(/\/admin\/mapy$/);
});


test("header bell lazily opens unread notifications and the existing history", async ({ page }) => {
  const reads: string[] = [];
  page.on("pageerror", error => console.error("Notification preview browser error:", error.message));
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/attention/preview") reads.push(url.searchParams.get("view") ?? "");
  });
  await page.goto("/admin/operations", { waitUntil: "domcontentloaded" });
  const bell = page.getByTestId("admin-notification-bell");
  await expect(bell).toHaveAttribute("data-admin-notification-ready", "true");
  await expect(bell).toHaveAttribute("aria-haspopup", "dialog");
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  expect(reads).toEqual([]);

  const preview = page.getByRole("dialog", { name: "Upozornenia", exact: true });
  const [unreadResponse] = await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/admin/attention/preview?view=unread")),
    bell.press("Enter"),
  ]);
  await expect(preview).toBeVisible();
  expect(unreadResponse.status()).toBe(200);
  await expect(preview.getByRole("button", { name: "Neprečítané", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(preview.getByRole("link", { name: "Otvoriť všetky upozornenia" })).toHaveAttribute("href", "/admin/operations");

  const history = preview.getByRole("button", { name: "História", exact: true });
  const [response] = await Promise.all([
    page.waitForResponse(result => result.url().includes("/api/admin/attention/preview?view=history")),
    history.click(),
  ]);
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const payload = await response.json() as { items: Array<Record<string, unknown>> };
  expect(payload.items.length).toBeLessThanOrEqual(6);
  for (const item of payload.items) {
    expect(Object.keys(item).sort()).toEqual(["date", "href", "key", "source", "title"]);
    expect(item.href).toMatch(/^\/admin\//);
  }
  await expect(preview.getByRole("link", { name: "Otvoriť celú históriu" })).toHaveAttribute("href", "/admin/operations?view=history#centrum-pozornosti");
  await expect(history).toHaveAttribute("aria-pressed", "true");
  await expect(preview.getByText("Načítavajú sa upozornenia…")).toHaveCount(0);
  expect(await preview.evaluate(dialog => {
    const box = dialog.getBoundingClientRect();
    return box.left >= 0 && box.right <= document.documentElement.clientWidth;
  })).toBe(true);
  await expectAxeClean(page);
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(bell).toBeFocused();
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  expect(reads).toEqual(["unread", "history"]);
});

test("the bell opens from the streamed Admin home", async ({ page }) => {
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  const bell = page.getByTestId("admin-notification-bell");
  await expect(bell).toHaveAttribute("data-admin-notification-ready", "true");
  await bell.press("Enter");
  await expect(page.getByRole("dialog", { name: "Upozornenia", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/?$/);
});

test("the pending shortcut opens outstanding work and clearing filters keeps the current view", async ({ page }) => {
  await page.goto("/admin/operations?view=history&priority=HIGH");
  const filter = page.getByRole("search", { name: "Filtrovať upozornenia" });
  await filter.getByRole("link", { name: "Vyčistiť filtre" }).click();
  await expect(page).toHaveURL(/view=history#centrum-pozornosti$/);
  const sourceCounts = page.getByRole("list", { name: "Aktívne upozornenia podľa zdroja" });
  await expect(sourceCounts).toHaveCount(0);
  await expect(filter.getByLabel("Zdroj")).toBeVisible();

  const pending = page.getByRole("navigation", { name: "Zobrazenie upozornení" }).getByRole("link", { name: /^Na vybavenie/ });
  await pending.click();
  await expect(page).toHaveURL(/view=pending#centrum-pozornosti$/);
  await expect(pending).toHaveAttribute("aria-current", "page");
  const tips = sourceCounts.getByRole("link", { name: /^Tipy pre redakciu/ });
  await expect(tips).toBeVisible();
  const activeTipCount = Number((await tips.textContent())?.match(/\d+$/)?.[0] ?? 0);
  expect(activeTipCount).toBeGreaterThan(0);
  await tips.click();
  await expect(page).toHaveURL(/view=pending&source=NEWS_TIP#centrum-pozornosti$/);
  const resultStatus = page.getByRole("status").filter({ hasText: "Nájdené" });
  await expect(resultStatus).toContainText(new RegExp(`:\\s*${activeTipCount}\\b`));

  await page.goto("/admin/operations?view=pending&priority=HIGH");
  await expect(sourceCounts).toHaveCount(0);
  await expect(filter.getByLabel("Zdroj")).toBeVisible();
  await expect(filter.getByLabel("Priorita")).toHaveValue("HIGH");
});

test("editorial tips expose one active status filter when operated by keyboard", async ({ page }) => {
  const response = await page.goto("/admin/tipy", { waitUntil: "load" });
  expect(response?.ok()).toBe(true);
  const filters = page.getByRole("group", { name: "Filtrovať podľa stavu" });
  const all = filters.getByRole("button", { name: "Všetky", exact: true });
  const next = filters.getByRole("button", { name: "Nový", exact: true });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(next).toBeEnabled();
  await next.press("Enter");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await expect(filters.getByRole("button", { pressed: true })).toHaveCount(1);
  await all.press("Space");
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(next).toHaveAttribute("aria-pressed", "false");
});
