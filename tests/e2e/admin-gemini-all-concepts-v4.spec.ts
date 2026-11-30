import { expect, test } from "@playwright/test";

// Variant B screenshots exercise the real rendered page with mocked read-only
// canonical D1 response. No external Notion, production D1 or paid Gemini calls.
test("Gemini V4 all concepts: 22 categories, 3 sections and compact mobile rows", async ({ page }, testInfo) => {
  const widths = testInfo.project.name === "mobile-chromium" ? [390, 320] : [1440];
  const calls: string[] = [];
  let writes = 0;
  const examples = [
    {id:11,agenda:"directory",stableKey:"directory.veterinari",name:"E2E veterinárna ambulancia",city:"Nitra",status:"DRAFT",updatedAt:"2026-10-17T11:00:00Z",editorUrl:"/admin/adresar/11"},
    {id:321,agenda:"events",stableKey:"events.vystavy",name:"E2E výstava psov",city:"Trnava",status:"DRAFT",updatedAt:"2026-10-17T12:00:00Z",editorUrl:"/admin/podujatia/321"},
    {id:33,agenda:"organizations",stableKey:"help.utulky",name:"E2E útulok",city:"Bratislava",status:"DRAFT",updatedAt:"2026-10-17T13:00:00Z",editorUrl:"/admin/organizacie/33"},
    {id:44,agenda:"directory",stableKey:"directory.veterinari",name:"E2E publikovaný profil",city:"Nitra",status:"PUBLISHED",updatedAt:"2026-10-17T14:00:00Z",editorUrl:"/admin/adresar/44"},
  ];
  await page.route(/\/api\/admin\/gemini-automation\/canonical-concepts(?:\?|$)/, route => {
    const request = route.request();
    if (request.method() !== "GET") { writes++; return route.abort(); }
    calls.push(request.url());
    return route.fulfill({ status: 200, json: { drafts: examples } });
  });
  await page.route("**/api/admin/gemini-automation/run", route => {
    if (route.request().method() === "POST") writes++;
    return route.abort();
  });

  for (const width of widths) {
    calls.length = 0;
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 840 });
    const response = await page.goto("/admin/automatizacie-gemini/koncepty", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBeLessThan(400);
    await expect(page.getByText(/Zobrazené 3 z 4 záznamov/)).toBeVisible();
    expect(calls.length).toBe(1);
    await expect(page.getByText("E2E publikovaný profil")).toHaveCount(0);
    await page.getByRole("combobox",{name:"Stav",exact:true}).selectOption("ALL");
    await expect(page.getByText("E2E publikovaný profil")).toBeVisible();
    await page.getByRole("combobox",{name:"Stav",exact:true}).selectOption("DRAFT");
    expect(writes).toBe(0);

    // V4 uses one compact table rather than three section headings.
    // All three domain groups remain accessible through the category filter.
    await expect(page.getByRole("heading", { name: "Všetky koncepty Gemini" })).toBeVisible();
    const categoryFilter = page.getByRole("combobox", { name: "Kategória" });
    for (const group of ["Služby pre psov", "Podujatia", "Pomoc psom"]) {
      await expect(categoryFilter.locator(`optgroup[label="${group}"]`)).toHaveCount(1);
    }
    await expect(categoryFilter.locator("optgroup")).toHaveCount(3);
    await expect(page.getByRole("table").getByRole("columnheader", { name: "Kategória" })).toBeVisible();
    await expect(page.getByText("E2E veterinárna ambulancia")).toBeVisible();
    await expect(page.getByText("E2E výstava psov")).toBeVisible();
    await expect(page.getByText("E2E útulok")).toBeVisible();
    await expect(page.getByRole("row", { name: /E2E výstava psov/ })
      .getByRole("link", { name: /Editor/ }))
      .toHaveAttribute("href", "/admin/podujatia/321");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);

    await page.screenshot({
      path: ".e2e-artifacts/gemini-dashboard-v3/all-concepts-v4-" + width + ".png",
      fullPage: true,
    });

    const search = page.getByRole("searchbox", { name: "Hľadať koncept" });
    await search.fill("AMBULANCIA");
    await expect(page.getByText("E2E veterinárna ambulancia")).toBeVisible();
    await expect(page.getByText("E2E útulok")).toHaveCount(0);
    await search.fill("");

    const category = page.getByRole("combobox", { name: "Kategória" });
    await expect(category.locator("option")).toHaveCount(23); // 22 + all
    await category.selectOption("help.utulky");
    await expect(page.getByText("E2E útulok")).toBeVisible();
    await expect(page.getByText("E2E výstava psov")).toHaveCount(0);
    // Every canonical row uses its existing native editor.
    await expect(page.getByRole("row", { name: /E2E útulok/ })
      .getByRole("link", { name: /Editor/ }))
      .toHaveAttribute("href", "/admin/organizacie/33");
    await expect(page.getByRole("combobox", { name: "Kategória" })).toHaveValue("help.utulky");
    expect(writes).toBe(0);
  }
});
