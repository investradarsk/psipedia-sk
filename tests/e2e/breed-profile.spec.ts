import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const CONSENT_KEY = "psipedia-cookie-consent";
const WHITE_SWISS_LOCAL_IMAGE = "/images/e2e-biely-svajciarsky-ovciak.png";

const REPRESENTATIVE_BREEDS = [
  { slug: "biely-svajciarsky-ovciak", group: "ovciarske-a-pastierske", name: "Biely švajčiarsky ovčiak" },
  { slug: "burgosky-stavac", group: "stavace", name: "Burgoský stavač" },
  { slug: "jazvecik", group: "jazveciky", name: "Jazvečík" },
  { slug: "anglicky-mastif", group: "pince-bradace-molosy-salasnicke", name: "Anglický mastif" },
  { slug: "dansko-svedsky-farmarsky-pes", group: "pince-bradace-molosy-salasnicke", name: "Dánsko-švédsky farmársky pes" },
] as const;

async function useNecessaryCookies(page: Page) {
  await page.addInitScript(([key]) => localStorage.setItem(key, "necessary"), [CONSENT_KEY]);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scroll, `${label}: horizontal overflow ${dimensions.scroll}px > ${dimensions.viewport}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function expectAxeClean(page: Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = result.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
  const details = violations.map((item) =>
    `${item.id} (${item.impact}): ${item.help}\n${item.nodes.slice(0, 5).map((node) => `  ${node.target.join(" ")} – ${node.failureSummary ?? "failed"}`).join("\n")}`
  ).join("\n\n");
  expect(violations, `${label} accessibility violations:\n${details}`).toEqual([]);
}

function boxesOverlap(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
) {
  return !(
    first.x + first.width <= second.x ||
    second.x + second.width <= first.x ||
    first.y + first.height <= second.y ||
    second.y + second.height <= first.y
  );
}

test.beforeEach(async ({ page }) => useNecessaryCookies(page));

test("breed hero omits an identical official name and retains a distinct FCI name", async ({ page }) => {
  await page.goto("/plemena/spice-a-primitivne-typy/basenji");
  const identity = page.getByTestId("breed-hero-identity");
  await expect(identity.getByRole("heading", { level: 1, name: "Basenji", exact: true })).toBeVisible();
  await expect(identity.getByText(/^BASENJI$/)).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Basenji hero");

  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak");
  await expect(identity.getByRole("heading", { level: 1, name: "Biely švajčiarsky ovčiak", exact: true })).toBeVisible();
  await expect(identity.getByText("BERGER BLANC SUISSE", { exact: true })).toBeVisible();
});

test("breed atlas: compact header, legacy energy normalization, filters and compare flow work", async ({ page }) => {
  await page.goto("/plemena");
  await expect(page.getByRole("heading", { level: 1, name: "Plemená" })).toBeVisible();
  const compareCta = page.getByRole("link", { name: "Porovnať plemená" });
  await expect(compareCta).toBeVisible();
  await expect(compareCta).toHaveAttribute("href", "/porovnat-plemena");
  await expect(page.getByRole("button", { name: "Pokojnejšie" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aktívne" })).toHaveCount(0);
  const baselineCount = (await page.locator(".result-count").textContent())?.trim();

  await page.goto("/plemena?energy=active");
  await expect(page).toHaveURL(/\/plemena$/);
  await expect(page.locator(".result-count")).toHaveText(baselineCount ?? "");
  await expect(page.getByRole("button", { name: "Pokojnejšie" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aktívne" })).toHaveCount(0);

  const search = page.getByPlaceholder("Hľadať plemeno, krajinu alebo FCI skupinu");
  // Breed search uses a native GET textbox without autocomplete suggestions.
  // It must not inherit combobox ARIA attributes from the shared search widget.
  await expect(search).not.toHaveAttribute("aria-expanded");
  await expect(search).not.toHaveAttribute("aria-autocomplete");
  await expect(search).not.toHaveAttribute("aria-controls");
  await search.fill("labrador");
  await expect(page.locator(".breed-card")).toHaveCount(1);
  await expect(page).toHaveURL(/q=labrador/);
  await search.fill("");

  const origin = page.locator(".breed-origin-filter select");
  await origin.selectOption({ index: 1 });
  await expect(page).toHaveURL(/origin=/);
  expect(await page.locator(".breed-card").count()).toBeGreaterThan(0);
  await origin.selectOption("all");

  const groupEight = page.getByRole("button", { name: /FCI skupina 8:/ });
  await groupEight.click();
  await expect(page).toHaveURL(/fciGroup=8/);
  const section = page.locator(".fci-section-filter select");
  await expect(section).toBeEnabled();
  if (await section.locator("option").count() > 1) {
    await section.selectOption({ index: 1 });
    await expect(page).toHaveURL(/fciSection=/);
  }
  await expectNoHorizontalOverflow(page, "Breed atlas desktop/mobile");
  await expectAxeClean(page, "Breed atlas");

  await compareCta.click();
  await expect(page).toHaveURL(/\/porovnat-plemena$/);
  const first = page.getByLabel("Prvé plemeno");
  const second = page.getByLabel("Druhé plemeno");
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  const firstValue = await first.inputValue();
  await expect(second.locator(`option[value="${firstValue}"]`)).toHaveAttribute("disabled", "");
  const beforeFirstValue = await first.inputValue();
  const beforeSecondValue = await second.inputValue();
  await page.getByRole("button", { name: "Vymeniť poradie plemien" }).click();
  await expect(first).toHaveValue(beforeSecondValue);
  await expect(second).toHaveValue(beforeFirstValue);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page, "Breed compare at 390px");
});

test("comparison keeps a chosen pair when shared or reloaded", async ({ page }) => {
  await page.goto("/porovnat-plemena?utm_source=qa#obsah");
  const first = page.getByLabel("Prvé plemeno");
  const second = page.getByLabel("Druhé plemeno");
  const defaultFirst = await first.inputValue();
  const defaultSecond = await second.inputValue();
  const alternative = await first.locator("option").evaluateAll((options, defaults) =>
    options.map((option) => (option as HTMLOptionElement).value)
      .find((value) => !defaults.includes(value)),
    [defaultFirst, defaultSecond],
  );
  expect(alternative).toBeTruthy();
  await first.selectOption(alternative!);
  await expect(page).toHaveURL((url) =>
    url.searchParams.get("prve") === alternative &&
    url.searchParams.get("druhe") === defaultSecond &&
    url.searchParams.get("utm_source") === "qa" &&
    url.hash === "#obsah",
  );
  await page.reload();
  await expect(first).toHaveValue(alternative!);
  await expect(second).toHaveValue(defaultSecond);

  const sharedUrl = new URL(page.url());
  sharedUrl.searchParams.set("prve", defaultSecond);
  sharedUrl.searchParams.set("druhe", alternative!);
  await page.goto(sharedUrl.href);
  await expect(first).toHaveValue(defaultSecond);
  await expect(second).toHaveValue(alternative!);

  sharedUrl.searchParams.set("druhe", defaultSecond);
  await page.goto(sharedUrl.href);
  await expect(first).toHaveValue(defaultSecond);
  await expect(second).not.toHaveValue(defaultSecond);
  sharedUrl.searchParams.set("prve", "not-a-public-breed");
  sharedUrl.searchParams.set("druhe", "not-a-public-breed");
  await page.goto(sharedUrl.href);
  await expect(first).toHaveValue(defaultFirst);
  await expect(second).toHaveValue(defaultSecond);
});

test("breed profile: representative canonical details return 200, keep canonical metadata and avoid layout overflow", async ({ page }) => {
  for (const breed of REPRESENTATIVE_BREEDS) {
    const path = `/plemena/${breed.group}/${breed.slug}`;
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `${path} did not return 200`).toBe(200);
    await expect(page.locator("h1")).toContainText(breed.name);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://psipedia.sk${path}`);
    await expectNoHorizontalOverflow(page, path);

    const identity = page.getByTestId("breed-hero-identity");
    const photo = page.getByTestId("breed-hero-photo");
    await expect(identity).toBeVisible();
    await expect(photo).toBeVisible();

    // S-06: the canonical DetailHero is two-column on desktop and
    // intentionally single-column on mobile. Verify both responsive modes.
    await page.evaluate(() => document.fonts.ready);
    const sharedHero = page.locator('[data-public-detail-hero="breed"] [data-has-media="true"]');
    await expect(sharedHero).toBeVisible();
    await expect.poll(() => sharedHero.evaluate((hero) => {
      const style = getComputedStyle(hero);
      const tracks = style.gridTemplateColumns.trim().split(" ").filter(Boolean);
      return style.display === "grid" && tracks.length === (window.innerWidth <= 800 ? 1 : 2);
    })).toBe(true);

    // Read all boxes in one synchronous layout snapshot. Still fail on any
    // genuine hero overlap, but do not mix geometry across layout shifts.
    const heroBoxes = await page.evaluate(() => {
      const rect = (id: string) => {
        const node = document.querySelector(`[data-testid="${id}"]`);
        if (!node) return null;
        const box = node.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      };
      return {
        identity: rect("breed-hero-identity"),
        photo: rect("breed-hero-photo"),
        lead: rect("breed-hero-lead"),
      };
    });
    expect(heroBoxes.identity, `${path}: identity box unavailable`).not.toBeNull();
    expect(heroBoxes.photo, `${path}: photo box unavailable`).not.toBeNull();
    expect(heroBoxes.photo!.height, `${path}: photo height is zero`).toBeGreaterThan(0);
    expect(boxesOverlap(heroBoxes.identity!, heroBoxes.photo!), `${path}: hero identity overlaps photo`).toBe(false);
    if (heroBoxes.lead) {
      expect(boxesOverlap(heroBoxes.lead, heroBoxes.photo!), `${path}: hero lead overlaps photo`).toBe(false);
    }
  }
});

test("breed profile: White Swiss uses a visible, decoded real image and not the fallback", async ({ request, page }) => {
  const path = "/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak";
  const response = await request.get(path);
  expect(response.status()).toBe(200);
  const html = await response.text();
  const imageTag = html.match(/<img\b[^>]*data-testid="breed-hero-image"[^>]*>/i)?.[0] ?? "";
  expect(imageTag, "White Swiss Shepherd must SSR a real breed image").not.toBe("");
  expect(imageTag).toContain(WHITE_SWISS_LOCAL_IMAGE);

  const navigation = await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(navigation?.status()).toBe(200);
  const frame = page.getByTestId("breed-hero-photo");
  const image = page.getByTestId("breed-hero-image");
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute("data-image-fallback", "breed-photo");
  await expect(image).toBeVisible();
  await expect(frame.locator('[role="img"]:not(img)')).toHaveCount(0);

  await image.evaluate(async (element) => {
    const img = element as HTMLImageElement;
    if (!img.complete) {
      await new Promise<void>((resolve) => {
        img.addEventListener("load", () => resolve(), { once: true });
        img.addEventListener("error", () => resolve(), { once: true });
      });
    }
    if (typeof img.decode === "function") {
      await img.decode().catch(() => undefined);
    }
  });

  const state = await image.evaluate((element) => {
    const img = element as HTMLImageElement;
    return {
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      currentSrc: img.currentSrc || img.src,
    };
  });
  expect(state.complete, "White Swiss image did not finish loading").toBe(true);
  expect(state.naturalWidth, "White Swiss image is broken (naturalWidth=0)").toBeGreaterThan(0);
  expect(state.naturalHeight, "White Swiss image is broken (naturalHeight=0)").toBeGreaterThan(0);
  expect(state.currentSrc, "White Swiss must use the real CI image fixture").toContain(WHITE_SWISS_LOCAL_IMAGE);
});

test("breed profile: quick facts stay dense for rich data and collapse cleanly for sparse data", async ({ page }) => {
  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak");
  // The shared DetailFactsCard owns the semantic definition list inside the sidebar wrapper.
  const denseFacts = page.getByTestId("breed-quick-facts").locator("[data-public-fact-list] > div");
  const denseCount = await denseFacts.count();
  expect(denseCount, "White Swiss Shepherd should expose a compact row of the available Notion-60 facts").toBeGreaterThanOrEqual(4);

  await page.goto("/plemena/stavace/burgosky-stavac");
  const sparseGrid = page.getByTestId("breed-quick-facts");
  const sparseFacts = sparseGrid.locator("[data-public-fact-list] > div");
  const sparseCount = await sparseFacts.count();
  expect(sparseCount, "Burgos Pointer should still expose known facts").toBeGreaterThan(0);
  expect(sparseCount, "Sparse facts must not reserve empty slots").toBeLessThan(denseCount);

  for (let index = 0; index < sparseCount; index += 1) {
    await expect(sparseFacts.nth(index).locator("dt")).not.toHaveText("");
    await expect(sparseFacts.nth(index).locator("dd")).not.toHaveText("");
  }
});

test("breed profile: suitability, permanently visible expert sections and normalized sports work", async ({ page }) => {
  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak");

  const fit = page.getByTestId("breed-fit");
  await expect(fit.getByRole("heading", { name: "Hodí sa pre" })).toBeVisible();
  await expect(fit.getByRole("heading", { name: "Treba zvážiť" })).toBeVisible();

  const movement = page.locator('[data-breed-profile-section="Pohyb a aktivita"]');
  await expect(movement).toBeVisible();
  await expect(movement.getByRole("heading", { name: "Pohyb a aktivita" })).toBeVisible();
  // Approved S-06: full article content remains visible without any disclosure control.
  await expect(movement.locator("button, [aria-expanded], [hidden]")).toHaveCount(0);
  await expect(movement.locator("p").first()).toBeVisible();

  const sportKeys = await page.locator("[data-sport-key]").evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-sport-key")).filter((value): value is string => Boolean(value)),
  );
  expect(sportKeys.length, "Expected at least one normalized sport").toBeGreaterThan(0);
  expect(new Set(sportKeys).size, `Duplicate normalized sport keys: ${sportKeys.join(", ")}`).toBe(sportKeys.length);
});

test("breed profile: canonical breadcrumbs and direct sections, no-crop media, useful cards and accessibility work", async ({ page }) => {
  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak");
  // The approved compact profile no longer displays a redundant section navigation.
  // The breadcrumbs remain semantic and the content sections retain stable anchors.
  const breadcrumbs = page.getByTestId("breed-hero").getByRole("navigation", { name: "Navigácia", exact: true });
  await expect(breadcrumbs).toBeVisible();
  await expect(breadcrumbs.getByRole("link", { name: "Plemená" })).toHaveAttribute("href", "/plemena");
  await expect(page.getByRole("navigation", { name: "Navigácia v profile plemena" })).toHaveCount(0);
  // Desktop keeps facts in the sidebar; phones place the same card before O plemene.
  const isMobile = (page.viewportSize()?.width ?? 1440) <= 800;
  await expect(page.getByTestId(isMobile ? "breed-quick-facts-mobile" : "breed-quick-facts")).toBeVisible();
  await expect(page.getByTestId(isMobile ? "breed-quick-facts" : "breed-quick-facts-mobile")).toBeHidden();
  await expect(page.getByText("V tomto profile", { exact: true })).toHaveCount(0);

  const image = page.getByTestId("breed-hero-image");
  await expect(image).toBeVisible();
  expect(await image.evaluate((element) => getComputedStyle(element).objectFit)).toBe("contain");
  expect(await image.evaluate((element) => getComputedStyle(element).objectPosition)).toContain("50%");

  const fci = page.locator("#fci");
  await expect(fci.getByRole("heading", { name: "Oficiálne zaradenie FCI" })).toBeVisible();
  await expect(page.getByTestId("breed-fci-cta")).toHaveAttribute(
    "href", "/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak/fci-standard",
  );
  // Direct fragment links continue to resolve after removing the redundant nav.
  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak#fci");
  await expect(page).toHaveURL(/#fci$/);
  await expect(page.locator("#fci")).toBeVisible();
  const sports = page.locator("#sporty");
  if (await sports.count()) {
    await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak#sporty");
    await expect(page).toHaveURL(/#sporty$/);
    await expect(sports).toBeVisible();
  }

  for (const href of [
    "/adresar/chovatelske-kluby",
    "/adresar/chovatelske-stanice",
    "/adresar/kynologicke-kluby",
  ]) {
    await expect(page.locator(`a[href="${href}"]`)).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Psí tréneri", exact: true })).toHaveAttribute("href", "/adresar/treneri");
  await expect(page.locator('a[href^="/adresar/treneri?breed="]')).toHaveCount(0);
  await expectNoHorizontalOverflow(page, "Breed profile shared detail layout");
  await expectAxeClean(page, "Breed profile");

  const fciCta = page.getByTestId("breed-fci-cta");
  await fciCta.focus();
  await expect(fciCta).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/plemena\/ovciarske-a-pastierske\/biely-svajciarsky-ovciak\/fci-standard$/);

  await page.goto("/plemena/retrievery-sliedice-vodne/nova-scotia-duck-tolling-retriever");
  await expect(page.getByText("Fotografia sa pripravuje", { exact: true })).toBeVisible();
});

test("breed profile: FCI standard renders eight compact Notion sections and working anchor navigation", async ({ page }) => {
  await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak");
  const cta = page.getByTestId("breed-fci-cta");
  await expect(cta).toHaveAttribute("href", "/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak/fci-standard");

  const response = await page.goto("/plemena/ovciarske-a-pastierske/biely-svajciarsky-ovciak/fci-standard", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/i);

  const groups = page.locator("[data-fci-group]");
  await expect(groups).toHaveCount(8);
  await expect(page.locator("[data-fci-trigger], [data-fci-group] [hidden]")).toHaveCount(0);
  await expect(page.getByTestId("fci-expand-all")).toHaveCount(0);
  await expect(page.getByTestId("fci-collapse-all")).toHaveCount(0);
  await expect(page.getByText("Jednotlivé časti sú zbalené")).toHaveCount(0);

  const subsections = page.locator("[data-fci-subsection]");
  const subsectionCount = await subsections.count();
  expect(subsectionCount).toBeGreaterThan(0);
  for (let index = 0; index < subsectionCount; index += 1) {
    const subsection = subsections.nth(index);
    await expect(subsection).toBeVisible();
    expect((await subsection.textContent())?.trim(), `FCI subsection ${index} is empty`).toBeTruthy();
    expect(await subsection.locator("p, dl").count(), `FCI subsection ${index} has no content element`).toBeGreaterThan(0);
  }

  const errors = page.locator('[data-fci-group="chyby"]');
  if (await errors.count()) {
    await expect(errors.getByRole("heading", { name: "Chyby", exact: true })).toHaveCount(1);
    await expect(errors.locator("h3").filter({ hasText: /^Chyby$/ })).toHaveCount(0);
  }

  const sidebar = page.getByTestId("fci-sidebar");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page, `FCI reference at ${width}px`);
    await expect(groups.first()).toBeVisible();
    if (width > 900) {
      await expect(sidebar).toBeVisible();
      expect(await sidebar.evaluate((element) => getComputedStyle(element).position)).toBe("sticky");
    } else {
      await expect(sidebar).toBeHidden();
    }
  }
  const headLink = sidebar.getByRole("link", { name: /Hlava/ });
  await headLink.click();
  await expect(page).toHaveURL(/#hlava$/);
  await expect(page.locator("#hlava")).toBeVisible();
});

test("breed profile: sparse FCI content never renders empty groups or subsections", async ({ page }) => {
  const response = await page.goto("/plemena/stavace/burgosky-stavac/fci-standard", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expectNoHorizontalOverflow(page, "Burgos FCI standard");
  const groups = page.locator("[data-fci-group]");
  const groupCount = await groups.count();
  expect(groupCount, "Sparse FCI page should expose only available groups").toBeGreaterThan(0);
  expect(groupCount).toBeLessThanOrEqual(7);

  const subsections = page.locator("[data-fci-subsection]");
  const subsectionCount = await subsections.count();
  expect(subsectionCount).toBeGreaterThan(0);
  for (let index = 0; index < subsectionCount; index += 1) {
    expect((await subsections.nth(index).textContent())?.trim(), `Sparse FCI subsection ${index} is empty`).toBeTruthy();
  }
});

test("comparison keeps names in view and readable recommendations on desktop and mobile", async ({ page }) => {
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    // The local atlas intentionally includes identity-only breeds. Use two full editorial fixtures.
    await page.goto("/porovnat-plemena?prve=biely-svajciarsky-ovciak&druhe=anglicky-mastif");
    const names = page.locator(".comparison-sticky-head strong");
    await expect(names).toHaveCount(2);
    const breedNames = await page.locator(".compare-breed-heading h2").allTextContents();
    expect(breedNames).toEqual(["Biely švajčiarsky ovčiak", "Anglický mastif"]);
    await expect(names).toHaveText(breedNames);
    await expect(page.locator("main [data-unified-section-hero]")).toHaveAttribute("data-hero-variant", "task");
    await expect(page.locator("main [data-unified-section-hero-tools]")).toHaveCount(0);

    const row = page.locator(".comparison-sticky-head");
    await expect.poll(() => page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--psipedia-sticky-header-height")),
    )).toBeGreaterThan(0);
    await row.evaluate((element) => {
      const offset = Number.parseFloat(getComputedStyle(element).insetBlockStart);
      window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - offset + 100, behavior: "instant" });
    });
    await expect.poll(() => row.evaluate((element) =>
      Math.abs(element.getBoundingClientRect().top - Number.parseFloat(getComputedStyle(element).insetBlockStart)),
    )).toBeLessThan(3);
    await expectNoHorizontalOverflow(page, `Breed compare at ${width}px`);
    const summaries = page.locator(".comparison-summary article");
    await expect(summaries).toHaveCount(2);
    for (const summary of await summaries.all()) {
      for (const kind of [".comparison-good", ".comparison-consider"]) {
        const recommendation = summary.locator(`${kind} li`).first();
        await expect(recommendation).toBeVisible();
        expect(await recommendation.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(15);
      }
    }
  }
});

test("public breed finder preserves answers, compares atlas breeds and is usable on mobile", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.goto("/plemena");
  const entry = page.getByRole("link", { name: "Ktoré plemeno sa ku mne hodí?" });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/vyber-plemena$/);
  await expect(page.getByRole("heading", { name: "Ktoré plemeno sa ku mne hodí?" })).toBeVisible();
  const form = page.getByTestId("breed-finder-form");
  await expect(form.getByRole("button", { name: "Pokračovať" })).toBeDisabled();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page, "breed finder question at " + width);
    await expect(form.getByRole("radio", { name: "V dome" })).toBeVisible();
    const labelBounds = await form.locator("label").first().boundingBox();
    expect(labelBounds?.height).toBeGreaterThanOrEqual(44);
    const file = testInfo.outputPath("breed-finder-question-" + width + ".png");
    await form.screenshot({ path: file });
    await testInfo.attach("breed finder question " + width, { path: file, contentType: "image/png" });
  }
  await form.getByRole("radio", { name: "V dome" }).check();
  await form.getByRole("button", { name: "Pokračovať" }).click();
  await form.getByRole("radio", { name: "Približne jednu až dve hodiny" }).check();
  await form.getByRole("button", { name: "Späť" }).click();
  await expect(form.getByRole("radio", { name: "V dome" })).toBeChecked();
  await form.getByRole("button", { name: "Pokračovať" }).click();
  await expect(form.getByRole("radio", { name: "Približne jednu až dve hodiny" })).toBeChecked();
  await form.getByRole("button", { name: "Pokračovať" }).click();
  for (const choice of [
    "Dlhšie prechádzky, výlety a hry",
    "Už mám skúsenosti so starostlivosťou a výcvikom",
    "Nie alebo iba príležitostné návštevy", "Nie", "Nie",
    "Rátam aj s náročnou údržbou a salónom", "Na veľkosti mi nezáleží",
  ]) {
    await form.getByRole("radio", { name: choice, exact: true }).check();
    const advance = form.getByRole("button", { name: /Pokračovať|Zobraziť výber plemien/ });
    await advance.click();
  }
  await expect(page.getByRole("heading", { name: "Plemená, ktoré stojí za to preskúmať" })).toBeVisible();
  const profiles = page.getByRole("link", { name: "Celý profil plemena" });
  expect(await profiles.count()).toBeGreaterThanOrEqual(2);
  await expect(profiles.first()).toHaveAttribute("href", /^\/plemena\/[a-z0-9-]+\/[a-z0-9-]+$/);
  await expect(page.getByRole("link", { name: "Porovnať prvé dve plemená" })).toHaveAttribute("href", /\/porovnat-plemena\?prve=.+&druhe=.+/);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page, "breed finder results at " + width);
    const file = testInfo.outputPath("breed-finder-result-" + width + ".png");
    await page.getByRole("region", { name: "Plemená, ktoré stojí za to preskúmať" }).locator("article").first().screenshot({ path: file });
    await testInfo.attach("breed finder result " + width, { path: file, contentType: "image/png" });
  }
  await page.getByRole("button", { name: "Upraviť odpovede" }).click();
  await expect(form.getByRole("radio", { name: "V dome" })).toBeChecked();
  await expect(form.getByRole("button", { name: "Pokračovať" })).toBeEnabled();
});
