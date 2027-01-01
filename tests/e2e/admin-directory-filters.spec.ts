import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// The shared directory editor shows one section at a time. Use its real
// accessible navigation instead of trying to interact with hidden panels.
async function openDirectoryEditorSection(page: Page, label: string) {
  const navigation = page.getByRole("navigation", { name: "Sekcie profilu adresára" });
  await expect(navigation).toHaveAttribute("data-admin-editor-nav-ready", "true");
  const mobileSelect = navigation.getByRole("combobox", { name: "Sekcia editora" });
  // The shared component switches to a native select below 820px.
  // Exercise the visible control rather than attempting a hidden desktop click.
  if (await mobileSelect.isVisible()) {
    await mobileSelect.selectOption({ label });
  } else {
    await navigation.getByRole("button", { name: label, exact: true }).click();
  }
}

// On narrow screens the table's server HTML starts in desktop mode and React
// switches it to compact cards during hydration. Interacting with pagination
// before that transition finishes clicks stale coordinates after the reflow.
// Wait for the actual responsive state, not a fixed timeout.
// The advanced drawer trigger lives inside a native <details> element.
// Keep E2E in sync with the actual compact editor, not a permanently
// visible button from the retired layout.
async function openDirectoryAdvancedSettings(page: Page) {
  // The drawer button is a React action; native details may open before hydration.
  await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
  const tools = page.locator("[data-admin-directory-secondary-tools]");
  const summary = tools.locator("summary");
  await expect(summary).toBeVisible();
  if (!(await tools.evaluate((element: HTMLDetailsElement) => element.open))) {
    await summary.click();
  }
  await expect(tools).toHaveAttribute("open", "");
  const advanced = tools.getByRole("button", { name: "Pokročilé a SEO" });
  await expect(advanced).toBeVisible();
  await advanced.click();
  await expect(page.getByRole("dialog", { name: "Pokročilé nastavenia" })).toBeVisible();
  return advanced;
}

async function waitForDirectoryTableLayout(page: Page) {
  const table = page.locator("[data-mobile-focus]").first();
  await expect(table).toBeVisible();
  const narrow = await page.evaluate(() => window.matchMedia("(max-width: 700px)").matches);
  await expect(table).toHaveAttribute("data-mobile-focus", narrow ? "true" : "false");
}

// A detail link must preserve the filtered list it came from. Older E2E
// assertions only accepted bare /admin/adresar/:id and rejected this improvement.
const fixtureReturnTo = "/admin/adresar?category=treneri&q=Directory+Admin+Editor+Fixture";
function expectFilteredDirectoryEditorHref(href: string | null) {
  expect(href).toBeTruthy();
  const parsed = new URL(href!, "http://localhost");
  expect(parsed.pathname).toMatch(/^\/admin\/adresar\/\d+$/);
  expect(parsed.searchParams.get("returnTo")).toBe(fixtureReturnTo);
}

test.describe("admin directory v2", () => {
  test("quick navigation opens the next directory profile with its own form state", async ({ page, baseURL }, testInfo) => {
    const host = new URL(baseURL ?? "http://localhost").hostname;
    test.skip(!["localhost", "127.0.0.1", "::1"].includes(host), "Isolated seeded fixtures only.");
    test.skip(testInfo.project.name !== "desktop-chromium", "Ctrl+K is a desktop workflow.");

    const firstName = "Directory Admin Editor Fixture";
    const secondName = "Bulk Fixture Published";
    await page.goto(fixtureReturnTo, { waitUntil: "domcontentloaded" });
    await page.getByRole("link", { name: firstName, exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/adresar\/\d+(?:\?|$)/);
    const firstPath = new URL(page.url()).pathname;
    const name = page.locator("#directory-name");
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    await expect(name).toHaveValue(firstName);

    await page.keyboard.press("Control+k");
    const palette = page.locator("[data-admin-quick-navigation]");
    await expect(palette).toBeVisible();
    await palette.getByRole("combobox").fill(secondName);
    await palette.getByRole("option", { name: /^Bulk Fixture Published\b/ }).click();

    await expect(page).toHaveURL(url => /^\/admin\/adresar\/\d+$/.test(url.pathname) && url.pathname !== firstPath);
    await expect(name).toHaveValue(secondName);
  });

  test("dense list uses the full dataset, accent-insensitive search and combined filters", async ({ page }) => {
    const response = await page.goto("/admin/adresar?category=veterinari&status=draft&q=E2E", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Služby a prevádzky" })).toBeVisible();
    await expect(page.locator(".admin-directory-results")).toContainText("Nájdené: 61");
    await expect(page.locator("[data-testid='admin-record-row']")).toHaveCount(50);
    await waitForDirectoryTableLayout(page);
    // Compact mobile cards intentionally hide column headers after hydration.
    if (await page.evaluate(() => window.matchMedia("(max-width: 700px)").matches)) {
      await expect(page.getByRole("columnheader", { name: /Aktualizované/ })).toBeHidden();
    } else {
      await expect(page.getByRole("columnheader", { name: /Aktualizované/ })).toBeVisible();
    }

    await page.getByRole("link", { name: "Ďalšia →" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator(".admin-directory-results")).toContainText("Nájdené: 61");
    await expect(page.locator("[data-testid='admin-record-row']")).toHaveCount(11);

    await page.goto("/admin/adresar?category=veterinari&status=draft&q=zilina&region=%C5%BDilinsk%C3%BD+kraj&district=%C5%BDilina&city=%C5%BDilina&verification=unverified&media=without-image");
    await expect(page.locator(".admin-directory-results")).toContainText("Nájdené: 1");
    const onlyRow = page.locator("[data-testid='admin-record-row']").first();
    await expect(onlyRow).toContainText("E2E Veterina 061");
    await expect(onlyRow).toContainText("Neoverené");
    await expect(onlyRow).toContainText("Bez obrázka");
  });

  test("form filters reset pagination and invalid params fall back safely", async ({ page }) => {
    let response = await page.goto("/admin/adresar?category=bogus&status=bogus&verification=bogus&media=bogus&page=-4", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.getByLabel("Kategória")).toHaveValue("");
    await expect(page.locator('select[name="status"]')).toHaveValue("all");
    await expect(page.getByLabel("Overenie")).toHaveValue("all");
    await expect(page.getByLabel("Obrázok")).toHaveValue("all");

    response = await page.goto("/admin/adresar?category=veterinari&status=draft&q=E2E&page=2", { waitUntil: "domcontentloaded" });
    await waitForDirectoryTableLayout(page);
    expect(response?.status()).toBe(200);
    await page.locator('input[name="q"]').fill("E2E");
    await page.getByLabel("Kategória").selectOption("treneri");
    await page.getByRole("button", { name: "Použiť filtre" }).click();
    await page.waitForURL((url) =>
      url.pathname === "/admin/adresar"
      && url.searchParams.get("q") === "E2E"
      && url.searchParams.get("category") === "treneri"
      && url.searchParams.get("status") === "draft"
      && !url.searchParams.has("page"),
    );
    await expect(page.locator(".admin-directory-results")).toContainText("Nájdené: 1");
  });

  test("selection stays page-scoped and clears when pagination or membership changes", async ({ page }) => {
    await page.goto("/admin/adresar?category=veterinari&status=draft&q=E2E");
    await waitForDirectoryTableLayout(page);
    const pageCheckbox = page.getByLabel("Vybrať všetky profily na tejto strane");
    await pageCheckbox.check();
    await expect(page.getByText("50 položiek vybraných na tejto strane")).toBeVisible();
    await expect(page.getByText("Vybrané: 50", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Vybrať všetkých .* výsledkov zodpovedajúcich filtrom/ })).toHaveCount(0);

    await page.getByRole("link", { name: "Ďalšia →" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator("[data-testid='admin-record-row']")).toHaveCount(11);
    await expect(page.getByText("Vybrané: 50", { exact: true })).toHaveCount(0);

    const secondPageCheckbox = page.getByLabel("Vybrať všetky profily na tejto strane");
    await secondPageCheckbox.check();
    await expect(page.getByText("11 položiek vybraných na tejto strane")).toBeVisible();
    await expect(page.getByText("Vybrané: 11", { exact: true })).toBeVisible();

    await page.locator('select[name="status"]').selectOption("published");
    await page.getByRole("button", { name: "Použiť filtre" }).click();
    await expect(page.locator(".admin-directory-results")).toContainText("Nájdené: 1");
    await expect(page.getByText("Vybrané: 11", { exact: true })).toHaveCount(0);
  });

  test("directory bulk publish and move-to-draft execute only after preflight confirmation", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "Mutation flow runs once against the shared local fixture.");
    await page.goto("/admin/adresar?category=dalsie-sluzby&q=Bulk+Fixture");
    await waitForDirectoryTableLayout(page);
    await page.getByLabel("Vybrať profil Bulk Fixture Draft").check();
    await page.getByLabel("Vybrať profil Bulk Fixture Published").check();
    await expect(page.getByText("Vybrané: 2")).toBeVisible();

    await page.getByRole("button", { name: "Skontrolovať publikovanie" }).click();
    let dialog = page.getByRole("dialog", { name: "Publikovať 2 profily?" });
    await expect(dialog).toContainText("Zmení sa: 1 · Preskočí sa: 1");
    await dialog.getByRole("button", { name: /Potvrdiť a vykonať: publikovať/i }).click();
    await expect(dialog).toContainText("Hotovo: 1 zmenených / 1 preskočených / 0 zlyhaní");
    await dialog.getByRole("button", { name: "Zavrieť a obnoviť" }).click();

    await expect(page.locator("[data-testid='admin-record-row']").filter({ hasText: "Bulk Fixture Draft" })).toContainText("Publikované");
    await page.getByLabel("Vybrať všetky profily na tejto strane").check();
    await page.getByRole("button", { name: "Skontrolovať presun do konceptov" }).click();
    dialog = page.getByRole("dialog", { name: "Presunúť do konceptov 2 profily?" });
    await expect(dialog).toContainText("Zmení sa: 2 · Preskočí sa: 0");
    await dialog.getByRole("button", { name: /Potvrdiť a vykonať: presunúť do konceptov/i }).click();
    await expect(dialog).toContainText("Hotovo: 2 zmenených / 0 preskočených / 0 zlyhaní");
    await dialog.getByRole("button", { name: "Zavrieť a obnoviť" }).click();
    await expect(page.locator("[data-testid='admin-record-row']").filter({ hasText: "Bulk Fixture Published" })).toContainText("Koncept");
  });

  test("bulk API enforces same-origin requests and keeps verification outside bulk actions", async ({ page, request }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "Mutation flow runs once against the shared local fixture.");
    const unauthorized = await request.post("http://127.0.0.1:5173/api/admin/bulk/execute", {
      data: {
        module: "directory", action: "publish", snapshotId: "missing",
        membershipFingerprint: "missing", selection: { mode: "all-matching" },
      },
    });
    expect(unauthorized.status()).toBe(401);

    await page.goto("/admin/adresar?category=dalsie-sluzby&status=draft&q=Bulk+Fixture");
    await waitForDirectoryTableLayout(page);
    const origin = new URL(page.url()).origin;

    const rejectedCrossOrigin = await page.request.post("/api/admin/bulk/preflight", {
      headers: { origin: "https://example.invalid" },
      data: {
        module: "directory",
        action: "publish",
        selection: { mode: "explicit", ids: [1] },
      },
    });
    expect(rejectedCrossOrigin.status()).toBe(403);

    const firstRow = page.locator("[data-testid='admin-record-row']").filter({ hasText: "Bulk Fixture" }).first();
    await firstRow.getByRole("checkbox", { name: /^Vybrať profil / }).check();
    const editHref = await firstRow.locator("a.admin-row-edit").getAttribute("href");
    const selectedId = Number(editHref?.match(/\/admin\/adresar\/(\d+)/)?.[1]);
    expect(Number.isSafeInteger(selectedId)).toBeTruthy();

    const preflight = await page.request.post("/api/admin/bulk/preflight", {
      headers: { origin },
      data: {
        module: "directory",
        action: "publish",
        selection: {
          mode: "explicit",
          ids: [selectedId],
          filter: {
            category: "dalsie-sluzby", status: "draft", q: " Bulk Fixture ",
            region: "", district: "", city: "", verification: "all", media: "all",
          },
        },
      },
    });
    expect(preflight.ok()).toBeTruthy();
    const body = await preflight.json();
    expect(body.matched).toBe(1);
    expect(body.eligible).toBe(1);
    expect(body.snapshot.filterFingerprint).toBe(
      "directory:v2:category=dalsie-sluzby&status=draft&q=Bulk+Fixture&region=&district=&city=&verification=all&media=all",
    );

    const execution = await page.request.post("/api/admin/bulk/execute", {
      headers: { origin },
      data: {
        module: "directory",
        action: "publish",
        snapshotId: body.snapshot.id,
        membershipFingerprint: body.snapshot.filterFingerprint,
        selection: { mode: "explicit", ids: [selectedId] },
      },
    });
    expect(execution.ok()).toBeTruthy();
    expect((await execution.json()).counts).toEqual({ requested: 1, updated: 1, skipped: 0, failed: 0 });

    const invalidTrust = await page.request.post("/api/admin/bulk/preflight", {
      headers: { origin },
      data: { module: "directory", action: "verify", selection: { mode: "explicit", ids: [selectedId] } },
    });
    expect(invalidTrust.status()).toBe(400);
  });

  test("directory editor cancels and discards unsaved navigation through shared dialog", async ({ page }) => {
    // This test verifies the unsaved-changes guard, not the listing's link.
    // Read the real editor href and navigate directly, avoiding a click made
    // unstable when Vite injects responsive CSS after the initial render.
    // The dedicated navigation test below still checks that the link works.
    await page.goto("/admin/adresar?category=treneri&q=Directory+Admin+Editor+Fixture", { waitUntil: "load" });
    await waitForDirectoryTableLayout(page);
    const editorHref = await page.getByRole("link", { name: "Directory Admin Editor Fixture", exact: true }).getAttribute("href");
    expectFilteredDirectoryEditorHref(editorHref);
    const editorResponse = await page.goto(editorHref!, { waitUntil: "load" });
    expect(editorResponse?.status()).toBe(200);
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");

    await openDirectoryEditorSection(page, "Kontakty");
    const phone = page.getByLabel("Verejný telefón");
    await expect(phone).toBeVisible();
    const previous = await phone.inputValue();
    await phone.fill(previous + " 9");
    await expect(page.locator("form.admin-directory-editor [data-editor-status]").filter({ hasText: "Neuložené zmeny" })).toBeVisible();

    // The admin shell and the editor both expose this link; exercise the guarded editor link.
    const back = page.locator("form.admin-directory-editor").getByRole("link", { name: "← Späť na adresár", exact: true });
    await back.click();
    const confirm = page.getByRole("dialog", { name: "Neuložené zmeny" });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Pokračovať v úpravách" })).toBeFocused();
    await confirm.press("Escape");
    await expect(confirm).not.toBeVisible();
    await expect(phone).toHaveValue(previous + " 9");
    await expect(page).toHaveURL((url) =>
      /^\/admin\/adresar\/\d+$/.test(url.pathname) && url.searchParams.get("returnTo") === fixtureReturnTo,
    );

    await back.click();
    await confirm.getByRole("button", { name: "Zahodiť zmeny a zavrieť" }).click();
    await page.waitForURL((url) =>
      url.pathname === "/admin/adresar"
      && url.searchParams.get("category") === "treneri"
      && url.searchParams.get("q") === "Directory Admin Editor Fixture",
    );
  });

  test("editor safely edits contacts/media, preserves SQL public facts and keeps trust separate from publication", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "Mutation flow runs once against the shared local fixture.");
    await page.goto("/admin/adresar?category=treneri&q=Directory+Admin+Editor+Fixture", { waitUntil: "load" });
    await waitForDirectoryTableLayout(page);
    // This is a mutation-contract test, not a navigation test. The list can
    // reflow when its responsive CSS arrives, shifting the link during click.
    // The dedicated navigation test above exercises the link itself; here we
    // verify the real href, then open that editor directly for deterministic
    // contact, media and D1 assertions.
    const editorLink = page.getByRole("link", { name: "Directory Admin Editor Fixture", exact: true });
    const editorHref = await editorLink.getAttribute("href");
    expectFilteredDirectoryEditorHref(editorHref);
    await page.goto(editorHref!, { waitUntil: "load" });
    await expect(page.getByRole("heading", { level: 1, name: "Upraviť profil" })).toBeVisible();
    // The server-rendered editor appears before its event handlers are hydrated.
    // Interact with the advanced drawer only after the client editor is ready.
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");

    await openDirectoryEditorSection(page, "Kontakty");
    await expect(page.getByLabel("Verejný telefón")).toBeVisible();
    await expect(page.getByLabel("Verejný telefón")).toHaveValue("+421 900 111 222");
    await expect(page.getByLabel("Verejný e-mail")).toHaveValue("public-fixture@example.invalid");
    // This field was retired from the editor. Legacy D1 data must remain intact.
    await expect(page.getByLabel("Interný e-mail")).toHaveCount(0);
    await openDirectoryEditorSection(page, "Médiá a dôvera");
    await expect(page.getByText("Trust stav: redakcia preverila základné údaje. Nie je to publication state.")).toBeVisible();
    await expect(page.getByText("Neznamená platené ani sponzorované umiestnenie.")).toBeVisible();

    const advanced = await openDirectoryAdvancedSettings(page);
    const drawer = page.getByRole("dialog", { name: "Pokročilé nastavenia" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel("Adresa profilu")).toHaveValue("directory-admin-editor-fixture");
    await page.keyboard.press("Escape");
    await expect(advanced).toBeFocused();

    await openDirectoryEditorSection(page, "Kontakty");
    await page.getByLabel("Verejný telefón").fill("+421 900 333 444");
    await page.getByLabel("Verejný e-mail").fill("updated-public@example.invalid");
    await page.getByLabel("Facebook").fill("https://facebook.com/updated-fixture");
    await openDirectoryEditorSection(page, "Médiá a dôvera");
    await expect(page.getByRole("button", { name: "Odstrániť fotku" })).toBeVisible();
    await page.getByRole("button", { name: "Odstrániť fotku" }).click();
    // Wait for React's committed image state before submitting the form:
    // saving in the same turn can serialize the previous image URL.
    await expect(page.getByRole("button", { name: "Odstrániť fotku" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Nahrať fotku", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Uložiť zmeny" }).click();
    await expect(page.locator("form.admin-directory-editor [data-admin-form-feedback]")).toContainText("Profil je publikovaný");

    const id = Number(page.url().match(/\/admin\/adresar\/(\d+)/)?.[1]);
    expect(Number.isSafeInteger(id)).toBeTruthy();
    const api = await page.request.get(`/api/admin/directory/${id}`);
    expect(api.ok()).toBeTruthy();
    const profile = (await api.json()).profile;
    expect(profile.status).toBe("published");
    expect(profile.verified).toBe(true);
    expect(profile.featured).toBe(true);
    expect(profile.imageUrl).toBeNull();
    expect(profile.importData["Telefón"]).toBe("+421 900 333 444");
    expect(profile.importData["E-mail"]).toBe("updated-public@example.invalid");
    expect(profile.internalEmail).toBe("internal-fixture@example.invalid");
    // Coverage is a trainer-owned SQL public fact and survives a contact/media save.
    expect(profile.importData["Pokrytie"]).toBe("Nitra a okolie");
    // Historical JSON-only breed/organization labels do not invent canonical relations.
    expect(profile.importData["Plemeno"]).toBeUndefined();
    expect(profile.importData["Organizácia"]).toBeUndefined();

    const publicResponse = await page.goto("/adresar/treneri/directory-admin-editor-fixture", { waitUntil: "domcontentloaded" });
    expect(publicResponse?.status()).toBe(200);
    const publicPhoneLinks = page.getByRole("link", { name: "+421 900 333 444", exact: true });
    // Profile UX intentionally exposes the number only once, in the contacts section.
    await expect(publicPhoneLinks).toHaveCount(1);
    await expect(publicPhoneLinks).toHaveAttribute("href", "tel:+421900333444");
    await expect(publicPhoneLinks).toBeVisible();
  });

  test("create flow validates current contract and produces a manageable draft", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "Mutation flow runs once against the shared local fixture.");
    await page.goto("/admin/adresar/novy");
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    // All Directory categories accept editorial phone/email/link text as-is.
    await page.getByLabel("Kategória").selectOption("salony-a-sluzby");

    await page.getByLabel("Názov profilu").fill("Directory Admin Created Fixture");
    await page.getByLabel("Krátky popis").fill("Testovací profil vytvorený cez nový directory admin flow.");
    await openDirectoryEditorSection(page, "Obsah");
    await page.getByLabel("Podrobný popis").fill("Toto je dostatočne dlhý deterministický popis používaný iba v lokálnom E2E teste administrácie.");
    await expect(page.getByLabel("Služby aj online")).toHaveCount(0);
    await openDirectoryEditorSection(page, "Kontakty");
    await page.getByLabel("Verejný telefón").fill("neplatny-telefon");
    await page.getByLabel("Verejný e-mail").fill("to nie je email");
    await page.getByLabel("Verejný web").fill("neúplný web");
    await page.getByLabel("Facebook").fill("môj facebook bez http");
    await page.getByLabel("Instagram").fill("instagram bez https");
    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    await page.waitForURL(/\/admin\/adresar\/\d+\?vytvorene=1/);
    const id = Number(page.url().match(/\/admin\/adresar\/(\d+)/)?.[1]);
    // A client-side URL transition is not proof the new (existing profile)
    // editor has mounted. Prevent re-POST from the still-mounted create form.
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute(
      "data-directory-profile-id", String(id),
    );
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    const api = await page.request.get(`/api/admin/directory/${id}`);
    expect(api.ok()).toBeTruthy();
    const savedProfile = (await api.json()).profile;
    expect(savedProfile.status).toBe("draft");
    expect(savedProfile.importData["Telefón"]).toBe("neplatny-telefon");
    expect(savedProfile.importData["E-mail"]).toBe("to nie je email");
    expect(savedProfile.websiteUrl).toBe("neúplný web");
    expect(savedProfile.importData["Facebook"]).toBe("môj facebook bez http");
    expect(savedProfile.importData["Instagram"]).toBe("instagram bez https");

    // The two former salon facets are canonical Services V3 service choices now.
    // They must not reappear as competing selects in the main Directory editor.
    await openDirectoryEditorSection(page, "Obsah");
    await expect(page.getByRole("combobox", { name: "Strihanie pazúrov" })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Trimovanie" })).toHaveCount(0);

    const catalog = page.getByRole("region", { name: "Services V3 — služby a vlastnosti na profile" });
    await expect(catalog).toBeVisible();
    await expect(catalog.getByText("Strihanie pazúrov", { exact: true })).toBeVisible();
    await expect(catalog.getByText("Trimovanie", { exact: true })).toBeVisible();

    // A new profile has no implicit YES/NO in either the canonical catalog
    // or the retired JSON keys. The selected catalog values are managed
    // independently by the dedicated, CAS-protected Services V3 editor.
    const catalogInitial = await page.request.get(`/api/admin/directory/${id}`);
    expect(catalogInitial.ok()).toBeTruthy();
    const catalogProfile = (await catalogInitial.json()).profile;
    expect(catalogProfile.importData["_psipedia_filter_v1_salony_a_sluzby_nail_trimming"]).toBeUndefined();
    expect(catalogProfile.importData["_psipedia_filter_v1_salony_a_sluzby_hand_stripping"]).toBeUndefined();

    // Regression: existing salon contacts must save literal "xxx", like Popis.
    await openDirectoryEditorSection(page, "Kontakty");
    for (const label of ["Verejný telefón", "Verejný e-mail", "Verejný web", "Facebook", "Instagram"]) {
      await page.getByLabel(label).fill("xxx");
    }
    const [contactSaveResponse] = await Promise.all([
      page.waitForResponse(response =>
        response.url().endsWith("/api/admin/directory/" + id) &&
        response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Uložiť koncept" }).click(),
    ]);
    expect(contactSaveResponse.status()).toBe(200);
    const contactPayload = contactSaveResponse.request().postDataJSON() as {
      breederEditedPaths?: string[];
      publicPhone?: string; publicEmail?: string; websiteUrl?: string;
      facebookUrl?: string; instagramUrl?: string;
    };
    for (const field of ["publicPhone", "publicEmail", "websiteUrl", "facebookUrl", "instagramUrl"] as const) {
      expect(contactPayload[field], field + " missing from save payload").toBe("xxx");
      expect(contactPayload.breederEditedPaths, field + " missing from changedPaths").toContain(field);
    }
    const contactSaved = (await contactSaveResponse.json()).profile;
    for (const property of ["Telefón", "E-mail", "Web", "Facebook", "Instagram"]) {
      expect(contactSaved.importData[property], property + " missing from save receipt").toBe("xxx");
    }
    expect(contactSaved.websiteUrl).toBe("xxx");
    const contactReadback = await page.request.get("/api/admin/directory/" + id);
    expect(contactReadback.ok()).toBeTruthy();
    const contactStored = (await contactReadback.json()).profile;
    for (const property of ["Telefón", "E-mail", "Web", "Facebook", "Instagram"]) {
      expect(contactStored.importData[property], property + " missing from D1 GET").toBe("xxx");
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    await openDirectoryEditorSection(page, "Kontakty");
    for (const label of ["Verejný telefón", "Verejný e-mail", "Verejný web", "Facebook", "Instagram"]) {
      await expect(page.getByLabel(label), label + " lost after refresh").toHaveValue("xxx");
    }

    // A repeated no-change save must preserve the canonical contacts. V4
    // does not use the removed legacy contact-repair opt-in flag.
    const [contactRetryResponse] = await Promise.all([
      page.waitForResponse(response =>
        response.url().endsWith("/api/admin/directory/" + id) &&
        response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Uložiť koncept" }).click(),
    ]);
    expect(contactRetryResponse.status()).toBe(200);
    const repeatContacts = (await contactRetryResponse.json()).profile;
    const repeatContactReadback = await page.request.get("/api/admin/directory/" + id);
    expect(repeatContactReadback.ok()).toBeTruthy();
    const repeatContactsStored = (await repeatContactReadback.json()).profile;
    for (const property of ["Telefón", "E-mail", "Web", "Facebook", "Instagram"]) {
      expect(repeatContacts.importData[property]).toBe("xxx");
      expect(repeatContactsStored.importData[property]).toBe("xxx");
    }

    // Events-style Admin save: edit Perex without touching Popis and demand
    // committed D1 state after a full page refresh, not an optimistic label.
    const initialDescription = savedProfile.description;
    const changedExcerpt = "Perex overený v D1 test444";
    await openDirectoryEditorSection(page, "Hlavné");
    await page.getByLabel("Krátky popis").fill(changedExcerpt);
    const [perexSaveResponse] = await Promise.all([
      page.waitForResponse(response =>
        response.url().endsWith(`/api/admin/directory/${id}`) &&
        response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Uložiť koncept" }).click(),
    ]);
    expect(perexSaveResponse.status()).toBe(200);
    const perexRequest = perexSaveResponse.request().postDataJSON() as {
      excerpt?: string; breederEditedPaths?: string[]; breederOriginalText?: { excerpt?: string };
    };
    // Diagnose the source of an unchanged D1 value: client payload vs server
    // field-preservation policy. Never accept an HTTP 200 with silent data loss.
    expect(perexRequest.excerpt, "React/editor submitted an outdated Perex").toBe(changedExcerpt);
    expect(perexRequest.breederOriginalText?.excerpt).toBe(savedProfile.excerpt);
    expect(perexRequest.breederEditedPaths, "New Perex missing in changedPaths").toContain("excerpt");
    const perexReceipt = (await perexSaveResponse.json()).profile;
    expect(perexReceipt.excerpt, "Server returned 200 without persisting the changed Perex").toBe(changedExcerpt);
    expect(perexReceipt.description).toBe(initialDescription);
    await expect(page.locator("form.admin-directory-editor").getByText("Koncept je bezpečne uložený.")).toBeVisible();
    const afterPerexResponse = await page.request.get(`/api/admin/directory/${id}`);
    expect(afterPerexResponse.ok()).toBeTruthy();
    const afterPerex = (await afterPerexResponse.json()).profile;
    expect(afterPerex.excerpt).toBe(changedExcerpt);
    expect(afterPerex.description).toBe(initialDescription);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    await expect(page.getByLabel("Krátky popis")).toHaveValue(changedExcerpt);
    await openDirectoryEditorSection(page, "Obsah");
    const changedDescription = "Nový podrobný opis\n\nDruhý odstavec bez normalizácie.";
    await page.getByLabel("Podrobný popis").fill(changedDescription);
    const [descriptionSaveResponse] = await Promise.all([
      page.waitForResponse(response =>
        response.url().endsWith(`/api/admin/directory/${id}`) &&
        response.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Uložiť koncept" }).click(),
    ]);
    expect(descriptionSaveResponse.status()).toBe(200);
    const descriptionReceipt = (await descriptionSaveResponse.json()).profile;
    expect(descriptionReceipt.excerpt).toBe(changedExcerpt);
    expect(descriptionReceipt.description).toBe(changedDescription);
    await expect(page.locator("form.admin-directory-editor").getByText("Koncept je bezpečne uložený.")).toBeVisible();
    const afterDescriptionResponse = await page.request.get(`/api/admin/directory/${id}`);
    expect(afterDescriptionResponse.ok()).toBeTruthy();
    const afterDescription = (await afterDescriptionResponse.json()).profile;
    expect(afterDescription.excerpt).toBe(changedExcerpt);
    expect(afterDescription.description).toBe(changedDescription);

    // APIRequestContext does not set browser Origin automatically; preserve strict CSRF provenance.
    const cleanup = await page.request.delete(`/api/admin/directory/${id}`, {
      headers: { Origin: new URL(page.url()).origin },
    });
    expect(cleanup.ok()).toBeTruthy();
  });

  test("Admin emergency filter remains editable independently of Services V3 and persists in a draft", async ({ page, baseURL }, testInfo) => {
    const host = new URL(baseURL ?? "http://localhost").hostname;
    test.skip(!["localhost", "127.0.0.1", "::1"].includes(host), "Isolated disposable fixtures only.");
    await page.goto("/admin/adresar/novy");
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    await page.getByLabel("Kategória").selectOption("veterinari");
    await page.getByLabel("Názov profilu").fill("Emergency Admin Facet Fixture " + testInfo.project.name);
    await page.getByLabel("Krátky popis").fill("Syntetický veterinárny profil pre izolovaný test.");
    await openDirectoryEditorSection(page, "Obsah");
    await page.getByLabel("Podrobný popis").fill("Lokálny test samostatného kategóriového filtra veterinárnej pohotovosti. Tento koncept nie je verejný.");
    const categoryFields = page.getByRole("region", { name: "Kategóriové filtre" });
    await expect(categoryFields.getByRole("combobox", { name: "Pohotovosť", exact: true })).toBeVisible();
    await expect(categoryFields.getByRole("combobox", { name: "Pohotovosť", exact: true })).toHaveValue("");
    await expect(categoryFields.getByRole("combobox", { name: "Návštevy doma", exact: true })).toHaveCount(0);
    await expect(categoryFields.locator("[data-emergency-filter-authority]")).toContainText("nemení historický text detailu ani vlastnosť Služby V3");

    // Create a private draft first. The real independent category write is
    // exercised on the existing editor below, not through an API mock.
    await page.getByRole("button", { name: "Uložiť koncept" }).click();
    await page.waitForURL(/\/admin\/adresar\/\d+\?vytvorene=1/);
    const id = Number(page.url().match(/\/admin\/adresar\/(\d+)/)?.[1]);
    expect(Number.isSafeInteger(id)).toBeTruthy();
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-directory-profile-id", String(id));
    await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
    const api = "/api/admin/directory/" + id;
    const origin = new URL(page.url()).origin;
    try {
      const initial = await page.request.get(api);
      expect(initial.ok()).toBeTruthy();
      const before = (await initial.json()).profile;
      expect(before.status).toBe("draft");
      expect(before.importData["_psipedia_filter_v1_veterinari_emergency"]).toBeUndefined();

      await openDirectoryEditorSection(page, "Obsah");
      await categoryFields.getByRole("combobox", { name: "Pohotovosť", exact: true }).selectOption("yes");
      await expect(categoryFields.getByRole("combobox", { name: "Pohotovosť", exact: true })).toHaveValue("yes");
      const [patchResponse] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith(api) &&
          response.request().method() === "PATCH" &&
          response.request().postDataJSON()?.action === "set-category-filters"),
        page.getByRole("button", { name: "Uložiť koncept" }).click(),
      ]);
      expect(patchResponse.status()).toBe(200);
      expect(patchResponse.request().postDataJSON().filterPatch.updates).toEqual({ "veterinari.emergency": "yes" });
      expect((await patchResponse.json()).profile.importData["_psipedia_filter_v1_veterinari_emergency"]).toBe("yes");
      await expect(page.locator("form.admin-directory-editor").getByText("Koncept je bezpečne uložený.")).toBeVisible();
      const readback = await page.request.get(api);
      expect(readback.ok()).toBeTruthy();
      const stored = (await readback.json()).profile;
      expect(stored.status).toBe("draft");
      expect(stored.importData["_psipedia_filter_v1_veterinari_emergency"]).toBe("yes");
      expect(stored.importData["Pohotovosť"]).toBe(before.importData["Pohotovosť"]);

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("form.admin-directory-editor")).toHaveAttribute("data-hydrated", "true");
      await openDirectoryEditorSection(page, "Obsah");
      await expect(categoryFields.getByRole("combobox", { name: "Pohotovosť", exact: true })).toHaveValue("yes");
    } finally {
      const cleanup = await page.request.delete(api, { headers: { Origin: origin } });
      expect(cleanup.ok()).toBeTruthy();
    }
  });

  test("keyboard, dialog focus, Axe and 390px overflow remain clean", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/adresar?category=veterinari&status=draft&q=E2E", { waitUntil: "load" });
    await waitForDirectoryTableLayout(page);

    const first = page.getByLabel("Vybrať profil E2E Veterina 059");
    // At 390px this row is below the fold. Scroll to the actual control
    // before asserting its hydrated state (the real mobile interaction).
    // Waiting on a distant SSR checkbox can outpace selective hydration.
    await first.scrollIntoViewIfNeeded();
    await expect(first).toBeEnabled({ timeout: 15_000 });
    await first.focus();
    await page.keyboard.press("Space");
    await expect(first).toBeChecked();
    await expect(page.getByText("Vybrané: 1")).toBeVisible();

    const listScan = await new AxeBuilder({ page }).include("main").analyze();
    expect(listScan.violations).toEqual([]);

    const overflow = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      filter: document.querySelector<HTMLElement>(".admin-directory-category-filter")!.scrollWidth
        - document.querySelector<HTMLElement>(".admin-directory-category-filter")!.clientWidth,
    }));
    expect(overflow.document).toBeLessThanOrEqual(1);
    expect(overflow.filter).toBeLessThanOrEqual(1);

    for (const control of [
      page.locator('input[name="q"]'),
      page.getByLabel("Kategória"),
      page.locator('select[name="status"]'),
      page.getByLabel("Kraj"),
      page.getByLabel("Okres"),
      page.locator('select[name="city"]'),
      page.getByLabel("Overenie"),
      page.getByLabel("Obrázok"),
      page.getByRole("button", { name: "Použiť filtre" }),
    ]) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    await page.goto("/admin/adresar?category=treneri&q=Directory+Admin+Editor+Fixture");
    await waitForDirectoryTableLayout(page);
    const profileLink = page.getByRole("link", { name: "Directory Admin Editor Fixture", exact: true });
    const editorHref = await profileLink.getAttribute("href");
    expectFilteredDirectoryEditorHref(editorHref);
    // The Vite-backed local E2E server can reload the list while the first
    // mobile click is in flight. Retry the real link click, not the assertion
    // or a direct page.goto(), so a genuinely broken editor link still fails.
    let openedEditor = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      await profileLink.click();
      try {
        await expect(page).toHaveURL((url) =>
          /^\/admin\/adresar\/\d+$/.test(url.pathname) && url.searchParams.get("returnTo") === fixtureReturnTo,
          { timeout: 2_000 },
        );
        openedEditor = true;
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        await page.waitForLoadState("load");
      }
    }
    expect(openedEditor).toBe(true);
    const editorOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(editorOverflow).toBeLessThanOrEqual(1);
    await openDirectoryAdvancedSettings(page);
    const drawerScan = await new AxeBuilder({ page }).include("dialog").analyze();
    expect(drawerScan.violations).toEqual([]);
  });
});
