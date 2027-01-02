import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const cases = [
  {
    type: "LOST",
    listPath: "/pomoc-psom/stratene-psy",
    detailPath: "/pomoc-psom/stratene-psy/strateny-e2e-rex-nitra",
    heading: "Stratené psy",
    detailHeading: "Hľadá sa Rex – Nitra",
  },
  {
    type: "FOUND",
    listPath: "/pomoc-psom/najdene-psy",
    detailPath: "/pomoc-psom/najdene-psy/najdeny-e2e-pes-nitra",
    heading: "Nájdené psy",
    detailHeading: "Nájdený pes – Nitra",
  },
] as const;

const privateValues = [
  "+421900000001",
  "+421900000002",
  "lost-e2e@example.invalid",
  "found-e2e@example.invalid",
  "e2e-admin@example.invalid",
  "Presná testovacia lokalita iba pre admina",
  "Neverejná E2E poznámka.",
];

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function expectNoAxeViolations(page: Page) {
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([]);
}

async function expectPrivateValuesHidden(page: Page) {
  const body = page.locator("body");
  for (const value of privateValues) await expect(body).not.toContainText(value);
}

function screenshotMode(projectName: string) {
  return projectName.includes("mobile") ? "mobile" : "desktop";
}


test("help overview shows one status badge on each lost or found dog card", async ({ page }, testInfo) => {
  const response = await page.goto("/pomoc-psom", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const section = page.locator('[data-help-overview-section="stratene-a-najdene"]');
  for (const entry of cases) {
    const card = section.locator("[data-help-overview-card]").filter({
      has: page.locator(`a[href="${entry.detailPath}"]`),
    });
    const label = entry.type === "LOST" ? /^stratený$/i : /^nájdený$/i;
    await expect(card).toHaveCount(1);
    await expect(card.getByText(label)).toHaveCount(1);
    await expect(card.getByText(label)).toBeVisible();
    await expect(card.getByRole("link", { name: "Zobraziť detail" })).toHaveAttribute("href", entry.detailPath);
  }
  await expectNoHorizontalOverflow(page);
  await section.screenshot({
    path: `.e2e-artifacts/lost-found/${screenshotMode(testInfo.project.name)}-help-overview.png`,
    animations: "disabled",
  });
});

for (const entry of cases) {
  test(`${entry.listPath}: renders active listing, filters, canonical and accessibility`, async ({
    page,
  }, testInfo) => {
    const response = await page.goto(entry.listPath, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: entry.heading })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://psipedia.sk${entry.listPath}`,
    );
    // Filters are intentionally collapsed on mobile, matching adoption.
    // Open the canonical disclosure before asserting the field accessibility.
    const filterToggle = page.getByRole("button", { name: /Filtrovať hlásenia/ });
    if (await filterToggle.isVisible()) {
      // Hydration enables the button only when its click handler is attached.
      await expect(filterToggle).toBeEnabled();
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
      await filterToggle.click();
      await expect(filterToggle).toHaveAttribute("aria-expanded", "true");
    }
    await expect(page.locator('form[aria-label^="Filtrovať"]')).toBeVisible();
    await expect(page.getByLabel("Kraj")).toBeVisible();
    await expect(page.getByLabel("Okres alebo lokalita")).toBeVisible();
    await expect(page.getByLabel("Pohlavie")).toBeVisible();
    await expect(page.getByLabel("Veľkosť")).toBeVisible();
    await expect(page.getByLabel("Plemeno")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Zobraziť hlásenie", exact: true }).first(),
    ).toBeVisible();
    const kind = entry.type === "LOST" ? "strateného" : "nájdeného";
    await expect(page.getByRole("link", { name: `Nahlásiť ${kind} psa` })).toHaveAttribute(
      "href",
      `/partner/koncepty/novy/${entry.type === "LOST" ? "strateny" : "najdeny"}`,
    );
    await expectPrivateValuesHidden(page);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);

    if (entry.type === "LOST") {
      await page.screenshot({
        path: `.e2e-artifacts/lost-found/${screenshotMode(testInfo.project.name)}-listing.png`,
        fullPage: true,
      });
    }
  });

  test(`${entry.listPath}: location tolerates Slovak accents and public searches use literal wildcards`, async ({ page }) => {
    const response = await page.goto(`${entry.listPath}?locality=N%C3%8DTRA`, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("[data-dog-report-card]").filter({
      has: page.locator(`a[href="${entry.detailPath}"]`),
    })).toHaveCount(1);
    await expect(page.getByText("Stav psa sa od zverejnenia mohol zmeniť", { exact: false })).toBeVisible();
    await expect(page.locator("#lost-found-results")).toContainText(/otvoren(?:é|ých) hlásen/);
    for (const param of ["q", "locality"]) {
      await page.goto(`${entry.listPath}?${param}=%25%25%25`, { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-dog-report-card]")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Momentálne nemáme publikovaný prípad pre tieto filtre." })).toBeVisible();
    }
  });

  test(`${entry.listPath}: redirects stale pages while keeping the selected region`, async ({
    page,
  }) => {
    await page.goto(`${entry.listPath}?region=Nitriansky%20kraj&page=99`);
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === entry.listPath &&
        url.searchParams.get("region") === "Nitriansky kraj" &&
        !url.searchParams.has("page") &&
        url.hash === "#lost-found-results",
    );
    await expect(page.locator("[data-dog-report-card]").first()).toBeVisible();
  });

  test(`${entry.detailPath}: renders public detail without private PII and passes accessibility`, async ({
    page,
  }, testInfo) => {
    const response = await page.goto(entry.detailPath, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: entry.detailHeading })).toBeVisible();
    await expect(page).toHaveTitle(`${entry.detailHeading} | Psipedia.sk`);
    const publicContact = page.locator("#lost-found-public-contact");
    await expect(publicContact).toContainText("Kontakt sprostredkuje Psipedia.");
    await expect(publicContact).not.toContainText("Priamy verejný kontakt zatiaľ nie je uvedený.");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://psipedia.sk${entry.detailPath}`,
    );
    await expect(
      page.getByText(entry.type === "LOST" ? "STRATENÝ PES" : "NÁJDENÝ PES", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Aktívne", { exact: true })).toBeVisible();
    if (entry.type === "LOST")
      await expect(page.getByText(/^(Posledné videnie|Dátum straty)$/)).toBeVisible();
    const recordId = entry.type === "LOST" ? 910001 : 910002;
    await expect(
      page.getByRole("link", { name: "Spravujete toto hlásenie? Požiadať o správu" }),
    ).toHaveAttribute("href", `/partner/prevziat-profil/LOST_FOUND_DOG/${recordId}`);
    await expectPrivateValuesHidden(page);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);

    if (entry.type === "LOST") {
      await page.screenshot({
        path: `.e2e-artifacts/lost-found/${screenshotMode(testInfo.project.name)}-detail.png`,
        fullPage: true,
      });
    }
  });
}

test("admin lost-found dashboard is protected by the existing admin layer, paginated and accessible when empty", async ({
  page,
}) => {
  const response = await page.goto("/admin/stratene-najdene?q=__e2e_no_match__", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: "Stratené a nájdené psy" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Čakajúce/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Aktívne/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Vyriešené/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Expirované/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Zamietnuté/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Zoznam hlásení" })).toHaveAttribute(
    "tabindex",
    "0",
  );
  const table = page.getByRole("table", { includeHidden: true });
  await expect(table).toHaveCount(1);
  // Empty responsive tables have no visible rows or header on mobile.
  // Their accessible empty state is rendered independently of the table.
  if (page.viewportSize()!.width <= 700) {
    await expect(table).toBeHidden();
  } else {
    await expect(table).toBeVisible();
  }
  await expect(page.getByText("Žiadne hlásenia pre zvolené filtre.")).toBeVisible();
  // The shared record table intentionally omits <thead> in compact mobile
  // mode; desktop retains the accessible actions column header.
  const actionsHeading = page.getByRole("columnheader", { name: "Akcie" });
  if (page.viewportSize()!.width <= 760) {
    await expect(actionsHeading).toHaveCount(0);
  } else {
    await expect(actionsHeading).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page);
});

for (const width of [1440, 390, 320]) {
  test(`Lost/Found editor keeps case details and private contacts while switching 7 panels at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/admin/stratene-najdene/novy", {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status()).toBe(200);
    const form = page.locator("form[data-admin-lost-found-editor]");
    await expect(form).toHaveAttribute("data-hydrated", "true");
    const nav = form.getByRole("navigation", {
      name: "Sekcie editora stratených a nájdených psov",
    });
    await expect(nav.locator("option")).toHaveCount(7);
    const selectPanel = async (id: string, label: string) => {
      const select = nav.getByRole("combobox");
      if (await select.isVisible()) await select.selectOption(id);
      else await nav.getByRole("button", { name: label, exact: true }).click();
      await expect(form.locator("#" + id)).toBeVisible();
      await expect(form.locator("#" + id)).toBeFocused();
    };
    const writes: string[] = [];
    page.on("request", (request) => {
      if (
        ["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
        request.url().includes("/api/admin/lost-found")
      )
        writes.push(request.url());
    });
    await form.getByLabel("Slug", { exact: true }).fill("testovaci-pes-bez-ulozenia");
    await selectPanel("lost-found-dog", "Pes a plemeno");
    await form.getByLabel("Meno, ak je známe").fill("Rex");
    await selectPanel("lost-found-description", "Popis a identifikácia");
    await expect(form.getByRole("textbox", { name: "Hlavný popis" })).toBeVisible();
    await selectPanel("lost-found-location", "Dátum a bezpečná lokalita");
    await form.getByLabel("Obec / mesto").fill("Nitra");
    await selectPanel("lost-found-contacts", "Kontakt a súkromie");
    await form.getByLabel("Kontaktná osoba — iba admin").fill("Testovací kontakt");
    await form.getByLabel("E-mail — iba admin").fill("kontakt@example.invalid");
    await selectPanel("lost-found-media", "Fotografie a galéria");
    await expect(form.getByRole("heading", { name: "06. Fotografie a galéria" })).toBeVisible();
    await expect(
      form.getByRole("button", { name: /^(Nahrať hlavnú fotografiu|Vybrať inú fotografiu)$/ }),
    ).toBeVisible();
    await selectPanel("lost-found-moderation", "Životnosť a moderácia");
    await expect(form.getByRole("heading", { name: /07\. Životnosť/ })).toBeVisible();
    await selectPanel("lost-found-contacts", "Kontakt a súkromie");
    await expect(form.getByLabel("E-mail — iba admin")).toHaveValue("kontakt@example.invalid");
    await selectPanel("lost-found-location", "Dátum a bezpečná lokalita");
    await expect(form.getByLabel("Obec / mesto")).toHaveValue("Nitra");
    await selectPanel("lost-found-dog", "Pes a plemeno");
    await expect(form.getByLabel("Meno, ak je známe")).toHaveValue("Rex");
    await selectPanel("lost-found-basics", "Typ a stav prípadu");
    await expect(form.getByLabel("Slug", { exact: true })).toHaveValue(
      "testovaci-pes-bez-ulozenia",
    );
    expect(writes).toEqual([]);
    await expectNoHorizontalOverflow(page);
  });
}

test("moderation duplicate action refuses to discard unrelated unsaved fields", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.includes("mobile"),
    "Covered once on desktop; mobile panel preservation has separate coverage.",
  );
  const response = await page.goto("/admin/stratene-najdene/910001", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  const form = page.locator("form[data-admin-lost-found-editor]");
  await expect(form).toHaveAttribute("data-hydrated", "true");
  const nav = form.getByRole("navigation", { name: "Sekcie editora stratených a nájdených psov" });

  await nav.getByRole("button", { name: "Pes a plemeno" }).click();
  await form.getByLabel("Meno, ak je známe").fill("Rozpracované meno – nesmie sa stratiť");
  await nav.getByRole("button", { name: "Životnosť a moderácia" }).click();
  await form.getByLabel("Kanonické hlásenie ID").fill("910002");

  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/api/admin/lost-found/910001/duplicate")
    )
      writes.push(request.url());
  });
  await form.getByRole("button", { name: "Označiť ako duplicitu" }).click();
  await expect(form).toContainText("Najprv ulož ostatné úpravy hlásenia");
  expect(writes).toEqual([]);

  await nav.getByRole("button", { name: "Pes a plemeno" }).click();
  await expect(form.getByLabel("Meno, ak je známe")).toHaveValue(
    "Rozpracované meno – nesmie sa stratiť",
  );
  await nav.getByRole("button", { name: "Životnosť a moderácia" }).click();
  await expect(form.getByLabel("Kanonické hlásenie ID")).toHaveValue("910002");
});

test("authorized admin detail receives private contact fields from the private table", async ({
  page,
}) => {
  const response = await page.goto("/admin/stratene-najdene/910001", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  await expect(page.locator("#lf-field-e-mail-iba-admin")).toHaveValue("lost-e2e@example.invalid");
  const inputValues = await page
    .locator("input")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(inputValues).toContain("+421900000001");
});

test("authenticated admin LOST/FOUND mutation contract covers create, edit, lifecycle, duplicate and archive", async ({
  page,
  baseURL,
}, testInfo) => {
  test.skip(
    testInfo.project.name.includes("mobile"),
    "Mutation contract runs once on desktop; mobile coverage remains read-only for overflow/accessibility.",
  );

  if (!baseURL) throw new Error("Missing local E2E base URL");
  const origin = new URL(baseURL).origin;
  const sameOriginHeaders = { Origin: origin, "Sec-Fetch-Site": "same-origin" };
  const unique = `${Date.now()}-${testInfo.retry}`;
  const contactEmail = `lost-found-runtime-${unique}@example.invalid`;
  const basePayload = {
    type: "FOUND",
    slug: `najdeny-runtime-contract-${unique}`,
    dogName: "Runtime Contract",
    sex: "UNKNOWN",
    breedId: null,
    breed: "",
    breedUnknown: true,
    color: "čierna",
    approximateAge: "neznámy",
    size: "MEDIUM",
    description: "Testovacie hlásenie pre overenie LOST/FOUND runtime kontraktu.",
    distinguishingMarks: "",
    collarDescription: "",
    chipped: "UNKNOWN",
    mainImage: null,
    mainImageKey: null,
    gallery: [],
    eventDate: "2026-09-18",
    lastSeenDateTime: null,
    region: "Nitriansky kraj",
    district: "Nitra",
    city: "Nitra",
    locationDescription: "Izolovaná lokálna CI fixture.",
    publicLatitude: null,
    publicLongitude: null,
    publicLocationPrecision: "MUNICIPALITY",
    contactName: "Runtime Contract CI",
    contactPhone: "+421900000099",
    contactEmail,
    publicContactNote: "Kontakt sprostredkuje administrácia.",
    source: "EDITORIAL",
    sourceUrl: null,
    expiresAt: null,
    internalNote: "Neverejná runtime contract poznámka.",
  };

  const createResponse = await page.request.post("/api/admin/lost-found", {
    data: { ...basePayload, status: "DRAFT" },
  });
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()) as {
    report: { id: number; status: string; contactEmail: string | null; updatedAt: string };
  };
  expect(created.report.status).toBe("DRAFT");
  expect(created.report.contactEmail).toBe(contactEmail);
  const reportId = created.report.id;

  let revision = created.report.updatedAt;
  // Strict provenance must reject unauthenticated-origin mutations without
  // changing the report. The test client then sends the same origin as a browser.
  const missingOrigin = await page.request.put(`/api/admin/lost-found/${reportId}`, {
    data: { ...basePayload, status: "PENDING", expectedUpdatedAt: revision },
  });
  expect(missingOrigin.status()).toBe(403);
  const foreignOrigin = await page.request.put(`/api/admin/lost-found/${reportId}`, {
    headers: { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "cross-site" },
    data: { ...basePayload, status: "PENDING", expectedUpdatedAt: revision },
  });
  expect(foreignOrigin.status()).toBe(403);

  const put = async (payload: Record<string, unknown>) => {
    const response = await page.request.put(`/api/admin/lost-found/${reportId}`, {
      headers: sameOriginHeaders,
      data: { ...basePayload, ...payload, expectedUpdatedAt: revision },
    });
    if (response.ok()) {
      const body = (await response.json()) as { report: { updatedAt: string } };
      expect(body.report.updatedAt).toBeTruthy();
      revision = body.report.updatedAt;
    }
    return response;
  };

  const pendingResponse = await put({ status: "PENDING" });
  expect(pendingResponse.status()).toBe(200);
  const pending = (await pendingResponse.json()) as { report: { status: string } };
  expect(pending.report.status).toBe("PENDING");

  const invalidResponse = await put({ status: "RESOLVED" });
  expect(invalidResponse.status()).toBe(400);
  const invalid = (await invalidResponse.json()) as { error?: string };
  expect(invalid.error).toContain("Nepovolený prechod stavu PENDING -> RESOLVED");

  const activeResponse = await put({ status: "ACTIVE" });
  expect(activeResponse.status()).toBe(200);
  const active = (await activeResponse.json()) as {
    report: { status: string; publishedAt: string | null; expiresAt: string | null };
  };
  expect(active.report.status).toBe("ACTIVE");
  expect(active.report.publishedAt).toBeTruthy();
  expect(active.report.expiresAt).toBeTruthy();

  const editedResponse = await put({ status: "ACTIVE", dogName: "Runtime Contract Edited" });
  expect(editedResponse.status()).toBe(200);
  const edited = (await editedResponse.json()) as {
    report: { status: string; dogName: string; contactEmail: string | null };
  };
  expect(edited.report.status).toBe("ACTIVE");
  expect(edited.report.dogName).toBe("Runtime Contract Edited");
  expect(edited.report.contactEmail).toBe(contactEmail);

  const resolvedResponse = await put({ status: "RESOLVED", dogName: "Runtime Contract Edited" });
  expect(resolvedResponse.status()).toBe(200);
  const resolved = (await resolvedResponse.json()) as {
    report: { status: string; resolvedAt: string | null };
  };
  expect(resolved.report.status).toBe("RESOLVED");
  expect(resolved.report.resolvedAt).toBeTruthy();

  const archivedResponse = await put({ status: "ARCHIVED", dogName: "Runtime Contract Edited" });
  expect(archivedResponse.status()).toBe(200);
  const archived = (await archivedResponse.json()) as {
    report: { status: string; archivedAt: string | null };
  };
  expect(archived.report.status).toBe("ARCHIVED");
  expect(archived.report.archivedAt).toBeTruthy();

  const canonicalCreate = await page.request.post("/api/admin/lost-found", {
    data: {
      ...basePayload,
      slug: `najdeny-runtime-canonical-${unique}`,
      dogName: "Runtime Canonical",
      contactEmail: `canonical-${unique}@example.invalid`,
      status: "DRAFT",
    },
  });
  expect(canonicalCreate.status()).toBe(201);
  const canonical = (await canonicalCreate.json()) as { report: { id: number } };

  const duplicateCreate = await page.request.post("/api/admin/lost-found", {
    data: {
      ...basePayload,
      slug: `najdeny-runtime-duplicate-${unique}`,
      dogName: "Runtime Duplicate",
      contactEmail: `duplicate-${unique}@example.invalid`,
      status: "DRAFT",
    },
  });
  expect(duplicateCreate.status()).toBe(201);
  const duplicate = (await duplicateCreate.json()) as { report: { id: number } };

  const duplicateResponse = await page.request.post(
    `/api/admin/lost-found/${duplicate.report.id}/duplicate`,
    {
      data: {
        duplicateOfId: canonical.report.id,
        duplicateReason: "CI regression duplicate",
      },
    },
  );
  expect(duplicateResponse.status()).toBe(200);
  const duplicateResult = (await duplicateResponse.json()) as {
    report: {
      status: string;
      duplicateOfId: number | null;
      duplicateReason: string;
      archivedAt: string | null;
    };
  };
  expect(duplicateResult.report.status).toBe("ARCHIVED");
  expect(duplicateResult.report.duplicateOfId).toBe(canonical.report.id);
  expect(duplicateResult.report.duplicateReason).toBe("CI regression duplicate");
  expect(duplicateResult.report.archivedAt).toBeTruthy();
});

test("old anonymous report page redirects to Partner login with report kind preserved", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name.includes("mobile"))
    await page.setViewportSize({ width: 390, height: 844 });
  for (const kind of ["LOST", "FOUND"]) {
    await page.goto("/pomoc-psom/stratene-a-najdene/nahlasit?druh=" + kind, {
      waitUntil: "domcontentloaded",
    });
    const url = new URL(page.url());
    expect(url.pathname).toBe("/partner/prihlasenie");
    expect(url.searchParams.get("returnTo")).toBe(
      kind === "LOST" ? "/partner/koncepty/novy/strateny" : "/partner/koncepty/novy/najdeny",
    );
    await expect(page.getByRole("heading", { name: "Prihlásenie do Partner účtu" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await expectNoAxeViolations(page);
});

test("retired anonymous POST never creates reports; historic Admin rows remain unaffected", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.includes("mobile"),
    "Retired endpoint regression runs once on desktop.",
  );
  const unique = "No anonymous write " + Date.now();
  const payloads: Record<string, string>[] = [
    { type: "FOUND", dogName: unique, contactEmail: "test@example.invalid" },
    { website: "https://spam.invalid", dogName: unique },
  ];
  for (const multipart of payloads) {
    const response = await page.request.post("/api/lost-found/submissions", {
      headers: { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" },
      multipart,
    });
    expect(response.status()).toBe(410);
    const result = (await response.json()) as {
      code?: string;
      partnerUrl?: string;
      error?: string;
    };
    expect(result.code).toBe("PARTNER_ACCOUNT_REQUIRED");
    expect(result.partnerUrl).toBe("/partner/koncepty/novy/nahlasit");
    expect(JSON.stringify(result)).not.toMatch(/SQL|D1|stack|PENDING/i);
  }
  await page.goto("/admin/stratene-najdene?q=" + encodeURIComponent(unique), {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("tr").filter({ hasText: unique })).toHaveCount(0);
});

test("protected Lost/Found draft shows the actual deletion error inside its confirmation dialog", async ({
  page,
  baseURL,
}, testInfo) => {
  const localUrl = baseURL ? new URL(baseURL) : null;
  test.skip(!localUrl || !["localhost", "127.0.0.1", "[::1]"].includes(localUrl.hostname), "Only isolated local D1 fixtures");
  const unique = `${testInfo.project.name}-${Date.now()}-${testInfo.retry}`;
  const create = await page.request.post("/api/admin/lost-found", {
    data: {
      type: "FOUND",
      status: "DRAFT",
      slug: `najdeny-e2e-dialog-${unique}`,
      dogName: `E2E dialog ${unique}`,
      contactEmail: `draft-${unique}@example.invalid`,
      source: "EDITORIAL",
    },
  });
  expect(create.status()).toBe(201);
  const { report } = (await create.json()) as { report: { id: number; status: string } };
  expect(report.status).toBe("DRAFT");
  const reportPath = `/admin/stratene-najdene/${report.id}`;
  const response = await page.goto(reportPath, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.locator("form[data-admin-lost-found-editor]")).toHaveAttribute("data-hydrated", "true");
  const guard = page.locator("[data-canonical-draft-delete]");
  const opener = guard.getByRole("button", { name: "Vymazať koncept", exact: true });
  const modal = page.getByRole("dialog", { name: "Naozaj chcete tento koncept úplne vymazať?" });

  await opener.click();
  const confirm = modal.getByRole("button", { name: "Vymazať koncept", exact: true });
  const error = modal.getByRole("alert");
  await expect(modal).toBeVisible();
  const rejected = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/admin/canonical-drafts/LOST_FOUND/${report.id}` &&
    response.request().method() === "DELETE",
  );
  await confirm.click();
  const denial = await rejected;
  const { error: serverMessage } = (await denial.json()) as { error: string };
  expect(denial.status()).toBe(409);
  expect(serverMessage).toContain("Koncept má naviazané používateľské údaje");
  await expect(modal).toBeVisible();
  await expect(error).toBeVisible();
  await expect(error).toHaveText(serverMessage);
  await expect(confirm).toBeEnabled();

  const cancel = modal.getByRole("button", { name: "Zrušiť", exact: true });
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(modal).toBeHidden();
  await expect(guard.getByText(serverMessage, { exact: true })).toBeHidden();
  await opener.click();
  await expect(modal).toBeVisible();
  await expect(error).toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(opener).toBeFocused();
  expect(new URL(page.url()).pathname).toBe(reportPath);
});
