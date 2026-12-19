import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const CONSENT_KEY = "psipedia-cookie-consent";

async function gotoPublic(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(response, `No response for ${path}`).not.toBeNull();
  expect(response?.status(), `${path} returned HTTP ${response?.status()}`).toBeLessThan(400);
  await expect(page.locator("main#obsah")).toBeVisible();
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(dimensions.document, `${label}: document overflow`).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.body, `${label}: body overflow`).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function expectAxeSeriousCriticalClean(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter(
    (item) => item.impact === "critical" || item.impact === "serious",
  );
  expect(violations, `${label}: serious/critical Axe violations\n${JSON.stringify(violations, null, 2)}`).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(([key]) => localStorage.setItem(key, "necessary"), [CONSENT_KEY]);
});

test("homepage section CTAs follow their content and photo surfaces stay square", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoPublic(page, "/");

  for (const key of ["latest", "steniatka", "starostlivost", "aktivity", "help"]) {
    const section = key === "latest"
      ? page.locator("[data-home-latest]")
      : page.locator(`[data-home-editorial="${key}"]`);
    const cta = section.locator(`[data-home-section-cta="${key}"]`);
    await expect(cta).toBeVisible();
    expect(await section.evaluate((node, ctaKey) => {
      const ctaNode = node.querySelector(`[data-home-section-cta="${ctaKey}"]`);
      const candidates = Array.from(node.children).filter((child) => child !== ctaNode);
      const content = candidates.at(-1);
      return Boolean(content && ctaNode && (content.compareDocumentPosition(ctaNode) & Node.DOCUMENT_POSITION_FOLLOWING));
    }, key)).toBe(true);
  }

  // Veterinarians are now a right-column sidebar with its own action below the rows.
  const vetSidebar = page.locator(".home-magazine-sidebar-block")
    .filter({ has: page.getByRole("heading", { name: "Veterinári", exact: true }) });
  await expect(vetSidebar.locator("[data-home-veterinarians], [data-home-veterinarians-empty]")).toBeVisible();
  await expect(vetSidebar.locator('a.home-magazine-sidebar-action[href="/adresar/veterinari"]')).toBeVisible();

  const hero = page.locator("[data-home-hero] .hero-card");
  await expect(hero.locator("img.hero-image")).toBeVisible();
  expect(await hero.evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
  expect(await hero.locator("img.hero-image").evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
  await page.screenshot({ path: ".e2e-artifacts/public-polish-v2/home-1440.png", fullPage: true });
});

test("editorial landing polish is responsive at 1440, 1920 and 390", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Viewport matrix runs once.");

  for (const viewport of [
    { width: 1440, height: 900, label: "1440" },
    { width: 1920, height: 1080, label: "1920" },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await gotoPublic(page, "/steniatka");
    await expectNoHorizontalOverflow(page, `/steniatka at ${viewport.width}px`);
    const groupedTopics = page.locator("[data-section-article-group]");
    expect(await groupedTopics.count()).toBeGreaterThan(1);
    // Topic groups may legitimately have no image or published articles; the
    // heading and category link must still be available to every visitor.
    await expect(groupedTopics.first().locator("h3 a")).toBeVisible();
    await expect(groupedTopics.first().locator("[data-section-content-list]")).toBeVisible();
    expect(await groupedTopics.first().locator("[data-article-list-item]").count()).toBeLessThanOrEqual(2);
    const carousel = page.locator("[data-section-next-carousel]");
    await expect(carousel).toBeVisible();
    expect(await carousel.locator("[data-section-next-card]").count()).toBe(3);
    expect(await carousel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expectAxeSeriousCriticalClean(page, `/steniatka at ${viewport.width}px`);
    await page.screenshot({ path: `.e2e-artifacts/public-polish-v2/steniatka-${viewport.label}.png`, fullPage: true });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await gotoPublic(page, "/starostlivost");
  await expectNoHorizontalOverflow(page, "/starostlivost at 390px");
  const mobileCarousel = page.locator("[data-section-next-carousel]");
  const dimensions = await mobileCarousel.evaluate((element) => {
    const first = element.querySelector<HTMLElement>("[data-section-next-card]");
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      cardWidth: first?.getBoundingClientRect().width ?? 0,
    };
  });
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
  expect(dimensions.cardWidth).toBeGreaterThan(dimensions.clientWidth * 0.95);
  expect(dimensions.cardWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
  await expectAxeSeriousCriticalClean(page, "/starostlivost at 390px");
  await page.screenshot({ path: ".e2e-artifacts/public-polish-v2/starostlivost-390.png", fullPage: true });
});

test("desktop header uses a balanced masthead plus dedicated navigation band", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Explicit desktop viewport matrix runs once.");

  for (const width of [1200, 1280, 1351, 1363, 1440, 1480, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoPublic(page, "/");
    await expectNoHorizontalOverflow(page, `header ${width}`);

    const masthead = page.locator("[data-header-masthead]");
    const navBand = page.locator("[data-header-nav-band]");
    await expect(masthead).toBeVisible();
    await expect(navBand).toBeVisible();

    const geometry = await page.locator(".site-header").evaluate((header) => {
      const mastheadNode = header.querySelector("[data-header-masthead]")?.getBoundingClientRect();
      const navBandNode = header.querySelector("[data-header-nav-band]")?.getBoundingClientRect();
      const brand = header.querySelector("[data-header-brand]")?.getBoundingClientRect();
      const menu = header.querySelector(".desktop-nav");
      const nav = menu?.getBoundingClientRect();
      const items = Array.from(menu?.children ?? [], (item) => {
        const { left, right, width } = item.getBoundingClientRect();
        return { label: item.querySelector("a")?.textContent ?? item.textContent, left, right, width };
      });
      const actions = header.querySelector(".header-actions")?.getBoundingClientRect();
      return mastheadNode && navBandNode && brand && nav && actions ? {
        mastheadLeft: mastheadNode.left,
        mastheadRight: mastheadNode.right,
        mastheadBottom: mastheadNode.bottom,
        navBandTop: navBandNode.top,
        navBandBottom: navBandNode.bottom,
        brandLeft: brand.left,
        actionsRight: actions.right,
        navLeft: nav.left,
        navRight: nav.right,
        items,
      } : null;
    });

    expect(geometry, `header geometry missing at ${width}`).not.toBeNull();
    expect(geometry!.brandLeft).toBeGreaterThanOrEqual(geometry!.mastheadLeft - 1);
    expect(geometry!.actionsRight).toBeLessThanOrEqual(geometry!.mastheadRight + 1);
    expect(geometry!.navBandTop).toBeGreaterThanOrEqual(geometry!.mastheadBottom - 1);
    expect(geometry!.navBandBottom - geometry!.navBandTop).toBeGreaterThanOrEqual(42);
    expect(geometry!.navLeft).toBeGreaterThanOrEqual(0);
    expect(geometry!.navRight).toBeLessThanOrEqual(width + 1);
    expect(geometry!.items.length).toBeGreaterThan(0);
    for (const item of geometry!.items) {
      expect(item.width, `${width}px: ${item.label} missing`).toBeGreaterThan(0);
      expect(item.left, `${width}px: ${item.label} exceeds the left edge`).toBeGreaterThanOrEqual(geometry!.navLeft - 1);
      expect(item.right, `${width}px: ${item.label} exceeds the right edge`).toBeLessThanOrEqual(geometry!.navRight + 1);
    }
    await page.locator(".site-header").screenshot({ path: `.e2e-artifacts/public-polish-v2/header-${width}.png` });
  }

  for (const width of [1199, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoPublic(page, "/");
    await expect(page.locator("[data-header-nav-band]")).toBeHidden();
    await page.getByRole("button", { name: "Otvoriť menu", exact: true }).click();
    const mobileNav = page.getByRole("navigation", { name: "Mobilná navigácia" });
    await expect(mobileNav.getByRole("link", { name: "Recenzie a testy", exact: true })).toBeVisible();
  }
});

test("representative public routes fit 390px, preserve images, and are Axe-clean", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Exact 390px matrix runs once.");
  await page.setViewportSize({ width: 390, height: 844 });

  const routes = [
    { path: "/", label: "home" },
    { path: "/clanky", label: "articles" },
    { path: "/podujatia", label: "events" },
    { path: "/pomoc-psom", label: "help" },
    { path: "/adresar", label: "directory" },
  ];
  for (const route of routes) {
    await gotoPublic(page, route.path);
    await expectNoHorizontalOverflow(page, `${route.path} at 390px`);
    await expectAxeSeriousCriticalClean(page, `${route.path} at 390px`);
    await page.screenshot({ path: `.e2e-artifacts/public-polish-v2/${route.label}-390.png`, fullPage: true });
  }

  await gotoPublic(page, "/clanky");
  const firstArticle = page.locator("[data-article-list-item]").first();
  if (await firstArticle.count()) {
    const href = await firstArticle.getAttribute("href");
    expect(href).toBeTruthy();
    if (await firstArticle.locator("[data-article-image] img").count()) {
      expect(await firstArticle.locator("[data-article-image]").evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
    }
    await gotoPublic(page, href!);
    const heroImage = page.locator(".article-hero-image");
    if (await heroImage.count()) {
      expect(await heroImage.evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
      expect(await heroImage.locator("xpath=..").evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
    }
    await expectNoHorizontalOverflow(page, `${href} at 390px`);
    await expectAxeSeriousCriticalClean(page, `${href} at 390px`);
  }

  await gotoPublic(page, "/podujatia");
  const imageEvent = page.locator('[data-event-card][data-event-has-image="true"]').first();
  if (await imageEvent.count()) {
    await expect(imageEvent.locator("img")).toBeVisible();
    expect(await imageEvent.locator("img").evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
    expect(await imageEvent.locator("img").locator("xpath=..").evaluate((node) => getComputedStyle(node).borderRadius)).toBe("0px");
  }
});
