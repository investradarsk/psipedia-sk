import { expect, test } from "@playwright/test";

const routes = ["/kontakt", "/o-nas", "/podmienky-pouzivania", "/pravne-informacie", "/sukromie", "/cookies", "/zasady-obsahu", "/opravy-a-podnety", "/novinky/poslat-tip"];

for (const route of routes) {
  test(`V2-13 ${route}: readable, responsive local premium content`, async ({ page }, testInfo) => {
    const widths = testInfo.project.name === "mobile-chromium" ? [320, 390, 768] : [1024, 1440, 1920];
    await page.setViewportSize({ width: widths[0], height: 900 });
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("main#obsah h1")).toHaveCount(1);
    const local = route === "/kontakt" ? page.locator("[data-contact-routes]") :
      route === "/novinky/poslat-tip" ? page.locator(".news-tip-form") :
      page.locator("main#obsah .prose-page");
    await expect(local).toBeVisible();
    const heading = local.locator("h2, h3").first();
    await expect(heading).toHaveCSS("font-family", /Psipedia Newsreader/);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const fits = await page.evaluate(() => {
        const main = document.querySelector("main#obsah");
        return !!main && main.scrollWidth <= main.clientWidth + 1;
      });
      expect(fits, `${route} at ${width}px`).toBe(true);
    }
    if (route === "/kontakt") {
      await expect(local.locator("[data-contact-route]").first()).toHaveCSS("border-radius", "14px");
      await expect(local.locator("[data-contact-route]")).toHaveCount(10);
    } else if (route === "/novinky/poslat-tip") {
      await expect(local).toHaveCSS("border-radius", "14px");
      await expect(local.getByRole("textbox", { name: "Krátky názov tipu" })).toHaveCSS("border-radius", "9px");
      await expect(local.getByRole("checkbox")).toBeVisible();
      await expect(local.getByRole("button", { name: "Odoslať tip redakcii" })).toBeEnabled();
    } else if (route === "/cookies") {
      await expect(local.getByRole("button", { name: "Vymazať obľúbené z tohto zariadenia" })).toBeVisible();
      await expect(local.getByRole("button", { name: /Povoliť Google Maps|Vypnúť Google Maps/ })).toBeVisible();
    }
  });
}

test("news tip hides its spam trap and submits a normal tip without company data", async ({ page, baseURL, isMobile }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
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
});
