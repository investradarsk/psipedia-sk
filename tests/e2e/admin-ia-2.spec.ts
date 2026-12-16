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

test("workspace dashboard is responsive, accessible and has canonical queue links", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile-chromium";
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });

  const response = await page.goto("/admin", { waitUntil: "domcontentloaded" });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);

  await expect(page.getByRole("heading", { name: "Pracovný prehľad", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Na vybavenie", exact: true })).toBeVisible();
  await expect(page.locator("[data-admin-dashboard-shortcuts]")).toBeVisible();
  const dashboardOrder = await page.locator("#admin-priority-title, [data-admin-dashboard-shortcuts], #admin-community-title")
    .evaluateAll(nodes => nodes.map(node => node.id || "shortcuts"));
  expect(dashboardOrder).toEqual(["admin-priority-title", "admin-community-title", "shortcuts"]);

  const shortcuts = page.locator("[data-admin-dashboard-shortcuts]");
  await expect(shortcuts.getByRole("link")).toHaveText(["Články", "Redakčný kalendár", "Adresár", "Podujatia", "Médiá", "Štatistiky"]);
  await expect(shortcuts.getByRole("link", { name: "Redakčný kalendár" })).toHaveAttribute("href", "/admin/clanky/kalendar");
  await expect(shortcuts.getByRole("link", { name: "Médiá" })).toHaveAttribute("href", "/admin/media");
  await expect(shortcuts.getByRole("link", { name: "Štatistiky", exact: true })).toHaveAttribute("href", "/admin/nastavenia/statistiky");
  const priority = page.getByRole("region", { name: "Na vybavenie", exact: true });
  await expect(priority.getByRole("link", { name: /Všetky nevybavené/ })).toHaveAttribute("href", "/admin/operations?view=pending");
  const bell = page.getByRole("link", { name: /^Upozornenia:/ });
  await expect(bell).toBeVisible();
  const attentionCard = priority.locator('a[href="/admin/operations"]');
  if ((await bell.getAttribute("aria-label"))?.includes("žiadne neprečítané upozornenia")) {
    await expect(attentionCard).toHaveCount(0);
  } else {
    await expect(attentionCard).toBeVisible();
  }
  await expect(page.getByRole("link", { name: /Automatizácie na kontrolu/ })).toHaveCount(0);
  await expect(page.locator('a[href="/admin/automatizacie-gemini"][class*="linkCard"]')).toHaveAttribute("href", "/admin/automatizacie-gemini");
  await expect(page.getByRole("navigation", { name: "Ďalšie agendy" }).getByRole("link")).toHaveText(["Recenzie a testy", "Plemená", "Partneri"]);
  await expect(page.locator('a[href="/admin/operations?source=PARTNER_CLAIM_REVIEW"]')).toHaveAttribute("href", "/admin/operations?source=PARTNER_CLAIM_REVIEW");
  await expect(page.getByRole("link", { name: "Kvalita údajov →", exact: true })).toHaveCount(0);
  await expect(priority.getByRole("link", { name: /Kvalita údajov\s*0\s*návrhov/ })).toHaveCount(0);
  const completedQueues = page.locator("[data-admin-completed-queues]");
  if (await completedQueues.count()) {
    await expect(completedQueues.locator("summary")).toBeVisible();
    await completedQueues.locator("summary").click();
    await expect(completedQueues.locator('a[href^="/admin/operations?source="]').first()).toBeVisible();
  }

  const breadcrumb = page.getByRole("navigation", { name: "Drobečková navigácia" });
  await expect(breadcrumb.getByText("Pracovný prehľad", { exact: true })).toHaveAttribute("aria-current", "page");

  if (mobile) {
    const menuButton = page.getByRole("button", { name: "Menu", exact: true });
    await expect(menuButton).toBeVisible();
    await expect.poll(async () => {
      if (await menuButton.getAttribute("aria-expanded") !== "true") await menuButton.click();
      return menuButton.getAttribute("aria-expanded");
    }).toBe("true");
    const dialog = page.getByRole("dialog", { name: "Navigácia administrácie" });
    await expect(dialog).toBeVisible();

    const nav = dialog.getByRole("navigation", { name: "Redakčné moduly" });
    await expect(nav.getByRole("link", { name: "Pracovný prehľad", exact: true })).toHaveAttribute("aria-current", "page");
    for (const label of ["Služby pre psov ↗", "Pomoc psom ↗"]) {
      const publicLink = dialog.getByRole("link", { name: label });
      await expect(publicLink).toBeVisible();
      expect(await publicLink.evaluate((link) => link.getBoundingClientRect().height), `${label} touch target`).toBeGreaterThanOrEqual(44);
    }
    await expect(nav.getByRole("link", { name: "Tipy", exact: true })).toHaveAttribute("href", "/admin/tipy");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(menuButton).toBeFocused();
  } else {
    const nav = page.getByRole("navigation", { name: "Redakčné moduly" });
    await expect(page.locator("[data-admin-sidebar-shell]")).toHaveCSS("position", "sticky");
    await expect(nav).toHaveCSS("position", "static");
    await expect(nav).toHaveAttribute("data-admin-sidebar", "true");
    await expect(nav.getByRole("link", { name: "Pracovný prehľad", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav).toHaveAttribute("data-admin-hydrated", "true");
    const contentGroup = nav.getByRole("button", { name: "Redakcia", exact: true });
    await contentGroup.click();
    await expect(contentGroup).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link", { name: "Články", exact: true })).toBeVisible();
    await expect(page.locator(".site-header")).toBeHidden();
    await expect(page.locator(".site-footer")).toBeHidden();
    expect(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    const navBox = await nav.boundingBox();
    const headingBox = await page.getByRole("heading", { name: "Pracovný prehľad", exact: true }).boundingBox();
    expect(navBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    expect((navBox?.x ?? 0) + (navBox?.width ?? 0)).toBeLessThan(headingBox?.x ?? Infinity);
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);

  const suffix = mobile ? "mobile-390" : "desktop";
  await page.screenshot({
    path: `.e2e-artifacts/admin-ia-2/dashboard-${suffix}.png`,
    fullPage: true,
  });
});

test("admin logo navigates from content to the homepage without a blank screen", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") {
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.goto("/admin/clanky", { waitUntil: "domcontentloaded" });
  const brand = page.getByRole("link", { name: "Psipedia Admin – pracovný prehľad" });
  await expect(brand).toHaveAttribute("href", "/admin");
  await brand.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.getByRole("heading", { name: "Pracovný prehľad", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Na vybavenie" })).toBeVisible();
});

test("desktop admin navigation mounts only the active section and supports direct route changes", async ({ page }, info) => {
  test.skip(info.project.name === "mobile-chromium", "Desktop accordion check");
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  const nav = page.getByRole("navigation", { name: "Redakčné moduly" });
  await expect(nav).toHaveAttribute("data-admin-hydrated", "true");
  await expect(nav.getByRole("link", { name: "Pracovný prehľad", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Články", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "Redakcia", exact: true })).toHaveAttribute("aria-expanded", "false");

  await nav.getByRole("button", { name: "Redakcia", exact: true }).click();
  const articles = nav.getByRole("link", { name: "Články", exact: true });
  await expect(articles).toBeVisible();
  await expect(articles).toHaveAttribute("href", "/admin/clanky");
  await articles.click();
  await expect(page).toHaveURL(/\/admin\/clanky(?:\?|$)/);
  await expect(page.getByRole("heading", { name: "Články a novinky", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Články", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Upozornenia", exact: true })).toHaveCount(0);
});

test("legacy article-list URLs preserve filters and the explicit article route owns navigation state", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile-chromium";
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });

  const response = await page.goto("/admin?status=draft&query=canary&sort=title&direction=asc&page=2", {
    waitUntil: "domcontentloaded",
  });
  expect(response).not.toBeNull();
  expect(response?.status()).toBeLessThan(400);

  const url = new URL(page.url());
  expect(url.pathname).toBe("/admin/clanky");
  expect(url.searchParams.get("status")).toBe("draft");
  expect(url.searchParams.get("query")).toBe("canary");
  expect(url.searchParams.get("sort")).toBe("title");
  expect(url.searchParams.get("direction")).toBe("asc");
  expect(url.searchParams.get("page")).toBe("2");

  await expect(page.getByRole("heading", { name: "Články a novinky", exact: true })).toBeVisible();
  const filters = page.getByRole("search");
  await expect(filters.getByRole("textbox", { name: "Hľadať článok" })).toHaveValue("canary");
  await expect(filters.getByLabel("Stav")).toHaveValue("draft");
  await expect(filters.getByLabel("Zoradiť")).toHaveValue("title");
  await expect(filters.getByLabel("Smer")).toHaveValue("asc");

  const breadcrumb = page.getByRole("navigation", { name: "Drobečková navigácia" });
  await expect(breadcrumb.getByText("Články", { exact: true })).toHaveAttribute("aria-current", "page");

  if (mobile) {
    const menuButton = page.getByRole("button", { name: "Menu", exact: true });
    await expect.poll(async () => {
      if (await menuButton.getAttribute("aria-expanded") !== "true") await menuButton.click();
      return menuButton.getAttribute("aria-expanded");
    }).toBe("true");
    const dialog = page.getByRole("dialog", { name: "Navigácia administrácie" });
    const nav = dialog.getByRole("navigation", { name: "Redakčné moduly" });
    await expect(nav.getByRole("link", { name: "Články", exact: true })).toHaveAttribute("aria-current", "page");

    const firstLink = nav.getByRole("link", { name: "Pracovný prehľad", exact: true });
    await expect(firstLink).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Zatvoriť admin menu" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(firstLink).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menuButton).toBeFocused();
  } else {
    const nav = page.getByRole("navigation", { name: "Redakčné moduly" });
    await expect(nav.getByRole("link", { name: "Články", exact: true })).toHaveAttribute("aria-current", "page");
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAxeClean(page);
});

test("V3 all six navigation groups, focus and header actions work at 1440px, 390px and 320px", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile-chromium";
  for (const width of mobile ? [390, 320] : [1440]) {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/admin/operations", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("admin-notification-bell")).toBeVisible();
    await expect(page.getByRole("link", { name: "Návrat na Psipedia.sk" })).toBeVisible();
    if (!mobile) await expect(page.getByRole("link", { name: "Odhlásiť" })).toBeVisible();
    const groups = ["Prehľad", "Redakcia", "Profily", "Partneri", "Kvalita a automatizácie", "Systém"];
    let nav = page.getByRole("navigation", { name: "Redakčné moduly" });
    if (mobile) {
      const menu = page.getByRole("button", { name: "Menu", exact: true });
      const bell = page.getByTestId("admin-notification-bell");
      const back = page.getByRole("link", { name: "Návrat na Psipedia.sk" });
      await expect(bell).toBeInViewport();
      const [menuBox, bellBox, backBox] = await Promise.all([menu.boundingBox(), bell.boundingBox(), back.boundingBox()]);
      expect(menuBox && bellBox && backBox).toBeTruthy();
      // Visibility alone is insufficient: an absolutely positioned drawer
      // trigger can cover a visible, keyboard-focusable notification icon.
      expect((backBox?.x ?? 0) + (backBox?.width ?? 0)).toBeLessThanOrEqual((bellBox?.x ?? 0) + 1);
      expect((bellBox?.x ?? 0) + (bellBox?.width ?? 0)).toBeLessThanOrEqual((menuBox?.x ?? 0) + 1);
      await expect.poll(async () => {
        if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
        return menu.getAttribute("aria-expanded");
      }).toBe("true");
      const dialog = page.getByRole("dialog", { name: "Navigácia administrácie" });
      await expect(dialog.getByRole("group", { name: "Používateľ administrácie" })).toBeVisible();
      await expect(dialog.getByRole("link", { name: "Odhlásiť" })).toBeVisible();
      nav = dialog.getByRole("navigation", { name: "Redakčné moduly" });
    } else {
      await expect(nav).toHaveAttribute("data-admin-hydrated", "true");
    }
    for (const label of groups) {
      const group = nav.locator(`[data-admin-nav-group="${label}"]`);
      await expect(group).toHaveCount(1);
      if (!mobile) {
        if (label === "Prehľad") {
          // From /admin/operations the overview header navigates home,
          // while the currently active group's links remain expanded.
          const overview = group.getByRole("link", { name: "Prejsť na pracovný prehľad" });
          await expect(overview).not.toHaveAttribute("aria-expanded", /.+/);
        } else {
          const button = group.getByRole("button", { name: label, exact: true });
          if (await button.getAttribute("aria-expanded") !== "true") {
            await button.focus();
            await page.keyboard.press("Enter");
          }
          await expect(button).toHaveAttribute("aria-expanded", "true");
        }
      }
      await expect(group.getByRole("link").first()).toBeVisible();
      if (label === "Prehľad") {
        await expect(nav.getByRole("link", { name: "Upozornenia", exact: true })).toHaveAttribute("href", "/admin/operations");
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectAxeClean(page);
    if (mobile) {
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Navigácia administrácie" })).toHaveCount(0);
    }
  }
});

test("compact finish 02: actual pages across four breakpoints, no horizontal overflow", async ({ page }, info) => {
  // Real routes, not the isolated demo editor. CI's local D1 is disposable;
  // snapshots of content requiring production data can still appear empty.
  const widths = info.project.name === "mobile-chromium" ? [390, 320] : [1440, 768];
  const routes = ["/admin", "/admin/kvalita", "/admin/operations", "/admin/pomoc-psom"] as const;
  for (const width of widths) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
    for (const route of routes) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status(), route + " should render from PR code").toBe(200);
      // A streamed route may briefly contain both its loading fallback and the real shell.
      // Wait for the actual admin content before checking layout or taking screenshots.
      const main = page.locator("main#obsah[data-admin-shell]");
      await expect(main).toBeVisible();
      await expect(page.locator("main#obsah:visible")).toHaveCount(1);
      await expect(page.locator("[data-admin-workspace]")).toBeVisible();
      await expect.poll(async () => page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      ), { message: route + " overflows at " + width + "px" }).toBe(true);
      await page.screenshot({
        path: ".e2e-artifacts/admin-ia-2/compact-finish-02-" +
          route.replaceAll("/", "-").replace(/^-/, "") + "-" + width + ".png",
        fullPage: true,
        animations: "disabled",
      });
    }
  }
});

test("compact finish 02: specialized admin screens have rendered before-merge evidence", async ({ page }, info) => {
  // Screenshot the actual admin routes affected by standalone CSS modules.
  // Isolated local D1 may contain no records: screenshot geometry is valid,
  // but populated-list acceptance still needs separate realistic fixtures.
  const width = info.project.name === "mobile-chromium" ? 390 : 1440;
  const routes = [
    "/admin/mapy",
    "/admin/recenzie-profilov",
    "/admin/partners",
    "/admin/organizacie",
    "/admin/podujatia",
    "/admin/plemena",
    "/admin/sluzby-pre-psov",
  ] as const;
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  for (const route of routes) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), route + " should render from PR code").toBe(200);
    await expect(page.locator("#obsah")).toBeVisible();
    await expect(page.locator("[data-admin-workspace]")).toBeVisible();
    await expect.poll(async () => page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ), { message: route + " should have no document overflow at " + width + "px" }).toBe(true);
    await page.screenshot({
      path: ".e2e-artifacts/admin-ia-2/compact-finish-02-special-" +
        route.replaceAll("/", "-").replace(/^-/, "") + "-" + width + ".png",
      fullPage: true,
      animations: "disabled",
    });
  }
});

test("step 6: compact topbar, drawer and navigation remain collision-free", async ({ page }, info) => {
  const widths = info.project.name === "mobile-chromium" ? [320, 375, 390, 430] : [768, 1440];
  const response = await page.goto("/admin/operations", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    const header = page.locator("[data-admin-topbar]");
    const search = page.locator("[data-admin-quick-nav-trigger]");
    const tour = page.locator("[data-admin-tour-trigger]");
    const bell = page.getByTestId("admin-notification-bell");
    const web = page.getByRole("link", { name: "Návrat na Psipedia.sk" });
    for (const [control, minHeight] of [
      [search, width <= 820 ? 44 : 38],
      [tour, width <= 820 ? 44 : 38],
      [bell, 44],
      [web, 44],
    ] as const) {
      await expect(control).toBeInViewport();
      expect(await control.evaluate(el => el.getBoundingClientRect().height), "V5 control target at " + width)
        .toBeGreaterThanOrEqual(minHeight - 0.5);
    }
    await expect(header).toHaveCSS("position", "sticky");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);

    if (width <= 1100) {
      const menu = page.getByRole("button", { name: "Menu", exact: true });
      await expect(menu).toBeInViewport();
      expect(await menu.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(44);
      const bellBox = await bell.boundingBox();
      const menuBox = await menu.boundingBox();
      expect(bellBox && menuBox).toBeTruthy();
      expect((bellBox?.x ?? 0) + (bellBox?.width ?? 0), "bell must not hide under menu at " + width)
        .toBeLessThanOrEqual((menuBox?.x ?? 0) + 1);

      await menu.click();
      const dialog = page.getByRole("dialog", { name: "Navigácia administrácie" });
      await expect(dialog).toBeVisible();
      const drawerBox = await dialog.boundingBox();
      expect(drawerBox).not.toBeNull();
      expect(drawerBox?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((drawerBox?.x ?? 0) + (drawerBox?.width ?? 0)).toBeLessThanOrEqual(width + 1);
      await expect(dialog.getByRole("link", { name: "Odhlásiť" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(menu).toBeFocused();
    } else {
      const sidebar = page.locator("[data-admin-sidebar]");
      await expect(sidebar).toBeVisible();
      await expect(sidebar).toHaveCSS("overflow-y", "auto");
      expect(await sidebar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await page.screenshot({
      path: ".e2e-artifacts/admin-ia-2/step6-shell-" + width + ".png",
      animations: "disabled",
      fullPage: true,
    });
  }
});


test("V6-04 all five profile lists share one compact navigation and correct creation action", async ({ page }, info) => {
  const width = info.project.name === "mobile-chromium" ? 390 : 1440;
  await page.setViewportSize({ width, height: 850 });
  const routes = [
    ["/admin/adresar", "Služby a prevádzky"],
    ["/admin/adopcie", "Adopcie"],
    ["/admin/stratene-najdene", "Stratené a nájdené psy"],
    ["/admin/organizacie", "Organizácie a útulky"],
    ["/admin/pomoc", "Ostatná pomoc"],
  ] as const;
  await page.goto(routes[0][0], { waitUntil: "domcontentloaded" });
  for (const [route, label] of routes) {
    const tabs = page.getByRole("navigation", { name: "Typy profilov" });
    await expect(tabs).toHaveCount(1);
    await expect(tabs.getByRole("link")).toHaveCount(5);
    await tabs.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(route + "$"));
    await expect(tabs.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("[data-admin-profile-create]")).toHaveAttribute("href", route + "/novy");
    await expect(page.locator("[data-admin-list-filters]")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    if (width === 390) {
      for (const link of await tabs.getByRole("link").all()) {
        expect(await link.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: ".e2e-artifacts/admin-ia-2/v6-04-" + route.split("/").at(-1) + "-" + width + ".png", fullPage: true, animations: "disabled" });
  }
});


test("V6-05 compact profile tables remain usable at 320px and desktop", async ({ page }, info) => {
  const widths = info.project.name === "mobile-chromium" ? [320, 390] : [1440];
  const routes = ["/admin/adresar", "/admin/adopcie", "/admin/stratene-najdene", "/admin/organizacie", "/admin/pomoc", "/admin/pomoc-psom?category=utulky", "/admin/pomoc-psom?category=organizacie", "/admin/pomoc-psom?category=zbierky"];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 });
    for (const route of routes) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status(), route).toBe(200);
      await expect(page.locator("[data-admin-list-filters]")).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
      if (width <= 390) {
        for (const link of await page.locator("[data-admin-profile-types] a").all()) {
          expect(await link.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
        }
      }
      await page.screenshot({ path: ".e2e-artifacts/admin-ia-2/v6-05-" + route.replace(/[^a-z0-9]+/gi, "-") + "-" + width + ".png", fullPage: true, animations: "disabled" });
    }
  }
});


test("V6-06 one quality workspace on desktop and mobile", async ({ page }, info) => {
  const widths = info.project.name === "mobile-chromium" ? [320, 390] : [1440];
  const routes = [
    ["/admin/kvalita", "Nálezy na schválenie"],
    ["/admin/kvalita/prehlad", "Chýbajúce polia"],
    ["/admin/kvalita/seo", "SEO audit"],
    ["/admin/kontrola-odkazov", "Kontrola odkazov"],
  ] as const;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(routes[0][0], { waitUntil: "domcontentloaded" });
    for (const [route, label] of routes) {
      const tabs = page.locator("[data-admin-quality-tabs]");
      await expect(tabs).toHaveCount(1);
      await expect(tabs.getByRole("link")).toHaveCount(4);
      await tabs.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(route + "$"));
      await expect(tabs.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
      if (width <= 390) {
        for (const link of await tabs.getByRole("link").all()) {
          expect(await link.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
        }
      }
      await page.screenshot({ path: ".e2e-artifacts/admin-ia-2/v6-06-" + route.replace(/[^a-z0-9]+/gi, "-") + "-" + width + ".png", fullPage: true, animations: "disabled" });
    }
  }
});


test("V6-07 dashboard shortcuts and guarded Ctrl+K return use canonical routes", async ({ page }, info) => {
  const mobile = info.project.name === "mobile-chromium";
  await page.setViewportSize({ width: mobile ? 390 : 1440, height: 850 });
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  // The streaming dashboard can expose links before the Admin router hydrates.
  await expect(page.locator("[data-admin-sidebar]")).toHaveAttribute("data-admin-hydrated", "true");
  const shortcuts = page.locator("[data-admin-dashboard-shortcuts]");
  await expect(shortcuts.getByRole("link", { name: "Adresár", exact: true })).toHaveAttribute("href", "/admin/adresar");
  await expect(shortcuts.locator('a[href="/admin/sluzby-pre-psov"], a[href="/admin/pomoc-psom"]')).toHaveCount(0);
  await shortcuts.getByRole("link", { name: "Adresár", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/adresar$/);
  // The URL can commit before the mobile menu hydrates on a document fallback.
  // Wait for the existing hydration signal before interacting, as in the desktop checks.
  await expect(page.locator("[data-admin-sidebar]")).toHaveAttribute("data-admin-hydrated", "true");
  const menuDialog = page.getByRole("dialog", { name: "Navigácia administrácie" });
  if (mobile) {
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await expect(menu).toBeVisible();
    await expect.poll(async () => {
      if (await menu.getAttribute("aria-expanded") !== "true") await menu.click();
      return menu.getAttribute("aria-expanded");
    }).toBe("true");
    await expect(menuDialog).toBeVisible();
  }
  const nav = (mobile ? menuDialog : page).getByRole("navigation", { name: "Redakčné moduly" });
  await expect(nav.getByRole("link", { name: "Všetky profily", exact: true })).toHaveAttribute("aria-current", "page");
  if (mobile) {
    await page.keyboard.press("Escape");
    await expect(menuDialog).toHaveCount(0);
  }
  const quickTrigger = page.locator("[data-admin-quick-nav-trigger]");
  await expect(quickTrigger).toHaveAttribute("data-admin-hydrated", "true");
  await expect(quickTrigger).toBeEnabled();
  if (mobile) await quickTrigger.click();
  else await page.keyboard.press("Control+k");
  const palette = page.locator("[data-admin-quick-navigation]");
  await expect(palette).toBeVisible();
  const overview = palette.getByRole("option", { name: /Pracovný prehľad/ });
  await expect(overview).toBeVisible();
  await page.evaluate(() => {
    window.addEventListener("psipedia:admin-navigation-intent", event => event.preventDefault(), { once: true });
  });
  await overview.click();
  await expect(page).toHaveURL(/\/admin\/adresar$/);
  await expect(palette).toBeVisible();
  await overview.click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  await expect(page.getByRole("heading", { name: "Pracovný prehľad", exact: true })).toBeVisible();
  await page.screenshot({ path: ".e2e-artifacts/admin-ia-2/v6-07-overview-" + (mobile ? "390" : "1440") + ".png", fullPage: true, animations: "disabled" });
});


test("V6-09 retained Notion workspace is read-only and no longer exposes profile transfer", async ({ page }, info) => {
  const width=info.project.name==="mobile-chromium"?390:1440;
  await page.setViewportSize({width,height:900});
  const methods:string[]=[];
  let retiredRequests=0;
  await page.route("**/api/admin/notion-manual-transfer**",async route=>{
    retiredRequests++;
    await route.abort();
  });
  await page.route("**/api/admin/notion-sync-overview",async route=>{
    methods.push(route.request().method());
    await route.fulfill({json:{
      readOnly:true,basis:"EXISTING_D1_MAPPING_HISTORY",liveNotionStatus:"UNKNOWN",
      checkedAt:"2026-11-24T12:00:00Z",preflight:[],
      rows:[
        {area:"articles",label:"Články",status:"RECORDED",evidence:"MAPPINGS",count:17,lastMappingAt:null,pendingCount:2,pendingBasis:"EDITORIAL_OUTBOX"},
        {area:"facebook-images",label:"Facebook obrázky",status:"EMPTY",evidence:"LINKED_POSTS",count:0,lastMappingAt:null,pendingCount:null,pendingBasis:"NOT_RECORDED"},
        {area:"service-catalog",label:"Katalóg služieb V3",status:"UNKNOWN",evidence:"VERIFIED_ATTEMPTS",count:null,lastMappingAt:null,pendingCount:null,pendingBasis:"NOT_RECORDED"},
      ],
    }});
  });
  const response=await page.goto("/admin/nastavenia/notion",{waitUntil:"domcontentloaded"});
  expect(response?.status()).toBe(200);
  const tabs=page.getByRole("tablist",{name:"Pracovisko Notion"});
  await expect(tabs.getByRole("tab",{name:"Manuálny prenos",exact:true})).toHaveCount(0);
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  const status=tabs.getByRole("tab",{name:"Stav synchronizácie",exact:true});
  await expect(status).toBeEnabled();
  await status.click();
  const panel=page.getByRole("region",{name:"Stav synchronizácie Psipedia ↔ Notion"});
  await expect(panel.getByRole("row")).toHaveCount(4);
  await expect(panel.getByRole("cell",{name:"Články",exact:true})).toBeVisible();
  await expect(panel.getByRole("cell",{name:"Facebook obrázky",exact:true})).toBeVisible();
  await expect(panel.getByRole("cell",{name:"Katalóg služieb V3",exact:true})).toBeVisible();
  await expect(panel.getByText("2 v redakčnom outboxe")).toBeVisible();
  await expect(panel.getByText("Neznámy",{exact:true})).toBeVisible();
  expect(methods.length).toBeGreaterThan(0);
  expect(methods.every(method=>method==="GET")).toBe(true);
  expect(retiredRequests).toBe(0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  await page.screenshot({path:".e2e-artifacts/admin-ia-2/v6-09-notion-retained-overview-"+width+".png",fullPage:true,animations:"disabled"});
});

test("V6-08 retained read-only Notion diagnostics report unavailable evidence without claiming success", async ({ page }, info) => {
  const widths=info.project.name==="mobile-chromium"?[320,390]:[1440];
  const methods:string[]=[];
  let retiredRequests=0;
  await page.route("**/api/admin/notion-data-quality-audit",async route=>{
    retiredRequests++;
    await route.abort();
  });
  await page.route("**/api/admin/notion-sync-overview",async route=>{
    methods.push(route.request().method());
    await route.fulfill({status:503,json:{error:"D1_UNAVAILABLE"}});
  });
  for(const width of widths){
    await page.setViewportSize({width,height:900});
    const response=await page.goto("/admin/nastroje/notion-audit",{waitUntil:"domcontentloaded"});
    expect(response?.status()).toBe(200);
    const panel=page.getByRole("region",{name:"Chyby a čakajúce prenosy"});
    await expect(panel.getByRole("alert")).toContainText("Prehľad sa nepodarilo načítať.");
    await expect(panel.getByText("Len na čítanie",{exact:true})).toBeVisible();
    await expect(panel.getByRole("table")).toHaveCount(0);
    await expect(panel.getByRole("button",{name:"Spustiť kontrolu prvých 100"})).toHaveCount(0);
    const refresh=panel.getByRole("button",{name:"Obnoviť prehľad"});
    await expect(refresh).toBeEnabled();
    const before=methods.length;
    await refresh.click();
    await expect.poll(()=>methods.length).toBeGreaterThan(before);
    await expect(panel.getByRole("alert")).toContainText("Prehľad sa nepodarilo načítať.");
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
    await page.screenshot({path:".e2e-artifacts/admin-ia-2/v6-08-notion-overview-unavailable-"+width+".png",fullPage:true,animations:"disabled"});
  }
  expect(methods.length).toBeGreaterThanOrEqual(widths.length*2);
  expect(methods.every(method=>method==="GET")).toBe(true);
  expect(retiredRequests).toBe(0);
});
