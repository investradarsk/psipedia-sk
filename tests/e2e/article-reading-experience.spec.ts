import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test("legacy canicross article permanently redirects to a published, non-looping canonical article", async ({ request }) => {
  const oldPath = "/aktivity/canicross-so-psom-ako-zacat-aku-vybavu-potrebujete-a-ako-trenovat-bezpecne";
  const canonicalPath = "/aktivity/canicross-so-psom-ako-zacat";
  for (const suffix of ["", "?utm_source=facebook"]) {
    const response = await request.get(oldPath + suffix, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    const location = new URL(response.headers()["location"] ?? "", response.url());
    expect(location.origin).toBe(new URL(response.url()).origin);
    expect(location.pathname).toBe(canonicalPath);
    const target = await request.get(location.href, { maxRedirects: 0 });
    expect(target.status(), "the destination must be published and must not redirect again").toBe(200);
    expect(await target.text()).toContain("E2E canicross – kanonický článok");
  }
  const sports = await request.get("/aktivity/psie-sporty", { maxRedirects: 0 });
  expect(sports.status()).toBe(200);
  const sportsHtml = await sports.text();
  expect(sportsHtml).toContain('href="' + canonicalPath + '"');
  expect(sportsHtml).not.toContain('href="' + oldPath + '"');
});

const mobileReadingSize = 17;
const desktopReadingSize = 18;
const readingLeading = 1.7;
const readingMeasure = 760;
const readingColor = "rgb(36, 36, 36)";
const readingFont = /^"?Psipedia Inter"?,/;
const mobileShellGutter = 12;
const mobileReadingInset = 4;

const cases = [
  {
    id: "bikejoring",
    path: "/aktivity/bikejoring-so-psom-kompletny-sprievodca-od-prveho-treningu-az-po-preteky-na-slovensku",
    title: "Bikejoring so psom: kompletný sprievodca od prvého tréningu až po preteky na Slovensku",
    toc: true,
    updated: false,
    hasImage: true,
  },
  {
    id: "stimulus-control",
    path: "/aktivity/stimulus-control-u-psa",
    title: "Stimulus control: kedy pes povel naozaj ovláda",
    toc: true,
    updated: false,
    hasImage: true,
  },
  {
    id: "granule",
    path: "/starostlivost/ako-vybrat-granule-bez-marketingovych-mytov",
    title: "Ako vybrať granule bez marketingových mýtov",
    toc: true,
    updated: true,
    hasImage: true,
  },
  {
    id: "no-image",
    path: "/starostlivost/e2e-clanok-bez-obrazka",
    title: "E2E článok bez hero obrázka",
    toc: false,
    updated: false,
    hasImage: false,
  },
] as const;

const productionReferenceCases = [
  { id: "zubna-hygiena", path: "/starostlivost/ako-cistit-psovi-zuby" },
  { id: "nosework", path: "/aktivity/nosework" },
  { id: "prvy-den-steniatka", path: "/steniatka/prvy-den-so-steniatkom-doma" },
] as const;

async function expectNoSeriousAccessibilityViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .include("main#obsah")
    // Third-party YouTube/Vimeo player DOM is outside Psipedia's control.
    // The host iframe contract is covered separately below.
    .exclude(".article-block-embed iframe")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
}

test("article feedback never carries a draft or success to a different article", async ({ page }) => {
  const bike = cases[0], stimulus = cases[1];
  const requests: { articlePath: string; helpful: boolean; missingText: string }[] = [];
  // No feedback, notification or editorial row is written, even in the local fixture.
  await page.route("**/api/article-feedback", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, contentType: "application/json", body: '{"success":true}' });
  });
  await page.goto(stimulus.path, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: stimulus.title, level: 1 })).toBeVisible();
  const feedback = page.locator(".article-feedback");
  const no = feedback.getByRole("button", { name: "Nie", exact: true });
  const missing = feedback.getByRole("textbox");
  // A click can occur before hydration; retry the idempotent expansion.
  await expect(async () => {
    await no.click();
    await expect(feedback.locator("#article-feedback-missing")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await feedback.locator("#article-feedback-missing").fill("Podnet patriaci iba k stimulus control.");
  await expect(missing.first()).toHaveValue("Podnet patriaci iba k stimulus control.");
  const bikeLink = page.locator('.related-section a[data-article-list-item][href="' + bike.path + '"]');
  await expect(bikeLink).toBeVisible();
  await bikeLink.click();
  await expect(page.getByRole("heading", { name: bike.title, level: 1 })).toBeVisible();
  await expect(feedback.locator("#article-feedback-missing")).toHaveCount(0);
  await expect(no).not.toHaveClass(/is-active/);
  expect(requests).toEqual([]);

  await no.click();
  await expect(feedback.locator("#article-feedback-missing")).toHaveValue("");
  await feedback.locator("#article-feedback-missing").fill("Nový podnet iba k bikejoringu.");
  await feedback.getByRole("button", { name: "Odoslať odpoveď" }).click();
  await expect(feedback.getByRole("status")).toContainText("Ďakujeme");
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ articlePath: bike.path, helpful: false, missingText: "Nový podnet iba k bikejoringu." });

  const stimulusLink = page.locator('.article-related-photo-card a[href="' + stimulus.path + '"]');
  await expect(stimulusLink).toBeVisible();
  await stimulusLink.click();
  await expect(page.getByRole("heading", { name: stimulus.title, level: 1 })).toBeVisible();
  await expect(feedback.getByRole("status")).toHaveCount(0);
  await expect(no).toBeVisible();
  await expect(no).not.toHaveClass(/is-active/);
  expect(requests).toHaveLength(1);
});

// A production screenshot is optional evidence, not a reliable required-PR check.
// External production navigation can hang the Playwright browser despite the
// per-navigation timeout; local article assertions remain mandatory on PRs.
function shouldCaptureProductionBaseline() {
  return process.env.ARTICLE_UX_CAPTURE_PRODUCTION === "1" && process.env.GITHUB_EVENT_NAME !== "pull_request";
}

async function captureProductionBaseline(page: Page, path: string, output: string) {
  if (!shouldCaptureProductionBaseline()) return;
  try {
    const response = await page.goto(`https://psipedia.sk${path}`, {
      waitUntil: "domcontentloaded",
      timeout: 15_000,
    });
    if (!response?.ok()) {
      console.warn(`[article-ux] production baseline unavailable for ${path}: HTTP ${response?.status() ?? "unknown"}`);
      return;
    }
    await page.waitForLoadState("load", { timeout: 5_000 }).catch(() => undefined);
    // Production can keep loading external images indefinitely. Baseline capture
    // is best-effort evidence, not an assertion about the local article UX.
    // Bound each screenshot so six captures cannot exhaust the test budget.
    await page.screenshot({ path: output, timeout: 8_000, animations: "disabled" });
  } catch (error) {
    console.warn(
      `[article-ux] production baseline unavailable for ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function expectAnchorClearsStickyHeader(page: Page, href: string) {
  const id = decodeURIComponent(href.replace(/^#/, ""));
  const target = page.locator(`#${id}`);
  await target.waitFor({ state: "visible" });
  const metrics = await target.evaluate((node) => {
    const header = document.querySelector<HTMLElement>(".site-header");
    return {
      top: node.getBoundingClientRect().top,
      headerHeight: header?.getBoundingClientRect().height ?? 0,
    };
  });
  expect(metrics.top).toBeGreaterThanOrEqual(metrics.headerHeight + 8);
}

async function expectSemanticArticleHeadings(page: Page) {
  const levels = await page.locator(".article-prose h2, .article-prose h3").evaluateAll((headings) =>
    headings.map((heading) => Number(heading.tagName.slice(1))),
  );
  let previous = 1;
  for (const level of levels) {
    expect(level).toBeGreaterThanOrEqual(2);
    expect(level).toBeLessThanOrEqual(3);
    expect(level - previous).toBeLessThanOrEqual(1);
    previous = level;
  }
}

test.beforeEach(async ({ page, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});


for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`favorites can remove available and unavailable bookmarks on ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const existing = "e2e-clanok-bez-obrazka";
    const missing = "e2e-archived-bookmark-does-not-exist";
    await page.addInitScript(({ missing }) => {
      if (sessionStorage.getItem("e2e-favorites-seeded")) return;
      sessionStorage.setItem("e2e-favorites-seeded", "1");
      localStorage.setItem("psipedia-favorites", JSON.stringify([missing]));
    }, { missing });

    // A real published article is saved from its detail and read via the real
    // favorites API together with an unavailable local bookmark.
    await page.goto("/starostlivost/" + existing, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Obľúbené články: 1", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Uložiť medzi obľúbené", exact: true }).click();
    await expect(page.getByRole("link", { name: "Obľúbené články: 2", exact: true })).toBeVisible();
    await page.goto("/oblubene", { waitUntil: "domcontentloaded" });
    const main = page.locator("main#obsah");
    const unavailable = main.getByRole("region", { name: "Momentálne nedostupné záložky" });
    const removeAvailable = main.getByRole("button", { name: "Odstrániť z obľúbených: E2E článok bez hero obrázka", exact: true });
    const removeMissing = unavailable.getByRole("button", { name: "Odstrániť záložku: " + missing });
    const listHeading = main.getByRole("heading", { name: "Tvoje záložky" });
    await expect(removeAvailable).toBeVisible();
    await expect(removeMissing).toBeVisible();
    await expectNoSeriousAccessibilityViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    await removeAvailable.focus();
    await removeAvailable.press("Enter");
    await expect(listHeading).toBeFocused();
    await expect(page.getByRole("link", { name: "Obľúbené články: 1", exact: true })).toBeVisible();
    await expect(removeAvailable).toHaveCount(0);
    await expect(removeMissing).toBeVisible();
    await expect(main.getByText("Zatiaľ tu nič nie je", { exact: true })).toHaveCount(0);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(removeMissing).toBeVisible();
    // A failed refresh must not silently erase the remaining bookmark or claim
    // that the library is empty.
    await page.route("**/api/public/articles/favorites?*", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }),
    );
    await main.getByRole("button", { name: "Skúsiť znova" }).click();
    await expect(main.getByText("Obľúbené články sa nepodarilo načítať")).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("psipedia-favorites") || "[]"))).toEqual([missing]);
    await page.unroute("**/api/public/articles/favorites?*");
    await main.getByRole("button", { name: "Skúsiť znova" }).click();
    await expect(removeMissing).toBeVisible();
    await removeMissing.click();
    await expect(listHeading).toBeFocused();
    await expect(main.getByText("Zatiaľ tu nič nie je", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Obľúbené články", exact: true })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("psipedia-favorites") || "[]"))).toEqual([]);
  });
}

test("closing a desktop submenu keeps its links out of the Tab order", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Desktop keyboard interaction");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/starostlivost/e2e-clanok-bez-obrazka", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".site-header [data-search-ready]")).toHaveAttribute("data-search-ready", "true");
  const nav = page.getByRole("navigation", { name: "Hlavná navigácia" });
  const parent = nav.getByRole("link", { name: "Šteniatka", exact: true });
  const toggle = nav.locator('button[aria-controls="desktop-submenu-steniatka"]');
  const submenu = nav.locator("#desktop-submenu-steniatka");

  await parent.focus();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Zdravie a starostlivosť", exact: true })).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await parent.focus();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(submenu).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(submenu.locator("a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Zdravie a starostlivosť", exact: true })).toBeFocused();
});

test("ARTICLE-VISUAL-1 captures requested production references on desktop and mobile", async ({ page }, testInfo) => {
  // Six external production navigations can each consume the bounded 15s timeout.
  // Keep a separate budget for evidence collection without relaxing local UX assertions.
  test.setTimeout(240_000);
  test.skip(!shouldCaptureProductionBaseline(), "External production screenshot capture is opt-in outside required PR CI; local article UX checks still run.");
  test.skip(testInfo.project.name !== "desktop-chromium", "Captured once with explicit desktop and mobile viewports.");
  for (const reference of productionReferenceCases) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureProductionBaseline(
      page,
      reference.path,
      `.e2e-artifacts/article-ux-1/${reference.id}-before-production-desktop-1440x900.png`,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await captureProductionBaseline(
      page,
      reference.path,
      `.e2e-artifacts/article-ux-1/${reference.id}-before-production-mobile-390x844.png`,
    );
  }
});

// Article details can contain remote media, so navigation waits for local DOM readiness,
// not third-party images or embeds that can hold the browser load event open.
for (const articleCase of cases) {
  test(`${articleCase.id} mobile 390x844 article composition`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await captureProductionBaseline(
      page,
      articleCase.path,
      `.e2e-artifacts/article-ux-1/${articleCase.id}-before-production-mobile-390x844.png`,
    );

    await page.goto(articleCase.path, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1, name: articleCase.title })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Navigácia v článku" })).toBeVisible();
    if (articleCase.hasImage) {
      await expect(page.locator(".article-hero-image")).toBeVisible();
    } else {
      await expect(page.locator(".article-hero-image, .article-hero-placeholder")).toHaveCount(0);
    }
    await expect(page.locator("[data-article-standfirst]")).toBeVisible();
    await expect(page.locator(".article-intro")).toBeVisible();
    await expect(page.locator('.article-prose aside.takeaway-box[aria-label="To najdôležitejšie"]')).toBeVisible();
    await expect(page.getByText("To najdôležitejšie", { exact: true })).toHaveCount(0);
    await expect(page.locator(".article-aside")).toHaveCount(0);
    const mobileSidebar = page.locator("[data-article-discovery-sidebar]");
    await expect(mobileSidebar).toBeHidden();
    await expect(mobileSidebar.locator("[data-automatic-article-promo]")).toBeHidden();
    // Owner removed the decorative red reading-progress stripe.
    await expect(page.locator("[data-article-reading-progress]")).toHaveCount(0);
    if (articleCase.id === "no-image") {
      await expect(page.locator('.article-prose [data-promo-key="veterinari"]')).toBeVisible();
    }

    const saveButton = page.getByRole("button", { name: /Uložiť medzi obľúbené|Odstrániť z obľúbených/ });
    const compactShare = page.getByRole("group", { name: /Zdieľať/ }).first().getByRole("button").first();
    for (const control of [saveButton, compactShare]) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await saveButton.focus();
    await expect(saveButton).toBeFocused();

    const metrics = await page.evaluate(() => {
      const h1 = document.querySelector<HTMLElement>("h1")!;
      const excerpt = document.querySelector<HTMLElement>(".article-prose [data-article-standfirst]")!;
      const image = document.querySelector<HTMLElement>(".article-hero-image");
      const prose = document.querySelector<HTMLElement>(".article-prose")!;
      const intro = document.querySelector<HTMLElement>(".article-intro")!;
      const introParagraph = intro.querySelector<HTMLElement>("p");
      const bodyParagraph = document.querySelector<HTMLElement>(".article-block-text p");
      const takeaway = document.querySelector<HTMLElement>(".takeaway-box")!;
      const header = document.querySelector<HTMLElement>("[data-article-reading-start]")!;
      const imageRect = image?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        h1Size: Number.parseFloat(getComputedStyle(h1).fontSize),
        excerptClipping: excerpt.scrollHeight - excerpt.clientHeight,
        excerptTop: excerpt.getBoundingClientRect().top,
        imageRatio: imageRect ? imageRect.width / imageRect.height : null,
        imageNaturalRatio: image instanceof HTMLImageElement && image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : null,
        imageMode: image?.closest("[data-image-display]")?.getAttribute("data-image-display") ?? null,
        proseWidth: prose.getBoundingClientRect().width,
        standfirstSize: Number.parseFloat(getComputedStyle(excerpt).fontSize),
        proseSize: Number.parseFloat(getComputedStyle(prose).fontSize),
        canvasColor: getComputedStyle(document.querySelector<HTMLElement>('main#obsah')!).backgroundColor,
        bodyColor: getComputedStyle(prose).color,
        proseFontFamily: getComputedStyle(prose).fontFamily,
        readingFontFamily: introParagraph ? getComputedStyle(introParagraph).fontFamily : null,
        readingColor: introParagraph ? getComputedStyle(introParagraph).color : null,
        readingMargin: introParagraph ? Number.parseFloat(getComputedStyle(introParagraph).marginLeft) : null,
        readingExtraWidth: introParagraph ? introParagraph.getBoundingClientRect().width - intro.getBoundingClientRect().width : null,
        titleLeft: h1.getBoundingClientRect().left,
        readingLeft: introParagraph ? introParagraph.getBoundingClientRect().left : null,
        firstSectionHeadingLeft: document.querySelector<HTMLElement>(".article-blocks h2")?.getBoundingClientRect().left ?? null,
        introTextAlign: introParagraph ? getComputedStyle(introParagraph).textAlign : null,
        introHyphens: introParagraph ? getComputedStyle(introParagraph).hyphens : null,
        bodyTextAlign: bodyParagraph ? getComputedStyle(bodyParagraph).textAlign : null,
        bodyHyphens: bodyParagraph ? getComputedStyle(bodyParagraph).hyphens : null,
        proseLineHeight: Number.parseFloat(getComputedStyle(prose).lineHeight),
        introTop: intro.getBoundingClientRect().top,
        introBottom: intro.getBoundingClientRect().bottom,
        takeawayTop: takeaway.getBoundingClientRect().top,
        noImageGap: prose.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
      };
    });

    console.log(`[article-ux] ${articleCase.id} mobile metrics ${JSON.stringify(metrics)}`);
    await page.screenshot({ path: `.e2e-artifacts/article-ux-1/${articleCase.id}-after-local-mobile-390x844.png` });

    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.h1Size).toBeGreaterThanOrEqual(26);
    expect(metrics.h1Size).toBeLessThanOrEqual(31.5);
    expect(metrics.excerptClipping, "The mobile perex must be fully visible").toBeLessThanOrEqual(1);
    if (articleCase.hasImage) {
      expect(metrics.imageRatio).not.toBeNull();
      if (metrics.imageMode === "natural") {
        // Intrinsic image ratio is preserved rather than forcing a 16:9 crop.
        expect(metrics.imageNaturalRatio).toBeGreaterThan(0);
        expect(Math.abs(metrics.imageRatio! - metrics.imageNaturalRatio!)).toBeLessThan(0.03);
      } else {
        expect(metrics.imageRatio!).toBeGreaterThan(1.74);
        expect(metrics.imageRatio!).toBeLessThan(1.81);
      }
    } else {
      expect(metrics.imageRatio).toBeNull();
      expect(metrics.noImageGap).toBeLessThanOrEqual(32);
    }
    expect(metrics.proseWidth).toBeCloseTo(390 - 2 * (mobileShellGutter + mobileReadingInset), 0);
    expect(metrics.proseSize).toBe(mobileReadingSize);
    expect(metrics.standfirstSize).toBe(18);
    expect(metrics.canvasColor).toBe("rgb(247, 242, 233)");
    expect(metrics.bodyColor).toBe(readingColor);
    expect(metrics.proseFontFamily).toMatch(readingFont);
    expect(metrics.readingFontFamily).toMatch(readingFont);
    expect(metrics.readingColor).toBe(readingColor);
    expect(metrics.readingMargin).toBe(0);
    expect(Math.abs(metrics.readingExtraWidth ?? 100)).toBeLessThanOrEqual(1);
    expect(metrics.titleLeft).toBeCloseTo(mobileShellGutter, 0);
    expect(metrics.readingLeft).not.toBeNull();
    expect(metrics.readingLeft! - metrics.titleLeft).toBeCloseTo(mobileReadingInset, 0);
    if (metrics.firstSectionHeadingLeft !== null) {
      expect(metrics.firstSectionHeadingLeft).toBeCloseTo(metrics.readingLeft!, 0);
    }
    expect(metrics.introTextAlign).toBe("left");
    expect(metrics.introHyphens).toBe("none");
    if (metrics.bodyTextAlign !== null) expect(metrics.bodyTextAlign).toBe("left");
    if (metrics.bodyHyphens !== null) expect(metrics.bodyHyphens).toBe("none");
    expect(metrics.proseLineHeight / metrics.proseSize).toBeCloseTo(readingLeading, 2);
    expect(metrics.introTop).toBeLessThan(metrics.takeawayTop);

    if (articleCase.id === "bikejoring") {
      expect(
        metrics.excerptTop,
        "Bikejoring standfirst must be visible or directly adjacent to the first 390x844 viewport",
      ).toBeLessThanOrEqual(944);
    }

    const endSharing = page.getByRole("group", { name: /Zdieľať/ }).last();
    const endShareControls = endSharing.locator("a, button");
    expect(await endShareControls.count()).toBeGreaterThanOrEqual(3);
    const firstShareBox = await endShareControls.nth(0).boundingBox();
    const secondShareBox = await endShareControls.nth(1).boundingBox();
    expect(firstShareBox).not.toBeNull();
    expect(secondShareBox).not.toBeNull();
    expect(Math.abs(firstShareBox!.y - secondShareBox!.y)).toBeLessThanOrEqual(2);
    // V2 preserves a 44px minimum public touch target while keeping the row compact.
    for (const box of [firstShareBox!, secondShareBox!]) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeLessThanOrEqual(48);
    }

    const feedback = page.locator(".article-feedback");
    await expect(feedback.getByRole("button", { name: "Áno", exact: true })).toBeVisible();
    await expect(feedback.getByRole("button", { name: "Nie", exact: true })).toBeVisible();
    await expect(feedback).not.toContainText(/🐾|👍|👎/);

    const sources = page.locator(".article-block-sources");
    if (await sources.count()) {
      const sourceSize = await sources.first().evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
      expect(sourceSize).toBeLessThanOrEqual(14.5);
    }

    const mobileUtilityStrip = page.locator("[data-mobile-name-day]");
    await page.evaluate(() => window.scrollTo(0, 560));
    const stickyHeader = page.locator(".site-header");
    await expect(stickyHeader).toBeVisible();
    const stickyHeaderBox = await stickyHeader.boundingBox();
    expect(stickyHeaderBox).not.toBeNull();
    expect(Math.abs(stickyHeaderBox!.y)).toBeLessThanOrEqual(2);
    if (await mobileUtilityStrip.count()) {
      const stripBox = await mobileUtilityStrip.boundingBox();
      expect(stripBox).not.toBeNull();
      expect(stripBox!.y + stripBox!.height).toBeLessThanOrEqual(1);
    }

    // Approved shared mobile UX: no floating back-to-top control covering content.
    await expect(page.getByRole("button", { name: "Späť hore" })).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));

    const toc = page.locator('nav[aria-label="Obsah článku"]');
    if (articleCase.toc) {
      await expect(toc).toHaveCount(1);
      const tocDetails = page.locator("details").filter({ has: toc });
      await expect(tocDetails).not.toHaveAttribute("open");
      await expect(toc).toBeHidden();
      await tocDetails.locator("summary").click();
      await expect(tocDetails).toHaveAttribute("open", "");
      await expect(toc).toBeVisible();
      const firstAnchor = toc.locator("a[href^='#']").first();
      await expect(firstAnchor).toBeVisible();
      const href = await firstAnchor.getAttribute("href");
      expect(href).toBeTruthy();
      if (articleCase.id === "bikejoring") {
        await expect(toc).not.toContainText("Smer a zastavenie");
      }
      await firstAnchor.click();
      await expectAnchorClearsStickyHeader(page, href!);

      // Preserve the hash on the current same-origin route during reload.
      // about:blank would lose the consent origin and break direct-entry checks.
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(new RegExp(`#${href!.slice(1)}`));
      await expectAnchorClearsStickyHeader(page, href!);
      const directToc = page.locator('nav[aria-label="Obsah článku"]');
      await expect(directToc).toHaveCount(1);
      await expect(directToc).toBeHidden();
      await expect(page.locator("details").filter({ has: directToc })).not.toHaveAttribute("open");
    } else {
      await expect(toc).toHaveCount(0);
    }

    await expect(page.locator("main#obsah")).not.toContainText(/\b\d+\s*min\s+čítania\b/i);

    if (articleCase.updated) {
      await expect(page.getByText(/Aktualizované/)).toBeVisible();
    }

    await expectSemanticArticleHeadings(page);
    if (articleCase.id === "bikejoring") await expectNoSeriousAccessibilityViolations(page);
  });

  test(`${articleCase.id} desktop 1440x900 article composition`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await captureProductionBaseline(
      page,
      articleCase.path,
      `.e2e-artifacts/article-ux-1/${articleCase.id}-before-production-desktop-1440x900.png`,
    );

    await page.goto(articleCase.path, { waitUntil: "domcontentloaded" });
    const h1 = page.getByRole("heading", { level: 1, name: articleCase.title });
    await expect(h1).toBeVisible();
    if (articleCase.hasImage) {
      await expect(page.locator(".article-hero-image")).toBeVisible();
    } else {
      await expect(page.locator(".article-hero-image, .article-hero-placeholder")).toHaveCount(0);
    }
    await expect(page.locator(".article-prose")).toBeVisible();
    await expect(page.locator(".article-aside")).toHaveCount(0);
    const desktopSidebar = page.locator("[data-article-discovery-sidebar]");
    await expect(desktopSidebar).toBeVisible();
    await expect(desktopSidebar.getByRole("heading", { name: "Najčítanejšie" })).toBeVisible();
    const tab24h = desktopSidebar.getByRole("tab", { name: "24 hodín" });
    const tab7d = desktopSidebar.getByRole("tab", { name: "7 dní" });
    await expect(tab24h).toHaveAttribute("aria-selected", "true");
    await expect(desktopSidebar.locator('[data-popularity-window="24h"] li')).toHaveCount(5);
    const popularityHrefs24h = await desktopSidebar.locator('[data-popularity-window="24h"] li a')
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(popularityHrefs24h).not.toContain(articleCase.path);
    // React may still be hydrating after SSR paints the desktop sidebar,
    // especially under the mobile Chromium project with a desktop viewport.
    // Wait for the explicit client readiness marker before testing a click.
    await expect(desktopSidebar.locator("[data-popularity-hydrated]")).toHaveAttribute("data-popularity-hydrated", "true");
    await tab7d.click();
    await expect(tab7d).toHaveAttribute("aria-selected", "true");
    await expect(desktopSidebar.locator('[data-popularity-window="7d"] li')).toHaveCount(5);
    await expect(desktopSidebar.locator("[data-automatic-article-promo] [data-promo-key]")).toHaveCount(1);
    await expect(page.getByText("Najnovšie články", { exact: true })).toHaveCount(0);

    const metrics = await page.evaluate(() => {
      const heading = document.querySelector<HTMLElement>("h1")!;
      const image = document.querySelector<HTMLElement>(".article-hero-image");
      const prose = document.querySelector<HTMLElement>(".article-prose")!;
      const header = document.querySelector<HTMLElement>("[data-article-reading-start]")!;
      const introParagraph = document.querySelector<HTMLElement>(".article-intro p")!;
      const bodyHeading = document.querySelector<HTMLElement>(".article-prose h2, .article-prose h3");
      const disclaimer = document.querySelector<HTMLElement>(".article-disclaimer")!;
      const sidebar = document.querySelector<HTMLElement>("[data-article-discovery-sidebar]")!;
      const imageRect = image?.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const sidebarRect = sidebar.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        h1Size: Number.parseFloat(getComputedStyle(heading).fontSize),
        imageHeight: imageRect?.height ?? null,
        imageWidth: imageRect?.width ?? null,
        imageRatio: imageRect ? imageRect.width / imageRect.height : null,
        imageNaturalRatio: image instanceof HTMLImageElement && image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : null,
        imageMode: image?.closest("[data-image-display]")?.getAttribute("data-image-display") ?? null,
        headingLeft: headingRect.left,
        headingTop: headingRect.top,
        proseLeft: prose.getBoundingClientRect().left,
        proseWidth: prose.getBoundingClientRect().width,
        proseSize: Number.parseFloat(getComputedStyle(prose).fontSize),
        standfirstSize: Number.parseFloat(getComputedStyle(document.querySelector<HTMLElement>("[data-article-standfirst]")!).fontSize),
        canvasColor: getComputedStyle(document.querySelector<HTMLElement>('main#obsah')!).backgroundColor,
        bodyColor: getComputedStyle(prose).color,
        proseLineHeight: Number.parseFloat(getComputedStyle(prose).lineHeight),
        noImageGap: prose.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
        sidebarTop: sidebarRect.top,
        sidebarRightOfHero: imageRect ? sidebarRect.left > imageRect.right : sidebarRect.left > prose.getBoundingClientRect().right,
        proseFontFamily: getComputedStyle(prose).fontFamily,
        introTextAlign: getComputedStyle(introParagraph).textAlign,
        headingTextAlign: bodyHeading ? getComputedStyle(bodyHeading).textAlign : null,
        disclaimerTextAlign: getComputedStyle(disclaimer).textAlign,
      };
    });

    await page.screenshot({ path: `.e2e-artifacts/article-ux-1/${articleCase.id}-after-local-desktop-1440x900.png` });

    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.h1Size).toBeLessThanOrEqual(44.5);
    if (articleCase.hasImage) {
      expect(metrics.imageHeight).not.toBeNull();
      expect(metrics.imageRatio).not.toBeNull();
      if (metrics.imageMode === "natural") {
        // Uncropped photographs keep their real aspect ratio, constrained to article width.
        expect(metrics.imageNaturalRatio).toBeGreaterThan(0);
        expect(Math.abs(metrics.imageRatio! - metrics.imageNaturalRatio!)).toBeLessThan(0.03);
        expect(metrics.imageHeight!).toBeGreaterThan(0);
        expect(metrics.imageHeight!).toBeLessThanOrEqual(680);
        expect(metrics.imageWidth!).toBeGreaterThan(0);
        expect(metrics.imageWidth!).toBeLessThanOrEqual(readingMeasure + 1);
      } else {
        // Crop/blur modes retain the intentional 16:9 hero geometry.
        expect(metrics.imageWidth!).toBeCloseTo(readingMeasure, 0);
        expect(metrics.imageHeight!).toBeCloseTo(readingMeasure * 9 / 16, 0);
        expect(metrics.imageRatio!).toBeGreaterThan(1.74);
        expect(metrics.imageRatio!).toBeLessThan(1.81);
      }
    } else {
      expect(metrics.imageHeight).toBeNull();
      expect(metrics.imageRatio).toBeNull();
      expect(metrics.noImageGap).toBeLessThanOrEqual(40);
    }
    expect(metrics.proseWidth).toBeCloseTo(readingMeasure, 0);
    expect(metrics.proseSize).toBe(desktopReadingSize);
    expect(metrics.standfirstSize).toBe(19);
    expect(metrics.proseLineHeight / metrics.proseSize).toBeCloseTo(readingLeading, 2);
    expect(Math.abs(metrics.headingLeft - metrics.proseLeft)).toBeLessThanOrEqual(2);
    // Natural photos may be narrower than the article column to preserve their full aspect ratio.
    if (articleCase.hasImage) {
      expect(metrics.imageWidth).toBeLessThanOrEqual(metrics.proseWidth + 2);
      if (metrics.imageMode !== "natural") {
        expect(Math.abs(metrics.imageWidth! - metrics.proseWidth)).toBeLessThanOrEqual(6);
      }
    }
    expect(metrics.sidebarTop, "Desktop sidebar should start in the title/meta zone").toBeLessThanOrEqual(metrics.headingTop);
    expect(metrics.sidebarRightOfHero, "Desktop sidebar should occupy the right rail beside the article").toBe(true);
    expect(metrics.canvasColor).toBe("rgb(247, 242, 233)");
    expect(metrics.bodyColor).toBe(readingColor);
    expect(metrics.proseFontFamily).toMatch(readingFont);
    expect(metrics.introTextAlign).toBe("left");
    expect(metrics.headingTextAlign).not.toBe("justify");
    expect(metrics.disclaimerTextAlign).not.toBe("justify");

    await expect(page.locator("[data-article-reading-progress]")).toHaveCount(0);

    const [desktopProseBox, desktopSidebarBox] = await Promise.all([
      page.locator(".article-prose").boundingBox(),
      desktopSidebar.boundingBox(),
    ]);
    expect(desktopProseBox).not.toBeNull();
    expect(desktopSidebarBox).not.toBeNull();
    expect(desktopSidebarBox!.x).toBeGreaterThan(desktopProseBox!.x + desktopProseBox!.width);

    const toc = page.locator('nav[aria-label="Obsah článku"]');
    await expect(toc).toHaveCount(articleCase.toc ? 1 : 0);
    if (articleCase.toc) {
      const tocDetails = page.locator("details").filter({ has: toc });
      await expect(tocDetails).not.toHaveAttribute("open");
      await expect(toc).toBeHidden();
      await tocDetails.locator("summary").click();
      await expect(tocDetails).toHaveAttribute("open", "");
      await expect(toc).toBeVisible();
      const firstAnchor = toc.locator("a[href^='#']").first();
      const href = await firstAnchor.getAttribute("href");
      expect(href).toBeTruthy();
      await firstAnchor.click();
      await expectAnchorClearsStickyHeader(page, href!);

      // Verify direct entry to the current anchor without losing local origin.
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(new RegExp(`#${href!.slice(1)}`));
      await expectAnchorClearsStickyHeader(page, href!);
      const directToc = page.locator('nav[aria-label="Obsah článku"]');
      await expect(directToc).toHaveCount(1);
      await expect(directToc).toBeHidden();
      await expect(page.locator("details").filter({ has: directToc })).not.toHaveAttribute("open");
    }
    await expect(page.locator("main#obsah")).not.toContainText(/\b\d+\s*min\s+čítania\b/i);
    await expectSemanticArticleHeadings(page);

    const sources = page.locator(".article-block-sources");
    if (await sources.count()) {
      const sourceBottom = await sources.last().evaluate((node) => node.getBoundingClientRect().bottom + window.scrollY);
      const relatedTop = await page.locator(".related-section").evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
      expect(sourceBottom).toBeLessThan(relatedTop);
    }

    if (articleCase.id === "bikejoring") await expectNoSeriousAccessibilityViolations(page);
  });
}



test("ARTICLE-ALIGNMENT-PROGRESS-1 breakpoint matrix keeps the article axis stable without horizontal overflow", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Viewport matrix runs once in desktop Chromium.");
  const path = "/aktivity/bikejoring-so-psom-kompletny-sprievodca-od-prveho-treningu-az-po-preteky-na-slovensku";
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 430, height: 932 },
    { width: 390, height: 844 },
    { width: 375, height: 812 },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    const metrics = await page.evaluate(() => {
      const hero = document.querySelector<HTMLElement>(".article-hero-image")!;
      const prose = document.querySelector<HTMLElement>(".article-prose")!;
      const h1 = document.querySelector<HTMLElement>("h1")!;
      const sidebar = document.querySelector<HTMLElement>("[data-article-discovery-sidebar]")!;
      const heroRect = hero.getBoundingClientRect();
      const proseRect = prose.getBoundingClientRect();
      const h1Rect = h1.getBoundingClientRect();
      const sidebarRect = sidebar.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        heroLeft: heroRect.left,
        heroWidth: heroRect.width,
        proseLeft: proseRect.left,
        proseTop: proseRect.top,
        proseWidth: proseRect.width,
        h1Left: h1Rect.left,
        h1Top: h1Rect.top,
        sidebarDisplay: getComputedStyle(sidebar).display,
        sidebarLeft: sidebarRect.left,
        sidebarTop: sidebarRect.top,
      };
    });
    expect(metrics.overflow, `overflow at ${viewport.width}px`).toBeLessThanOrEqual(1);
    const readingInset = viewport.width < 768 ? mobileReadingInset : 0;
    expect(metrics.proseLeft - metrics.h1Left, `title axis at ${viewport.width}px`).toBeCloseTo(readingInset, 0);
    // Full-width mobile heroes retain the shell gutter. Natural photos may be
    // narrower; neither kind may extend outside the title/hero column.
    const heroColumnWidth = metrics.proseWidth + 2 * readingInset;
    expect(metrics.heroLeft, `hero left bound at ${viewport.width}px`).toBeGreaterThanOrEqual(metrics.h1Left - 2);
    expect(metrics.heroLeft + metrics.heroWidth, `hero right bound at ${viewport.width}px`)
      .toBeLessThanOrEqual(metrics.h1Left + heroColumnWidth + 2);
    if (metrics.heroWidth >= heroColumnWidth - 2) {
      expect(Math.abs(metrics.heroLeft - metrics.h1Left), `full-width hero axis at ${viewport.width}px`)
        .toBeLessThanOrEqual(2);
    }
    if (viewport.width >= 1200) {
      expect(metrics.sidebarDisplay, `desktop sidebar display at ${viewport.width}px`).not.toBe("none");
      expect(metrics.sidebarLeft, `desktop sidebar rail at ${viewport.width}px`).toBeGreaterThan(metrics.proseLeft + metrics.proseWidth);
      expect(metrics.sidebarTop, `desktop sidebar start at ${viewport.width}px`).toBeLessThanOrEqual(metrics.h1Top);
    } else if (viewport.width >= 768) {
      expect(metrics.sidebarDisplay, `stacked sidebar display at ${viewport.width}px`).not.toBe("none");
      expect(Math.abs(metrics.sidebarLeft - metrics.proseLeft), `stacked sidebar axis at ${viewport.width}px`).toBeLessThanOrEqual(2);
      expect(metrics.sidebarTop, `stacked sidebar follows article at ${viewport.width}px`).toBeGreaterThan(metrics.proseTop);
    } else {
      expect(metrics.sidebarDisplay, `mobile sidebar hidden at ${viewport.width}px`).toBe("none");
    }
    await expect(page.locator("[data-article-reading-progress]")).toHaveCount(0);
  }
});

test("mobile quick navigation yields to reading and returns on upward scroll", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only quick navigation");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(cases[0].path, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".site-header [data-search-ready]")).toHaveAttribute("data-search-ready", "true");
  const quickNavigation = page.getByRole("navigation", { name: "Rýchla mobilná navigácia", includeHidden: true });
  await expect(quickNavigation).toBeVisible();

  const readingPosition = await page.locator("[data-article-reading-end]").evaluate((node) =>
    Math.ceil(window.scrollY + node.getBoundingClientRect().top + 80),
  );
  for (const top of [readingPosition, readingPosition + 80]) {
    await page.evaluate((position) => window.scrollTo({ top: position, behavior: "instant" }), top);
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(top);
  }
  await expect(quickNavigation).toBeHidden();

  await page.evaluate((position) => window.scrollTo({ top: position, behavior: "instant" }), readingPosition);
  await expect(quickNavigation).toBeVisible();
  await expect(quickNavigation.getByRole("link", { name: "Plemená" })).toHaveAttribute("href", "/plemena");
});

test("ARTICLE-READING-UX-2 manual related stays editorial while automatic related moves to end recommendations", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const bikePath = "/aktivity/bikejoring-so-psom-kompletny-sprievodca-od-prveho-treningu-az-po-preteky-na-slovensku";
  const stimulusPath = "/aktivity/stimulus-control-u-psa";

  await page.goto(bikePath, { waitUntil: "domcontentloaded" });
  const manualRelated = page.locator(".article-related-photo-card");
  await expect(manualRelated).toHaveCount(1);
  await expect(manualRelated.getByText("Odporúčame prečítať", { exact: true })).toHaveCount(0);
  await expect(manualRelated.locator("small")).toHaveCount(0);
  await expect(manualRelated.locator("strong")).toHaveText("Stimulus control: kedy pes povel naozaj ovláda");
  await expect(manualRelated).toHaveAttribute("aria-label", "Súvisiaci článok");
  const manualLink = manualRelated.getByRole("link");
  await expect(manualLink).toHaveCount(1);
  await expect(manualLink).toHaveAttribute("href", stimulusPath);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect(manualRelated).toHaveCSS("border-inline-start-width", "4px");
    await expect(manualRelated).toHaveCSS("border-inline-start-color", "rgb(180, 73, 57)");
    await expect(manualRelated).toHaveCSS("background-color", "rgb(247, 242, 233)");
    await expect(manualRelated.locator(".article-related-photo-card-action")).toHaveCSS("background-color", "rgb(23, 77, 58)");
    await page.mouse.move(0, 0);
    await expect(manualLink).toHaveCSS("text-decoration-line", "none");
    await expect(manualLink.locator("strong")).toHaveCSS("text-decoration-line", "none");
    await manualLink.hover();
    await expect(manualLink).toHaveCSS("text-decoration-line", "none");
    await expect(manualLink.locator("strong")).toHaveCSS("text-decoration-line", "none");
    await page.mouse.move(0, 0);
    await expect(manualLink.getByText("Prečítať článok", { exact: false })).toBeVisible();
    const thumbnail = manualRelated.locator(".article-related-photo-card-image");
    await expect(thumbnail).toBeVisible();
    await expect(thumbnail).toHaveCSS("object-fit", "contain");
    await expect(thumbnail).toHaveCSS("aspect-ratio", "auto");
    await expect(thumbnail).toHaveCSS("max-height", width === 390 ? "120px" : "144px");
    await expect(thumbnail).toHaveAttribute("src", "/images/trening-pri-nohe.webp");
    await expect(manualLink).toHaveCSS("display", "flex");
    const photoBox = (await thumbnail.boundingBox())!;
    const titleBox = (await manualLink.locator("strong").boundingBox())!;
    const cardBox = (await manualRelated.boundingBox())!;
    expect(photoBox.x + photoBox.width).toBeLessThanOrEqual(titleBox.x);
    expect(photoBox.width).toBeLessThanOrEqual(width === 390 ? 108 : 144);
    if (width === 390) expect(cardBox.height).toBeLessThanOrEqual(200);
    expect((await manualLink.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    // Keyboard has been used regardless of how Playwright positions focus.
    await page.keyboard.press("Tab");
    await manualLink.focus();
    await expect(manualLink).toBeFocused();
    await expect(manualLink).toHaveCSS("outline-style", "solid");
    await expect(manualLink).toHaveCSS("outline-width", "3px");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('aside[aria-label="Súvisiaci článok"]')).toHaveCount(1);
  await expect(page.getByText("E2E nepublikovaný related kandidát", { exact: true })).toHaveCount(0);

  const endLinks = page.locator(".related-section [data-article-list-item]");
  expect(await endLinks.count()).toBeGreaterThan(0);
  expect(await endLinks.count()).toBeLessThanOrEqual(3);
  await expect(page.locator("[data-article-discovery-sidebar] [data-popularity-window] li")).toHaveCount(5);

  const recommendationHrefs = await page
    .locator('.article-related-photo-card a, .related-section [data-article-list-item]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")).filter((href): href is string => Boolean(href)));
  expect(recommendationHrefs).not.toContain(bikePath);
  expect(new Set(recommendationHrefs).size, "Duplicate recommendation hrefs: " + JSON.stringify(recommendationHrefs)).toBe(recommendationHrefs.length);

  await page.goto(stimulusPath, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".article-related-photo-card")).toHaveCount(0);
  await expect(page.locator('aside[aria-label="Súvisiaci článok"]')).toHaveCount(0);
  await expect(page.locator('.related-section [data-article-list-item][href="' + bikePath + '"]')).toHaveCount(1);
  await expect(page.getByText("E2E nepublikovaný related kandidát", { exact: true })).toHaveCount(0);

  await page.goto("/starostlivost/e2e-clanok-bez-obrazka", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".article-hero-image, .article-hero-placeholder")).toHaveCount(0);
  await expect(page.locator('aside[aria-label="Súvisiaci článok"]')).toHaveCount(0);
  const discoverySidebar = page.locator("[data-article-discovery-sidebar]");
  await expect(discoverySidebar.locator("[data-popularity-window] li")).toHaveCount(5);
  await expect(page.locator('.article-prose [data-promo-key="veterinari"]')).toHaveCount(1);
  await expect(discoverySidebar.locator('[data-automatic-article-promo] [data-promo-key="fyzioterapia"]')).toHaveCount(1);
});
test("ARTICLE-2 preserves canonical Article schema, dates, author and image metadata", async ({ page }) => {
  const path = "/aktivity/bikejoring-so-psom-kompletny-sprievodca-od-prveho-treningu-az-po-preteky-na-slovensku";
  await page.goto(path, { waitUntil: "domcontentloaded" });

  const canonical = page.locator('link[rel="canonical"]');
  await expect(canonical).toHaveAttribute("href", "https://psipedia.sk" + path);

  type SchemaNode = {
    "@type"?: string;
    "@id"?: string;
    datePublished?: string;
    dateModified?: string;
    author?: { "@id"?: string; name?: string };
    publisher?: { "@id"?: string };
    image?: unknown[];
    logo?: { url?: string };
  };
  const graph = await page.locator('script[type="application/ld+json"]').evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const parsed = JSON.parse(node.textContent || "{}");
      return Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
    }),
  ) as SchemaNode[];
  const articleSchema = graph.find((item) => item["@type"] === "Article");
  const publisher = graph.find((item) => item["@id"] === "https://psipedia.sk/#organization");
  const webPage = graph.find((item) => item["@type"] === "WebPage" && item["@id"] === "https://psipedia.sk" + path);
  expect(articleSchema).toBeTruthy();
  expect(articleSchema?.datePublished).toBe("2026-08-17");
  expect(articleSchema?.dateModified).toBeTruthy();
  expect(articleSchema?.author?.["@id"]).toBe("https://psipedia.sk/#organization");
  expect(articleSchema?.publisher?.["@id"]).toBe("https://psipedia.sk/#organization");
  expect(Array.isArray(articleSchema?.image)).toBe(true);
  expect(articleSchema?.image?.length).toBeGreaterThan(0);
  expect(publisher?.["@type"]).toBe("Organization");
  expect(publisher?.logo?.url).toBe("https://psipedia.sk/pwa/icon-512.png");
  expect(webPage?.publisher?.["@id"]).toBe("https://psipedia.sk/#organization");
});


test("ARTICLE-PUBLIC canonical rich text, author, safe video and share actions", async ({ page, context, baseURL }) => {
  // The isolated Chromium context does not reliably grant clipboard access
  // for emulated mobile devices. Exercise the real Clipboard API explicitly.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(baseURL ?? "http://127.0.0.1:5173").origin,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/aktivity/bikejoring-so-psom-kompletny-sprievodca-od-prveho-treningu-az-po-preteky-na-slovensku", { waitUntil: "domcontentloaded" });

  await expect(page.getByText("Redakcia Psipedia", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".article-prose strong").filter({ hasText: "Bikejoring je tímový šport" })).toBeVisible();
  await expect(page.locator(".article-prose em").filter({ hasText: "Bezpečný začiatok je dôležitejší než rýchlosť." })).toBeVisible();

  const safeVideo = page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]');
  await expect(safeVideo).toHaveCount(1);
  await expect(safeVideo).toHaveAttribute("allowfullscreen", "");

  const sharing = page.getByRole("group", { name: "Zdieľať článok" }).last();
  await expect(sharing.getByRole("link", { name: "Facebook" })).toHaveAttribute("href", /facebook\.com\/sharer\/sharer\.php/);
  await expect(sharing.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /wa\.me/);
  await sharing.getByRole("button", { name: "Kopírovať odkaz" }).click();
  await expect(sharing.getByRole("button", { name: "Odkaz skopírovaný" })).toBeVisible();
  const expectedUrl = await page.locator('link[rel="canonical"]').getAttribute("href");
  expect(expectedUrl).toBeTruthy();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expectedUrl);

  await expectNoSeriousAccessibilityViolations(page);
});

test("ARTICLE-PUBLIC legacy author fallback and malicious embed fail closed", async ({ page }) => {
  await page.goto("/aktivity/stimulus-control-u-psa", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Martin", { exact: true }).first()).toBeVisible();
  await expect(page.locator('iframe[src^="javascript:"]')).toHaveCount(0);
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
});

test("ARTICLE-PUBLIC canonical news landing and topic URLs stay available", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/novinky", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/novinky$/);
  await expect(page.getByRole("heading", { level: 1, name: "Novinky zo sveta psov" })).toBeVisible();
  // News shares the compact, fully linked category grid (no old mobile select).
  const categories = page.locator("[data-news-category-navigation]");
  await expect(categories).toBeVisible();
  await expect(categories.locator('a[href="/novinky"]')).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  await page.goto("/novinky/veda-a-zdravie", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/novinky\/veda-a-zdravie$/);
  await expect(page.getByRole("list", { name: "Novinky: Veda a zdravie" }).getByText("E2E výskum psov 2026")).toBeVisible();
  await expect(page.getByText("E2E zaujímavosť zo sveta psov")).toHaveCount(0);
  const topicCategories = page.locator("[data-news-category-navigation]");
  await expect(topicCategories.locator('a[href="/novinky/veda-a-zdravie"]')).toHaveAttribute("aria-current", "page");
  await expect(topicCategories.locator('a[href="/novinky"]')).toContainText("Všetky");
  await expectNoSeriousAccessibilityViolations(page);
});

test("PUBLIC-GLOBAL search keeps article results compact while retaining full-text matching", async ({ page }) => {
  await page.goto("/hladat?q=E2E%20výskum", { waitUntil: "domcontentloaded" });
  const row = page.locator('[data-article-list-item][href*="/novinky/"]').first();
  await expect(row).toBeVisible();
  await expect(row.locator("[data-article-title]")).toBeVisible();
  await expect(row.locator("[data-article-topic]")).toBeVisible();
  await expect(row.locator("[data-article-date]")).toBeVisible();
  await expect(row.locator("p, small")).toHaveCount(0);
  await expect(row.locator("[data-article-image] img")).toBeVisible();
  await expect(row).not.toContainText(/\b\d+\s*min(?:\s+čítania)?\b|Čítať novinku|Čítať článok|Prečítať|Zistiť viac/i);
});

test("ARTICLE-PUBLIC unknown article remains a real 404", async ({ page }) => {
  const response = await page.goto("/clanky/article-public-neexistuje", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(404);
});


test("ARTICLE-CARDS-1 approved magazine rows and homepage feature remain responsive and keyboard-usable", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "Viewport matrix is captured once from the desktop Chromium project.");

  const surfaces = [
    { id: "magazine-cards", path: "/clanky", selector: ".article-browser a[data-article-list-item]", emptySelector: null },
    { id: "homepage-cards", path: "/", selector: "[data-home-latest] [data-article-card]", emptySelector: "[data-home-latest-empty]" },
  ] as const;
  const viewports = [
    { width: 360, height: 800, label: "mobile-360x800" },
    { width: 390, height: 844, label: "mobile-390x844" },
    { width: 768, height: 1024, label: "tablet-768x1024" },
    { width: 1440, height: 900, label: "desktop-1440x900" },
  ] as const;

  for (const surface of surfaces) {
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      if (viewport.width === 390 || viewport.width === 1440) {
        await captureProductionBaseline(page, surface.path,
          `.e2e-artifacts/article-ux-1/${surface.id}-before-production-${viewport.label}.png`);
      }
      await page.goto(surface.path, { waitUntil: "domcontentloaded" });
      const cards = page.locator(surface.selector);
      if ((await cards.count()) === 0 && surface.emptySelector) {
        await expect(page.locator(surface.emptySelector)).toBeVisible();
      } else {
        await expect(cards.first()).toBeVisible();
        const metrics = await page.evaluate(({ selector, magazine }) => {
          const card = document.querySelector<HTMLElement>(selector);
          const title = magazine ? card?.querySelector<HTMLElement>("strong") : card?.querySelector<HTMLElement>(".article-card-title");
          const media = magazine ? card?.querySelector<HTMLElement>("img") : card?.querySelector<HTMLElement>(".article-card-media");
          const rect = media?.getBoundingClientRect();
          return {
            overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
            width: card?.getBoundingClientRect().width ?? 0,
            ratio: rect && rect.height ? rect.width / rect.height : 0,
            hasMedia: Boolean(media),
            clipping: title ? title.scrollHeight - title.clientHeight : 0,
          };
        }, { selector: surface.selector, magazine: surface.id === "magazine-cards" });
        expect(metrics.overflow, `${surface.id} ${viewport.label}: horizontal overflow`).toBeLessThanOrEqual(1);
        expect(metrics.width).toBeGreaterThan(0);
        if (metrics.hasMedia) {
          // Compact magazine thumbnails may be portrait; require valid, visible media geometry.
          expect(metrics.ratio).toBeGreaterThan(0);
          expect(metrics.ratio).toBeLessThan(5);
        }
        expect(metrics.clipping, "Article titles must not be clipped").toBeLessThanOrEqual(1);
        const primaryLink = surface.id === "magazine-cards"
          ? cards.first()
          : cards.first().locator(".article-card-title a");
        await primaryLink.focus();
        await expect(primaryLink).toBeFocused();
      }
      await expect(page.locator("main#obsah")).not.toContainText(/\b\d+\s*min\s+čítania\b/i);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth))).toBeLessThanOrEqual(1);
      if (viewport.width === 390 || viewport.width === 1440) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `.e2e-artifacts/article-ux-1/${surface.id}-after-local-${viewport.label}.png` });
        await expectNoSeriousAccessibilityViolations(page);
      }
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/clanky", { waitUntil: "domcontentloaded" });
  const noImage = page.locator(".article-browser a[data-article-list-item]").filter({ hasText: "E2E článok bez hero obrázka" });
  if (await noImage.count()) {
    await expect(noImage.locator("img")).toHaveCount(0);
    await expect(noImage.getByText("E2E článok bez hero obrázka")).toBeVisible();
    expect(await noImage.getAttribute("href")).toMatch(/^\//);
  }
  await page.getByPlaceholder("Hľadať v magazíne").fill("article-cards-empty-state-no-match");
  await expect(page.getByRole("heading", { name: "Na túto stopu sme ešte nenarazili" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("legacy editorial copy is absent while four sources and the photo credit remain visible", async ({ page }, testInfo) => {
  await page.goto("/starostlivost/e2e-redakcny-blok-a-kredit");
  await expect(page.getByRole("heading", { name: "E2E: verejný článok bez pracovných podkladov" })).toBeVisible();
  await expect(page.getByText("Verejný obsah pred redakčnou sekciou.", { exact: true })).toBeVisible();
  await expect(page.getByText("Sociálne siete", { exact: true })).toHaveCount(0);
  await expect(page.locator("main#obsah")).not.toContainText(/Interný návrh obsahu|Druhý interný návrh obsahu|URL článku po publikovaní/i);
  const bibliography = page.locator("[data-article-sources]");
  await expect(bibliography).toContainText("4 použité zdroje");
  const summary = bibliography.locator("summary");
  await expect(summary).toBeVisible();
  await expect(bibliography).not.toHaveAttribute("open", "");
  // Center the native disclosure away from the sticky mobile navigation.
  await summary.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  if (testInfo.project.use.hasTouch) await summary.tap();
  else await summary.click();
  await expect(bibliography).toHaveAttribute("open", "");
  await expect(bibliography.getByText("Ilustračná fotografia: Kredit zostáva čitateľný.")).toBeVisible();
  await page.screenshot({
    fullPage: true,
    path: `.e2e-artifacts/article-ux-1/editorial-safeguards-${testInfo.project.name}.png`,
  });
});

test("the topic article jump moves keyboard focus to the list heading, then into its cards", async ({ page }) => {
  await page.goto("/aktivity/trening", { waitUntil: "domcontentloaded" });
  const jump = page.locator("[data-section-topic-banner]").getByRole("link", { name: "Čítať články" });
  const heading = page.locator("#topic-related-heading");
  const firstCardLink = page.locator("[data-section-content-list] a[data-article-list-item]").first();
  await expect(firstCardLink).toBeAttached();
  await jump.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#topic-related-heading$/);
  await expect(heading).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(firstCardLink).toBeFocused();
});

test("optional read analytics chunk failure does not hide an article", async ({ page }) => {
  let blocked = 0;
  await page.route(/\/article-read-tracker(?:-[^/?]+\.js|\.tsx)(?:\?|$)/, async (route) => {
    blocked++;
    await route.abort("failed");
  });
  const result = await page.goto("/starostlivost/e2e-clanok-bez-obrazka");
  expect(result?.ok()).toBe(true);
  await expect.poll(() => blocked).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("article p").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bol pre vás článok užitočný?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stránku sa nepodarilo načítať" })).toHaveCount(0);
});

test("atlas search submits a native GET with no client scripts", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto("/plemena?fciGroup=1");
    await expect(page.getByRole("heading", { level: 1, name: "Plemená" })).toBeVisible();
    const search = page.getByRole("search").filter({ has: page.getByLabel("Hľadať plemeno", { exact: true }) });
    await search.getByLabel("Hľadať plemeno", { exact: true }).fill("ovčiak");
    await search.getByRole("button", { name: "Hľadať", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("ovčiak");
    expect(new URL(page.url()).searchParams.get("fciGroup")).toBe("1");
    await expect(page.getByRole("heading", { level: 1, name: "Plemená" })).toBeVisible();
  } finally {
    await page.close();
  }
});

test("article archive preserves descriptive photo alt without reading the headline twice", async ({ page }) => {
  await page.goto("/clanky?hladat=E2E+vyskum+psov", { waitUntil: "domcontentloaded" });
  const described = page.locator('a[data-article-list-item][href="/novinky/e2e-vyskum-psov-2026"]');
  await expect(described).toBeVisible();
  await expect(described.locator('img[alt="Veterinár pri vyšetrení psa"]')).toHaveCount(1);

  await page.goto("/clanky?hladat=E2E+zaujimavost", { waitUntil: "domcontentloaded" });
  const decorative = page.locator('a[data-article-list-item][href="/novinky/e2e-zaujimavost-psov-2026"]');
  await expect(decorative).toBeVisible();
  await expect(decorative.locator("img").first()).toHaveAttribute("alt", "");
  // A native link still announces the title and metadata. No "Ilustračná
  // fotografia k článku: [the same headline]" prefix.
  await expect(decorative).toHaveAccessibleName(/^E2E zaujímavosť zo sveta psov(?:\s|$)/);
  await expect(decorative.locator("[data-public-card-title]")).toHaveText("E2E zaujímavosť zo sveta psov");
  await decorative.focus();
  await expect(decorative).toBeFocused();
  await decorative.press("Enter");
  await expect(page.getByRole("heading", { name: "E2E zaujímavosť zo sveta psov", exact: true })).toBeVisible();
});
