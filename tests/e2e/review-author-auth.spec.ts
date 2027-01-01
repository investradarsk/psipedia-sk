import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TOKENS = {
  "desktop-chromium": "review-e2e-auth-token-desktop-000000000000000001",
  "mobile-chromium": "review-e2e-auth-token-mobile-0000000000000000002",
} as const;

const PROFILE = "/adresar/dalsie-sluzby/e2e-services-detail-minimum";
const RETURN_TO = PROFILE + "#recenzie";

async function installTurnstileMock(page: Page) {
  await page.addInitScript(() => {
    const mock = window as unknown as { turnstile: unknown; reviewWidgetRenders: number };
    mock.reviewWidgetRenders = 0;
    mock.turnstile = {
      render(_container: HTMLElement, options: Record<string, unknown>) {
        const attempt = ++mock.reviewWidgetRenders;
        const callback = options.callback as ((token: string) => void) | undefined;
        // Distinct tokens model the two forms under this regression. The
        // separately tested profile-review submission page retains its
        // existing constant fixture token when this suite navigates there.
        const token = options.action === "review_author_auth_request" || window.location.pathname.endsWith("/hodnotit")
          ? "review-e2e-turnstile-token-" + attempt
          : "review-e2e-turnstile-token";
        queueMicrotask(() => callback?.(token));
        return "review-e2e-widget-" + attempt;
      },
      remove() {},
    };
  });
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, label).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await installTurnstileMock(page);
});

test("new reviewer starts from profile, sees generic success, consumes magic link and returns to profile", async ({ page }, testInfo) => {
  const project = testInfo.project.name as keyof typeof TOKENS;
  const token = TOKENS[project];
  expect(token).toBeTruthy();

  await page.route("**/api/review-author/auth/request-link", async (route) => {
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({
        message: "Ak je možné pokračovať, poslali sme vám overovací odkaz e-mailom.",
      }),
    });
  });

  const profileResponse = await page.goto(PROFILE, { waitUntil: "domcontentloaded" });
  expect(profileResponse?.status()).toBe(200);
  const reviews = page.locator("#recenzie");
  await expect(reviews.getByText("Zatiaľ bez recenzií", { exact: true })).toBeVisible();
  const documentRequest = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/recenzia/napisat"
      && request.resourceType() === "document",
  );
  await reviews.getByRole("link", { name: "Napísať recenziu" }).click();
  expect((await documentRequest).method()).toBe("GET");

  await expect(page).toHaveURL(/\/recenzia\/prihlasenie\?returnTo=/);
  const authReturnTo = new URL(page.url()).searchParams.get("returnTo");
  expect(authReturnTo).toMatch(/^\/recenzia\/napisat\?resourceId=/);
  await expect(page.getByRole("heading", { level: 1, name: "Overenie e-mailu", exact: true })).toBeVisible();
  const submitButton = page.getByRole("button", { name: "Poslať overovací odkaz" });
  await expect(submitButton).toBeEnabled();

  const emailInput = page.getByLabel("E-mail");
  const email = project === "desktop-chromium" ? "new-desktop@example.sk" : "new-mobile@example.sk";
  await emailInput.fill(email);
  await expect(emailInput).toHaveValue(email);

  await submitButton.click();
  await expect(page.getByRole("status")).toContainText("Ak je možné pokračovať");

  await page.unroute("**/api/review-author/auth/request-link");
  await page.goto(
    "/recenzia/overenie#token=" + encodeURIComponent(token) +
    "&returnTo=" + encodeURIComponent(authReturnTo!),
  );
  await expect(page).toHaveURL(/\/recenzia\/napisat\?resourceId=/);
  await expect(page.getByRole("heading", { name: "Napísať recenziu", exact: true })).toBeVisible();

  await page.goto("/recenzia/prihlasenie?returnTo=" + encodeURIComponent(authReturnTo!));
  await expect(page.getByRole("heading", { name: "E-mail je overený" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pokračovať" })).toBeVisible();

  await page.goto(
    "/recenzia/overenie#token=" + encodeURIComponent(token) +
    "&returnTo=" + encodeURIComponent(authReturnTo!),
  );
  await expect(page.getByRole("heading", { name: "Odkaz sa nepodarilo overiť" })).toBeVisible();
  await expect(page.getByText(/už bol použitý|neplatný|expirovaný/)).toBeVisible();
});

for (const [label, token, expected] of [
  ["used", "review-e2e-auth-token-used-000000000000000000003", /už bol použitý|neplatný|expirovaný/],
  ["expired", "review-e2e-auth-token-expired-0000000000000000004", /už bol použitý|neplatný|expirovaný/],
  ["suspended", "review-e2e-auth-token-suspended-000000000000000005", /nemôže pokračovať/],
] as const) {
  test("unusable reviewer link fails safely: " + label, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "single project is enough for lifecycle error contract");
    await page.goto(
      "/recenzia/overenie#token=" + encodeURIComponent(token) +
      "&returnTo=" + encodeURIComponent(RETURN_TO),
    );
    await expect(page.getByRole("heading", { name: "Odkaz sa nepodarilo overiť" })).toBeVisible();
    await expect(page.getByText(expected)).toBeVisible();
    await expect(page.getByRole("link", { name: "Poslať nový odkaz" })).toBeVisible();
  });
}

test("external return URL is rejected and never becomes an open redirect", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "single project is enough for redirect security contract");
  const token = "review-e2e-auth-token-openredirect-0000000000000006";
  await page.goto(
    "/recenzia/overenie#token=" + encodeURIComponent(token) +
    "&returnTo=" + encodeURIComponent("https://evil.example/phish"),
  );
  await expect(page).toHaveURL(/\/$/);
  expect(new URL(page.url()).hostname).not.toBe("evil.example");
});

test("reviewer logout revokes session cookie independently of Partner auth", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "single project is enough for logout contract");
  const token = "review-e2e-auth-token-logout-00000000000000000007";

  await page.goto(
    "/recenzia/overenie#token=" + encodeURIComponent(token) +
    "&returnTo=" + encodeURIComponent(RETURN_TO),
  );
  await expect(page).toHaveURL(new RegExp(PROFILE));

  const result = await page.evaluate(async () => {
    const response = await fetch("/api/review-author/auth/logout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    return { ok: response.ok, body: await response.json() };
  });
  expect(result.ok).toBe(true);

  await page.goto("/recenzia/prihlasenie?returnTo=" + encodeURIComponent(RETURN_TO));
  await expect(page.getByRole("heading", { level: 1, name: "Overenie e-mailu", exact: true })).toBeVisible();
});

test("fresh anonymous reviewer login renders deterministically with and without returnTo", async ({ browser }, testInfo) => {
  const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";
  const validSubmissionReturnTo = "/recenzia/napisat?resourceId=e2e-review-auth-fresh";
  const paths = [
    "/recenzia/prihlasenie",
    "/recenzia/prihlasenie?returnTo=" + encodeURIComponent(validSubmissionReturnTo),
  ];

  for (const path of paths) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const context = await browser.newContext({
        baseURL,
        viewport: testInfo.project.name === "mobile-chromium"
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
      });
      const freshPage = await context.newPage();
      await installTurnstileMock(freshPage);

      const response = await freshPage.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.status(), `${path} attempt ${attempt + 1}`).toBe(200);
      await expect(freshPage.getByRole("heading", { level: 1, name: "Overenie e-mailu", exact: true })).toBeVisible();
      await expect(freshPage.getByLabel("E-mail")).toBeVisible();
      await expect(freshPage.locator("form.review-auth-form")).toBeVisible();
      await expect(freshPage.locator(".partner-turnstile")).toBeVisible();
      await expectNoHorizontalOverflow(freshPage, `${path} attempt ${attempt + 1}`);

      await context.close();
    }
  }
});

test("fresh RSC navigation to reviewer auth never produces a blank shell", async ({ browser }, testInfo) => {
  const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";
  const targetPath = "/recenzia/prihlasenie?returnTo=" + encodeURIComponent(
    "/recenzia/napisat?resourceId=e2e-review-auth-rsc",
  );

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const context = await browser.newContext({
      baseURL,
      viewport: testInfo.project.name === "mobile-chromium"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    });
    const freshPage = await context.newPage();
    await installTurnstileMock(freshPage);
    await freshPage.goto("/", { waitUntil: "domcontentloaded" });
    await freshPage.waitForFunction(() => (
      typeof (window as unknown as { __VINEXT_RSC_NAVIGATE__?: unknown }).__VINEXT_RSC_NAVIGATE__ === "function"
    ));

    const navigationResult = await freshPage.evaluate((target) => {
      const bridge = (window as unknown as {
        __VINEXT_RSC_NAVIGATE__?: (href: string) => Promise<void>;
      }).__VINEXT_RSC_NAVIGATE__;
      if (!bridge) return "missing";

      window.history.pushState({}, "", target);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return "started";
    }, targetPath);

    expect(navigationResult).toBe("started");
    await expect(freshPage).toHaveURL(new RegExp("/recenzia/prihlasenie\\?returnTo="));
    await expect(freshPage.getByRole("heading", { level: 1, name: "Overenie e-mailu", exact: true })).toBeVisible();
    await expect(freshPage.locator("form.review-auth-form")).toBeVisible();
    await expect(freshPage.getByLabel("E-mail")).toBeVisible();

    await context.close();
  }
});

test("reviewer auth is accessible and has no horizontal overflow at 390x844", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "390px mobile contract");
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto("/recenzia/prihlasenie?returnTo=" + encodeURIComponent(RETURN_TO), { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByRole("button", { name: "Poslať overovací odkaz" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "review author auth 390x844");

  const accessibility = await new AxeBuilder({ page })
    .include("main")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations, JSON.stringify(accessibility.violations, null, 2)).toEqual([]);
});

test("reviewer e-mail can be corrected after a consumed token without losing input", async ({ page, baseURL }, testInfo) => {
  test.skip(!["desktop-chromium", "mobile-chromium"].includes(testInfo.project.name), "local reviewer retry contract");
  expect(baseURL).toBe("http://localhost:5173");
  const requests: Array<{ email: string; turnstileToken: string }> = [];
  await page.route("**/api/review-author/auth/request-link", async (route) => {
    expect(new URL(route.request().url()).origin).toBe(baseURL);
    expect(route.request().method()).toBe("POST");
    const payload = route.request().postDataJSON() as { email: string; turnstileToken: string };
    requests.push(payload);
    const first = requests.length === 1;
    const reused = !first && requests[0].turnstileToken === payload.turnstileToken;
    await route.fulfill({
      status: first ? 503 : reused ? 400 : 202,
      contentType: "application/json",
      body: JSON.stringify(first || reused
        ? { error: first ? "Lokálny mock: dočasná chyba." : "Lokálny mock: použitý token." }
        : { message: "Lokálny mock: nový overovací odkaz." }),
    });
  });
  await page.goto("/recenzia/prihlasenie");
  const email = page.getByLabel("E-mail");
  const submit = page.getByRole("button", { name: "Poslať overovací odkaz" });
  await expect(submit).toBeEnabled();
  const renders = () => page.evaluate(() => (window as unknown as { reviewWidgetRenders: number }).reviewWidgetRenders);
  const initial = await renders();
  await email.fill("fixture-reviewer@example.invalid");
  expect(await renders()).toBe(initial);
  await submit.click();
  await expect(page.getByText("Lokálny mock: dočasná chyba.", { exact: true })).toBeVisible();
  await expect(email).toHaveValue("fixture-reviewer@example.invalid");
  await expect.poll(renders).toBe(initial + 1);
  await email.fill("fixture-reviewer-corrected@example.invalid");
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Lokálny mock: nový overovací odkaz.", { exact: true })).toBeVisible();
  await expect.poll(renders).toBe(initial + 2);
  expect(requests).toHaveLength(2);
  expect(requests[1].email).toBe("fixture-reviewer-corrected@example.invalid");
  expect(requests[1].turnstileToken).not.toBe(requests[0].turnstileToken);
});

test("e-shop stars survive failure and can be created then updated with fresh local tokens", async ({ page, context, baseURL }, testInfo) => {
  test.skip(!["desktop-chromium", "mobile-chromium"].includes(testInfo.project.name), "local e-shop retry contract");
  expect(baseURL).toBe("http://localhost:5173");
  await context.addCookies([{
    name: "__Host-psipedia_review_author_session",
    value: "reviews-2b-session-desktop-000000000000000001",
    url: "https://localhost:5173", httpOnly: true, secure: true, sameSite: "Strict",
  }]);
  const requests: Array<Record<string, unknown>> = [];
  await page.route("**/api/review-author/eshop-ratings", async (route) => {
    expect(new URL(route.request().url()).origin).toBe(baseURL);
    expect(route.request().method()).toBe("POST");
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    const reused = requests.some(item => item.turnstileToken === payload.turnstileToken);
    requests.push(payload);
    const attempt = requests.length;
    await route.fulfill({
      status: attempt === 1 ? 503 : reused ? 400 : attempt === 2 ? 201 : 200,
      contentType: "application/json",
      body: JSON.stringify(attempt === 1 || reused
        ? { error: attempt === 1 ? "Lokálny mock: hodnotenie dočasne nedostupné." : "Lokálny mock: použitý token." }
        : { success: true, created: attempt === 2, message: attempt === 2 ? "Lokálny mock: hodnotenie uložené." : "Lokálny mock: hodnotenie aktualizované." }),
    });
  });
  const result = await page.goto("/recenzie/eshopy/spokojny-pes/hodnotit");
  expect(result?.status()).toBe(200);
  const submit = page.getByRole("button", { name: "Odoslať hodnotenie" });
  await expect(submit).toBeVisible();
  const renders = () => page.evaluate(() => (window as unknown as { reviewWidgetRenders: number }).reviewWidgetRenders);
  await expect.poll(renders).toBeGreaterThan(0);
  const initial = await renders();
  for (const field of ["delivery", "communication", "assortment", "price", "overall"]) {
    await page.locator('input[name="eshop-' + field + '"][value="4"]').locator("xpath=..").click();
  }
  expect(await renders()).toBe(initial);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Lokálny mock: hodnotenie dočasne nedostupné.", { exact: true })).toBeVisible();
  await expect.poll(renders).toBe(initial + 1);
  for (const field of ["delivery", "communication", "assortment", "price", "overall"]) {
    await expect(page.locator('input[name="eshop-' + field + '"][value="4"]')).toBeChecked();
  }
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Lokálny mock: hodnotenie uložené.", { exact: true })).toBeVisible();
  await expect.poll(renders).toBe(initial + 2);
  const update = page.getByRole("button", { name: "Aktualizovať hodnotenie" });
  await expect(update).toBeEnabled();
  await page.locator('input[name="eshop-overall"][value="5"]').locator("xpath=..").click();
  await update.click();
  await expect(page.getByText("Lokálny mock: hodnotenie aktualizované.", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(new Set(requests.map(item => item.turnstileToken)).size).toBe(3);
  expect(requests.map(item => item.overall)).toEqual([4, 4, 5]);
});
