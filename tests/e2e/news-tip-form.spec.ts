import { expect, test } from "@playwright/test";

// Shared local public CI runs the desktop Chromium project once. Explicit
// isolated mobile emulation verifies the same real form without a second
// application build, browser install or Playwright invocation.
for (const mobile of [false, true]) {
  test(`news tip hides spam trap and submits normal payload (${mobile ? "mobile 390px" : "desktop"})`, async ({ browser, baseURL }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "explicitly covers both device contexts");
    expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
    const context = await browser.newContext({
      baseURL,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
      // Observe the actual form payload, but never write an editorial tip to D1.
      let payload: Record<string, unknown> | null = null;
      await page.route(/\/api\/news-tips(?:\?|$)/, async route => {
        expect(route.request().method()).toBe("POST");
        payload = route.request().postDataJSON();
        await route.fulfill({ status: 201, json: { success: true } });
      });
      const response = await page.goto("/novinky/poslat-tip");
      expect(response?.status()).toBe(200);
      const form = page.locator(".news-tip-form");
      const trap = form.locator(".news-tip-honeypot");
      await expect(trap).toHaveCount(1);
      await expect(trap).toHaveAttribute("aria-hidden", "true");
      await expect(trap.locator("input")).toHaveAttribute("tabindex", "-1");
      await expect(trap.locator("input")).toHaveValue("");
      await expect(trap).toHaveCSS("position", "absolute");
      await expect(trap).toHaveCSS("overflow", "hidden");
      await expect(trap).toHaveCSS("clip-path", "inset(50%)");
      await expect(trap).toHaveCSS("pointer-events", "none");
      const bounds = await trap.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(1);
      expect(bounds?.height).toBeLessThanOrEqual(1);
      await expect(form.getByRole("textbox", { name: "Firma" })).toHaveCount(0);
    
      await form.getByLabel("Krátky názov tipu").fill("Testovací námet pre redakciu");
      await form.getByLabel(/Čo sa stalo\?/).fill("Toto je výlučne izolovaný test používateľského rozhrania bez ukladania údajov.");
      const email = form.getByLabel(/E-mail/);
      const consent = form.getByRole("checkbox");
      await email.focus();
      await page.keyboard.press("Tab");
      await expect(consent).toBeFocused();
      await consent.check();
      await form.getByRole("button", { name: "Odoslať tip redakcii" }).click();
      await expect(form.getByText(/Ďakujeme\. Tip je bezpečne uložený/)).toBeVisible();
      expect(payload).toMatchObject({ title: "Testovací námet pre redakciu", company: "", consent: true });
    } finally {
      await context.close();
    }
  });
}
