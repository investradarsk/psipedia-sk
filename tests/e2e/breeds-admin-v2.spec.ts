import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

function suffix(testInfo: TestInfo) {
  return testInfo.project.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
}

function draftName(testInfo: TestInfo) {
  return `BREEDS ADMIN E2E ${suffix(testInfo)}`;
}

async function necessaryCookies(page: Page) {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
}

async function waitForBreedEditor(page: Page) {
  await expect(page.locator('.admin-breed-editor[data-admin-breed-editor-ready="true"]')).toBeVisible();
}

// The list is streamed from SSR. Its inputs and paging controls exist before
// React attaches event handlers. E2E must await the canonical readiness
// marker rather than clicking a non-hydrated control.
async function waitForBreedList(page: Page) {
  await expect(page.locator('[data-admin-breed-hydrated="true"]')).toBeVisible();
}

async function openCreatedDraft(page: Page, testInfo: TestInfo) {
  await page.goto("/admin/plemena", { waitUntil: "domcontentloaded" });
  await waitForBreedList(page);
  await page.getByPlaceholder("Názov, slug, pôvod, FCI…").fill(draftName(testInfo));
  await page.getByRole("link", { name: draftName(testInfo) }).click();
  await waitForBreedEditor(page);
  await expect(page.getByLabel("Názov plemena")).toHaveValue(draftName(testInfo));
}

async function goToBreedEditorSection(page: Page, label: string, id: string) {
  const navigation = page.getByRole("navigation", { name: "Sekcie pracovného editora" });
  await expect(navigation).toBeVisible();
  const mobileSelect = navigation.getByRole("combobox", { name: "Sekcia editora" });
  if (await mobileSelect.isVisible()) {
    await mobileSelect.selectOption(id);
  } else {
    await navigation.getByRole("button", { name: label, exact: true }).click();
  }
  await expect(page.locator("#" + id)).toBeFocused();
}
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("BREEDS-ADMIN Plemená Admin 2.0", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => necessaryCookies(page));

  test("bounded breed list paginates and resets to the first page after filters", async ({ page }) => {
    await page.goto("/admin/plemena", { waitUntil: "domcontentloaded" });
    await waitForBreedList(page);
    const rows = page.locator("[data-admin-breed-row]");
    await expect(rows.first()).toBeVisible();
    const firstPageRows = await rows.count();
    expect(firstPageRows).toBeLessThanOrEqual(50);
    const pager = page.getByRole("navigation", { name: "Stránkovanie plemien" });
    if (await pager.isVisible()) {
      await expect(rows).toHaveCount(50);
      await expect(pager.getByRole("button", { name: "Predchádzajúca" })).toBeDisabled();
      await pager.getByRole("button", { name: "Nasledujúca" }).click();
      await expect(pager.getByText(/Strana 2 z/)).toBeVisible();
      await expect(rows.first()).toBeVisible();
      await expect(rows).not.toHaveCount(0);
      const secondPageRows = await rows.count();
      expect(secondPageRows).toBeGreaterThan(0);
      expect(secondPageRows).toBeLessThanOrEqual(50);
    }
    await page.getByPlaceholder("Názov, slug, pôvod, FCI…").fill("burgosky");
    await expect(page.locator("[data-admin-breed-row]").filter({ hasText: "Burgoský stavač" })).toBeVisible();
    await expect(rows).toHaveCount(1);
    await expect(pager).toHaveCount(0);
    await expect(page.getByText(/Nájdené: 1 z/)).toBeVisible();
  });

  test("dense list supports search, FCI/status/completeness filters and guarded publication bulk", async ({ page }) => {
    await page.goto("/admin/plemena", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1, name: "Plemená" })).toBeVisible();
    await expect(page.getByText("Obsahovo neúplné")).toBeVisible();
    await expect(page.locator('[data-admin-breed-hydrated="true"]')).toBeVisible();

    const search = page.getByPlaceholder("Názov, slug, pôvod, FCI…");
    await search.fill("burgosky");
    const burgos = page.locator("[data-admin-breed-row]").filter({ hasText: "Burgoský stavač" });
    await expect(burgos).toBeVisible();
    await expect(burgos.locator("[data-breed-completeness]").first()).toBeVisible();

    await page.getByLabel("FCI skupina").selectOption("7");
    await expect(burgos).toBeVisible();
    await page.getByRole("combobox", { name: "Úplnosť", exact: true }).selectOption("incomplete");
    await expect(burgos).toBeVisible();
    await page.getByRole("button", { name: "Zrušiť filtre" }).click();

    await search.fill("Biely svajciarsky");
    const row = page.locator("[data-admin-breed-row]").filter({ hasText: "Biely švajčiarsky ovčiak" });
    await expect(row).toBeVisible();
    await row.getByRole("checkbox", { name: /Vybrať Biely švajčiarsky ovčiak/ }).check();
    await page.getByRole("button", { name: "Stiahnuť do konceptu" }).click();
    const draftDialog = page.getByRole("dialog", { name: "Stiahnuť vybrané plemená do konceptu" });
    await expect(draftDialog).toBeVisible();
    await draftDialog.getByRole("button", { name: "Stiahnuť do konceptu" }).click();
    await expect(row.getByText("Koncept", { exact: true })).toBeVisible();

    await row.getByRole("checkbox", { name: /Vybrať Biely švajčiarsky ovčiak/ }).check();
    await page.getByRole("button", { name: "Publikovať" }).click();
    const publishDialog = page.getByRole("dialog", { name: "Publikovať vybrané plemená" });
    await publishDialog.getByRole("button", { name: "Publikovať" }).click();
    await expect(row.getByText("Publikované", { exact: true })).toBeVisible();
  });

  test("create/edit regression keeps plain canonical breed fields editable without a storage migration", async ({ page }, testInfo) => {
    await page.goto("/admin/plemena/novy", { waitUntil: "domcontentloaded" });
    await waitForBreedEditor(page);
    await page.getByLabel("Názov plemena").fill(draftName(testInfo));
    await goToBreedEditorSection(page, "O plemene", "breed-overview");
    await page.getByLabel("Krátky úvod v hero (2–4 vety)").fill("Izolovaný lokálny koncept pre BREEDS-ADMIN E2E.");
    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    await expect(page).toHaveURL(/\/admin\/plemena\/\d+$/);
    await waitForBreedEditor(page);

    await goToBreedEditorSection(page, "O plemene", "breed-overview");
    const heroIntro = page.getByRole("textbox", { name: "Krátky úvod v hero (2–4 vety)", exact: true });
    await expect(heroIntro).toHaveText("Izolovaný lokálny koncept pre BREEDS-ADMIN E2E.");
    await heroIntro.press("ControlOrMeta+a");
    await heroIntro.press("Backspace");
    await expect(heroIntro).toHaveText("");
    await expect(heroIntro).toBeFocused();
    // Regression: the first real pointer click must submit, even when a text
    // field still owns focus and the mobile save bar is temporarily unpinned.
    const saveResponse = page.waitForResponse(response => /\/api\/admin\/breeds\/\d+$/.test(response.url()) && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    expect((await saveResponse).ok()).toBe(true);
    await expect(page.getByText("Koncept je uložený.", { exact: true })).toBeVisible();
    await page.reload();
    await waitForBreedEditor(page);
    await goToBreedEditorSection(page, "O plemene", "breed-overview");
    await expect(heroIntro).toHaveText("");
    const overviewField = page.getByLabel("Prehľad plemena");
    await overviewField.fill("Overený lokálny prehľad používaný iba v izolovanom CI.");
    if (testInfo.project.name.includes("mobile")) {
      // A real touchscreen tap must also submit on the first attempt.
      await expect(overviewField).toBeFocused();
      const touchSave = page.waitForResponse(response => /\/api\/admin\/breeds\/\d+$/.test(response.url()) && response.request().method() === "PUT");
      await page.getByRole("button", { name: "Uložiť koncept" }).tap();
      expect((await touchSave).ok()).toBe(true);
      await expect(page.getByText("Koncept je uložený.", { exact: true })).toBeVisible();
      await page.reload();
      await waitForBreedEditor(page);
      await goToBreedEditorSection(page, "O plemene", "breed-overview");
      await expect(overviewField).toContainText("Overený lokálny prehľad používaný iba v izolovanom CI.");
    }
    await goToBreedEditorSection(page, "Život a starostlivosť", "breed-practical");
    await page.getByLabel("Potreba pohybu").fill("Lokálny test praktického obsahu.");
    await goToBreedEditorSection(page, "Plemeno v skratke", "breed-basic");
    await page.getByLabel("FCI skupina", { exact: true }).selectOption("8");
    const sectionField = page.getByLabel("FCI sekcia", { exact: true });
    // Structured D1 values use a select; the canonical fallback uses text.
    if (await sectionField.evaluate(node => node.tagName === "SELECT"))
      await sectionField.selectOption("1");
    else await sectionField.fill("Retrievery");
    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    await expect(page.getByText("Koncept je uložený.", { exact: true })).toBeVisible();
    await page.reload();
    await waitForBreedEditor(page);
    await goToBreedEditorSection(page, "O plemene", "breed-overview");
    await expect(page.getByLabel("Prehľad plemena")).toContainText("Overený lokálny prehľad používaný iba v izolovanom CI.");
    await goToBreedEditorSection(page, "Život a starostlivosť", "breed-practical");
    await expect(page.getByLabel("Potreba pohybu")).toContainText("Lokálny test praktického obsahu.");
  });

  test("sports drawer and canonical section navigation persist", async ({ page }, testInfo) => {
    await openCreatedDraft(page, testInfo);
    await goToBreedEditorSection(page, "Fotografie, športy, zdroje", "breed-media");

    await page.getByRole("button", { name: "+ Pridať šport" }).click();
    const sportDrawer = page.getByRole("dialog", { name: "Pridať šport" });
    await sportDrawer.getByLabel("Šport").selectOption("nosework");
    await sportDrawer.getByLabel("Vhodnosť 1–5").fill("4");
    await sportDrawer.getByLabel("Krátka poznámka").fill("Izolovaný E2E šport.");
    await sportDrawer.getByRole("button", { name: "Uložiť šport" }).click();
    await expect(sportDrawer).toBeHidden();
    await expect(page.locator("#breed-media").getByText("Nosework", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    await expect(page.getByText("Koncept je uložený.", { exact: true })).toBeVisible();
    await page.reload();
    await waitForBreedEditor(page);
    await goToBreedEditorSection(page, "Fotografie, športy, zdroje", "breed-media");
    await expect(page.locator("#breed-media").getByText("Nosework", { exact: true })).toBeVisible();
    const sportRow = page.getByRole("article").filter({ hasText: "Nosework" });
    await sportRow.getByRole("button", { name: "Upraviť" }).click();
    const editSport = page.getByRole("dialog", { name: "Upraviť šport" });
    await editSport.getByLabel("Vhodnosť 1–5").fill("6");
    await editSport.getByRole("button", { name: "Uložiť šport" }).click();
    await expect(editSport.getByRole("alert")).toContainText("od 1 do 5");
    await editSport.getByLabel("Vhodnosť 1–5").fill("5");
    await editSport.getByRole("button", { name: "Uložiť šport" }).click();
    await expect(page.getByText("Vhodnosť 5/5")).toBeVisible();
  });

  test("FCI and SEO use separate navigable sections; photo manager still supports removal", async ({ page }) => {
    await page.goto("/admin/plemena", { waitUntil: "domcontentloaded" });
    await waitForBreedList(page);
    await page.getByPlaceholder("Názov, slug, pôvod, FCI…").fill("Biely svajciarsky");
    await page.getByRole("link", { name: "Biely švajčiarsky ovčiak" }).click();
    await waitForBreedEditor(page);

    await goToBreedEditorSection(page, "FCI štandard", "breed-fci");
    const fciSection = page.locator("#breed-fci");
    await expect(fciSection.getByLabel("FCI štandard PDF")).toBeVisible();
    await expect(fciSection.getByText("B. Stavba tela a pohyb")).toBeVisible();
    await goToBreedEditorSection(page, "Publikovanie a SEO", "breed-settings");
    const seoSection = page.locator("#breed-settings");
    await expect(seoSection.getByLabel("SEO titulok")).toBeVisible();
    await expect(seoSection.getByLabel("Meta popis")).toBeVisible();

    await goToBreedEditorSection(page, "Fotografie, športy, zdroje", "breed-media");
    const imageSection = page.locator("#breed-media");
    await expect(imageSection.locator("img").first()).toBeVisible();
    await imageSection.getByRole("button", { name: "Odstrániť titulnú fotografiu" }).click();
    await expect(imageSection.getByText(/verejne sa použije fallback/)).toBeVisible();
    const uploadInput = imageSection.locator('input[type="file"]').first();
    await expect(uploadInput).toHaveAttribute("accept", "image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp,image/avif,.avif");
    await uploadInput.setInputFiles({ name: "unsupported.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
    await expect(page.getByText(/Nepodporovaný súbor alebo príliš veľa fotografií/)).toBeVisible();
  });

  test("editor is keyboard reachable, axe-clean and has no horizontal overflow at 390px", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreatedDraft(page, testInfo);
    await expectNoHorizontalOverflow(page);

    const firstField = page.getByLabel("Názov plemena");
    await firstField.focus();
    await expect(firstField).toBeFocused();
    await page.keyboard.press("Tab");

    const axe = await new AxeBuilder({ page })
      .include(".admin-breed-editor")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = axe.violations.filter((item) => item.impact === "critical" || item.impact === "serious");
    expect(serious, serious.map((item) => `${item.id}: ${item.help}`).join("\n")).toEqual([]);
    await expectNoHorizontalOverflow(page);
  });
});
