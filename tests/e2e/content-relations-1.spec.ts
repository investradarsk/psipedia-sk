import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function configurePage(page: Page, projectName: string) {
  await page.setViewportSize(projectName.includes("mobile")
    ? { width: 390, height: 844 }
    : { width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectAccessibleMain(page: Page) {
  const result = await new AxeBuilder({ page })
    .include("main#obsah")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = result.violations.filter((violation) =>
    violation.impact === "serious" || violation.impact === "critical");
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

test.beforeEach(async ({ page }, testInfo) => {
  await configurePage(page, testInfo.project.name);
});

test("explicit article, breed and directory relations use canonical links and hide invalid targets", async ({ page }, testInfo) => {
  const articleResponse = await page.goto("/clanky/content-relations-e2e-clanok", { waitUntil: "domcontentloaded" });
  expect(articleResponse?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "CONTENT-RELATIONS E2E článok" })).toBeVisible();
  const articleSection = page.locator('[data-explicit-content-relation="article-breed"]');
  await expect(articleSection.getByRole("heading", { name: "Plemená prepojené s týmto článkom" })).toBeVisible();
  const articleBreedLink = articleSection.getByRole("link", { name: /CONTENT-RELATIONS E2E plemeno/i }).first();
  await expect(articleBreedLink).toHaveAttribute("href", "/plemena/retrievery-sliedice-vodne/content-relations-e2e-plemeno");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://psipedia.sk/clanky/content-relations-e2e-clanok",
  );
  await articleBreedLink.focus();
  await expect(articleBreedLink).toBeFocused();
  await expectNoHorizontalOverflow(page);

  const emptyArticleResponse = await page.goto("/clanky/content-relations-e2e-bez-vazby", { waitUntil: "domcontentloaded" });
  expect(emptyArticleResponse?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Plemená prepojené s týmto článkom" })).toHaveCount(0);

  const breedResponse = await page.goto("/plemena/retrievery-sliedice-vodne/content-relations-e2e-plemeno", { waitUntil: "domcontentloaded" });
  expect(breedResponse?.status()).toBe(200);
  const breedMain = page.locator("main#obsah");
  await expect(breedMain.getByRole("heading", { name: "Čítajte tiež" })).toBeVisible();
  // Breed profiles render desktop/mobile article lists in separate responsive
  // slots. Both exist in the DOM but exactly one is shown at a given viewport.
  const visibleRelatedSlot = testInfo.project.name.includes("mobile") ? "mobile" : "desktop";
  const breedArticleLink = breedMain.locator(
    `#suvisiaci-obsah-${visibleRelatedSlot} a[data-article-list-item][href="/clanky/content-relations-e2e-clanok"]`,
  );
  await expect(breedArticleLink).toHaveCount(1);
  await expect(breedArticleLink).toBeVisible();
  await expect(breedArticleLink).toContainText("CONTENT-RELATIONS E2E článok");
  await expect(breedMain.getByText("CONTENT-RELATIONS skrytý draft článok", { exact: false })).toHaveCount(0);
  await expect(breedMain.getByText("CONTENT-RELATIONS noncanonical článok", { exact: false })).toHaveCount(0);
  await expect(breedMain.getByRole("heading", { name: "Chovateľské kluby pre toto plemeno" })).toBeVisible();
  await expect(breedMain.getByRole("link", { name: /CONTENT-RELATIONS E2E chovateľský klub/i })).toHaveAttribute(
    "href",
    "/adresar/chovatelske-kluby/content-relations-e2e-klub",
  );
  await expect(breedMain.getByText("CONTENT-RELATIONS archivovaná stanica", { exact: false })).toHaveCount(0);
  await expect(breedMain.getByText("CONTENT-RELATIONS noncanonical klub", { exact: false })).toHaveCount(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://psipedia.sk/plemena/retrievery-sliedice-vodne/content-relations-e2e-plemeno",
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: `.e2e-artifacts/content-relations/content-relations-${testInfo.project.name}.png`,
    fullPage: true,
  });

  const directoryResponse = await page.goto(
    "/adresar/chovatelske-kluby/content-relations-e2e-klub",
    { waitUntil: "domcontentloaded" },
  );
  expect(directoryResponse?.status()).toBe(200);
  const directoryMain = page.locator("main#obsah");
  // Kennel clubs now render explicit breed links in the shared expert facts,
  // without the old duplicate standalone related-breeds section.
  const breedFact = directoryMain.getByRole("listitem").filter({
    has: page.getByText("Plemeno", { exact: true }),
  }).filter({ has: page.getByRole("link", { name: /CONTENT-RELATIONS E2E plemeno/i }) });
  await expect(breedFact).toHaveCount(1);
  await expect(breedFact).toBeVisible();
  await expect(directoryMain.getByRole("heading", { name: "Plemená prepojené s týmto profilom" })).toHaveCount(0);
  const directoryBreedLink = breedFact.getByRole("link", { name: /CONTENT-RELATIONS E2E plemeno/i });
  await expect(directoryMain.getByRole("link", { name: /CONTENT-RELATIONS E2E plemeno/i })).toHaveCount(1);
  await expect(directoryBreedLink).toHaveAttribute("href", "/plemena/retrievery-sliedice-vodne/content-relations-e2e-plemeno");
  await directoryBreedLink.focus();
  await expect(directoryBreedLink).toBeFocused();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://psipedia.sk/adresar/chovatelske-kluby/content-relations-e2e-klub",
  );
  await expectNoHorizontalOverflow(page);
  await expectAccessibleMain(page);

  const emptyDirectoryResponse = await page.goto(
    "/adresar/chovatelske-kluby/content-relations-e2e-profil-bez-vazby",
    { waitUntil: "domcontentloaded" },
  );
  expect(emptyDirectoryResponse?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Plemená prepojené s týmto profilom" })).toHaveCount(0);
  await expect(page.locator("main#obsah").getByRole("link", { name: /CONTENT-RELATIONS E2E plemeno/i })).toHaveCount(0);
});

test("organization relation is explicit, lifecycle-filtered and bounded to six adoption cards", async ({ page }) => {
  const response = await page.goto("/organizacie/content-relations-e2e-organizacia", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const main = page.locator("main#obsah");
  await expect(main.getByRole("heading", { level: 1, name: "CONTENT-RELATIONS E2E organizácia" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Psy na adopciu v tejto organizácii" })).toBeVisible();

  const cards = main.locator("[data-adoption-card]");
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toHaveAttribute("data-adoption-card", "cr-pes-7");
  await expect(cards.last()).toHaveAttribute("data-adoption-card", "cr-pes-2");
  await expect(main.getByText("CR Pes 1", { exact: true })).toHaveCount(0);
  await expect(main.getByText("CR Draft pes", { exact: true })).toHaveCount(0);

  const firstCta = cards.first().getByRole("link", { name: "Zobraziť profil", exact: true });
  await expect(firstCta).toHaveAttribute("href", "/pomoc-psom/adopcia/cr-pes-7");
  await firstCta.focus();
  await expect(firstCta).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await expectAccessibleMain(page);
});

test("canonical FCI group landing exposes all SSR profiles and exact editorial relations", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const groupPath = "/plemena/retrievery-sliedice-vodne";
  const breedPath = `${groupPath}/portugalsky-vodny-pes`;
  const articlePath = "/clanky/portugalsky-vodny-pes-historia-rybari";
  const atlasResponse = await page.request.get("/plemena");
  expect(atlasResponse.ok()).toBe(true);
  expect(await atlasResponse.text()).toContain(`href="${groupPath}"`);
  const groupResponse = await page.request.get(groupPath);
  expect(groupResponse.status()).toBe(200);
  const html = await groupResponse.text();
  expect(html).toContain(`href="${breedPath}"`);
  expect(html).toContain('href="/plemena/retrievery-sliedice-vodne/content-relations-e2e-plemeno"');
  expect(html).toContain(`href="${articlePath}"`);
  await page.goto(groupPath, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: "Retrievery, sliediče a vodné psy" })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://psipedia.sk${groupPath}`);
  await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({path: `.e2e-artifacts/content-relations/fci-group-${testInfo.project.name}.png`, fullPage: true});
  await page.goto(`${groupPath}?q=labrador`, { waitUntil: "domcontentloaded" });
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://psipedia.sk${groupPath}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto("/plemena?fciGroup=8", { waitUntil: "domcontentloaded" });
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://psipedia.sk/plemena");
  await expect(page.locator(`a[href="${breedPath}"]`).first()).toBeVisible();
  await page.goto("/clanky/plemena?fciGroup=8", { waitUntil: "domcontentloaded" });
  await expect(page.locator(`a[href="${articlePath}"]`).first()).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto(articlePath, { waitUntil: "domcontentloaded" });
  await expect(page.locator(`[data-explicit-content-relation="article-breed"] a[href="${breedPath}"]`).first()).toBeVisible();
  await page.goto(breedPath, { waitUntil: "domcontentloaded" });
  await expect(page.locator(`nav[aria-label="Navigácia"] a[href="${groupPath}"]`)).toBeVisible();
  const slot = testInfo.project.name.includes("mobile") ? "mobile" : "desktop";
  await expect(page.locator(`#suvisiaci-obsah-${slot} a[href="${articlePath}"]`)).toBeVisible();
  await page.goto("/clanky/plemena?fciGroup=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator('a[href="/clanky/lancashire-heeler-historia-dobytok"]').first()).toBeVisible();
  await page.goto("/clanky/lancashire-heeler-historia-dobytok", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-explicit-content-relation="article-breed"]')).toHaveCount(0);
});

// These URLs are intentionally new, so there is no corresponding page in the
// Git ancestor. Verify real rendered pages and preserve screenshots independently
// of the before/after comparison for the existing atlas and article routes.
test("new FCI group pages render without overflow and retain the varietal guide", async ({ page }, testInfo) => {
  const paths = [
    ["/plemena/retrievery-sliedice-vodne", "Retrievery, sliediče a vodné psy", "/plemena/retrievery-sliedice-vodne/portugalsky-vodny-pes"],
    ["/plemena/jazveciky", "Jazvečíky", "/plemena/jazveciky/jazvecik"],
  ] as const;
  const widths = testInfo.project.name.includes("mobile") ? [390,320] : [1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    for (const [path, title, profile] of paths) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page.locator("main#obsah").getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(page.locator(`main#obsah a[href="${profile}"]`).first()).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://psipedia.sk${path}`);
      await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/);
      if (path.endsWith("jazveciky")) {
        await expect(page.getByRole("heading", { name: "Ako sa rozlišuje deväť variet jazvečíka?" })).toBeVisible();
        await expect(page.getByRole("link", { name: "Oficiálny plemenný štandard FCI 148" })).toHaveAttribute("href", "https://www.fci.be/en/nomenclature/DACHSHUND-148.html");
      }
      await expectNoHorizontalOverflow(page);
      const slug = path.split("/").at(-1);
      await page.screenshot({path: `.e2e-artifacts/content-relations/new-group-${slug}-${width}.png`, fullPage: true});
    }
  }
});


test("FCI article archive matches unaccented and uppercase Slovak searches within the selected group", async ({ page }) => {
  const target = "/clanky/portugalsky-vodny-pes-historia-rybari";
  await page.goto("/clanky/plemena?fciGroup=8", { waitUntil: "domcontentloaded" });
  await expect(page.locator(`main a[href="${target}"]`).first()).toBeVisible();
  // Native GET submission must run after the header's hydration-time layout
  // effect. The mobile CI trace showed the first click being replayed before
  // this signal and no GET request being issued. Every real click and result
  // assertion below remains mandatory.
  const waitForHydratedDocument = async () => {
    await page.waitForLoadState("domcontentloaded");
    await expect.poll(() => page.evaluate(() => Number.parseFloat(
      document.documentElement.style.getPropertyValue("--psipedia-sticky-header-height")
    ))).toBeGreaterThan(0);
  };
  for (const q of ["portugalsky", "PORTUGALSKÝ"]) {
    await waitForHydratedDocument();
    await page.getByRole("searchbox", { name: "Hľadať medzi článkami" }).fill(q);
    await page.getByRole("button", { name: "Hľadať", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(q);
    expect(new URL(page.url()).searchParams.get("fciGroup")).toBe("8");
    await expect(page.locator(`main a[href="${target}"]`).first()).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
  await waitForHydratedDocument();
  await page.getByRole("searchbox",{name:"Hľadať medzi článkami"}).fill("%");
  await page.getByRole("button",{name:"Hľadať",exact:true}).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("%");
  await expect(page.getByText("0 článkov", { exact: true })).toBeVisible();
  await expect(page.locator(`main a[href="${target}"]`)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test("atlas parent FCI section retains matching child and excludes unrelated prefix and origin", async ({ page }) => {
  const scope = "/plemena?fciGroup=9&origin=Franc%C3%BAzsko";
  const child = "CI FCI 9 child";
  const parent = "CI FCI 9 parent";
  const other = "CI FCI 9 unrelated";
  for (const section of ["1", "1.1", "10"]) {
    const response = await page.goto(`${scope}&fciSection=${section}`, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const main = page.locator("main#obsah");
    await expect(main.getByRole("combobox", { name: /FCI sekcia/i })).toHaveValue(section);
    await expect(main.getByRole("heading", { name: parent, exact: true })).toHaveCount(0);
    if (section === "10") {
      await expect(main.getByRole("heading", { name: other, exact: true })).toBeVisible();
      await expect(main.getByRole("heading", { name: child, exact: true })).toHaveCount(0);
    } else {
      await expect(main.getByRole("heading", { name: child, exact: true })).toBeVisible();
      await expect(main.getByRole("heading", { name: other, exact: true })).toHaveCount(0);
    }
    await expectNoHorizontalOverflow(page);
  }
});
