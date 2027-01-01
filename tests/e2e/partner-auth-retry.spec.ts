import { expect, test, type Page } from "@playwright/test";

// Tests execute only on the disposable local Worker with synthetic values and
// fully mocked auth, never request an actual login, reset or e-mail.
type SecurityMock = { turnstile: unknown; authMockRenderCount: number; authMockComplete?: () => void };
async function installMock(page: Page) {
  await page.addInitScript(() => {
    const mock = window as unknown as SecurityMock;
    mock.authMockRenderCount = 0;
    mock.turnstile = {
      render(_container: HTMLElement, options: Record<string, unknown>) {
        const attempt = ++mock.authMockRenderCount;
        const callback = options.callback as (token: string) => void;
        mock.authMockComplete = () => callback("local-partner-auth-mock-" + attempt);
        return "mock-widget-" + attempt;
      },
      remove() {},
    };
  });
}
const widgetCount = (page: Page) => page.evaluate(() => (window as unknown as SecurityMock).authMockRenderCount);
async function completeLocalMock(page: Page) {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as SecurityMock).authMockComplete)).toBe("function");
  await page.evaluate(() => (window as unknown as SecurityMock).authMockComplete?.());
}
const formCases = [
  { title: "password login", path: "/partner/prihlasenie", api: "/api/partner/auth/password/login", button: "Prihlásiť sa", password: true, register: false, magic: false },
  { title: "password registration", path: "/partner/registracia", api: "/api/partner/auth/password/register", button: "Vytvoriť Partner účet", password: true, register: true, magic: false },
  { title: "magic link", path: "/partner/prihlasenie", api: "/api/partner/auth/request-link", button: "Poslať prihlasovací odkaz", password: false, register: false, magic: true },
  { title: "forgotten password", path: "/partner/zabudnute-heslo", api: "/api/partner/auth/password/forgot", button: "Poslať odkaz na obnovenie hesla", password: false, register: false, magic: false },
] as const;
for (const formCase of formCases) {
  test(formCase.title + " requires fresh mock verification on retry", async ({ page, baseURL }, testInfo) => {
    test.skip(!["desktop-chromium", "mobile-chromium"].includes(testInfo.project.name), "local desktop/mobile contract");
    expect(baseURL).toBe("http://localhost:5173");
    await installMock(page);
    const received: Array<{ token: string; email: string; password?: string }> = [];
    await page.route("**/api/partner/auth/**", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== baseURL || url.pathname !== formCase.api || route.request().method() !== "POST") {
        await route.abort();
        return;
      }
      const payload = route.request().postDataJSON() as { turnstileToken: string; email: string; password?: string };
      received.push({ token: payload.turnstileToken, email: payload.email, password: payload.password });
      const first = received.length === 1;
      const reused = !first && received[0].token === payload.turnstileToken;
      const status = first ? (formCase.title === "password login" ? 401 : 400) : reused ? 400 : 200;
      await route.fulfill({
        status, contentType: "application/json",
        body: JSON.stringify(status === 200
          ? { message: "Izolovaný test: nový token prijatý.", onboardingComplete: true }
          : { error: first ? "Izolovaný test: opravte údaje." : "Izolovaný test: použitý token." }),
      });
    });
    if (formCase.title === "password login") {
      // A successful mock navigates to this mock page, not a real account.
      await page.route(/http:\/\/localhost:5173\/partner$/, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><meta charset=\"UTF-8\"><h1>Lokálny mock úspešného prihlásenia</h1>" }));
    }
    await page.goto(formCase.path);
    const initialSubmit = page.getByRole("button", { name: formCase.magic ? "Prihlásiť sa" : formCase.button, exact: true });
    await expect(initialSubmit).toBeDisabled();
    await expect.poll(() => widgetCount(page)).toBeGreaterThan(0);
    if (formCase.magic) {
      const initialCount = await widgetCount(page);
      await page.getByRole("button", { name: "E-mailový odkaz" }).click();
      await expect.poll(() => widgetCount(page)).toBeGreaterThan(initialCount);
    }
    const email = page.getByLabel("E-mail", { exact: true });
    const password = page.getByLabel("Heslo", { exact: true });
    await email.fill("fixture-auth@example.invalid");
    if (formCase.password) {
      await password.fill("FixtureOriginal123");
      if (formCase.register) await page.getByLabel("Potvrdenie hesla", { exact: true }).fill("FixtureOriginal123");
    }
    await completeLocalMock(page);
    const submit = page.getByRole("button", { name: formCase.button, exact: true });
    await expect(submit).toBeEnabled();
    const before = await widgetCount(page);
    await submit.click();
    await expect(page.getByText("Izolovaný test: opravte údaje.", { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect.poll(() => widgetCount(page)).toBe(before + 1);
    await expect(email).toHaveValue("fixture-auth@example.invalid");
    if (formCase.password) {
      await expect(password).toHaveValue("FixtureOriginal123");
      await password.fill("FixtureCorrected456");
      if (formCase.register) await page.getByLabel("Potvrdenie hesla", { exact: true }).fill("FixtureCorrected456");
    }
    expect(await widgetCount(page)).toBe(before + 1);
    await completeLocalMock(page);
    await expect(submit).toBeEnabled();
    await submit.click();
    if (formCase.title === "password login") {
      await expect(page.getByRole("heading", { name: "Lokálny mock úspešného prihlásenia" })).toBeVisible();
    } else {
      await expect(page.getByText("Izolovaný test: nový token prijatý.", { exact: true })).toBeVisible();
      // Even successful e-mail requests cannot reuse their consumed token.
      await expect(submit).toBeDisabled();
      await expect.poll(() => widgetCount(page)).toBe(before + 2);
    }
    expect(received).toHaveLength(2);
    expect(received[0].token).toMatch(/^local-partner-auth-mock-\d+$/);
    expect(received[1].token).not.toBe(received[0].token);
    if (formCase.password) expect(received[1].password).toBe("FixtureCorrected456");
  });
}
