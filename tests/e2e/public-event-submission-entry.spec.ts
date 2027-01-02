import { expect, test } from "@playwright/test";

test("calendar add-event banner reaches the actual event draft workflow", async ({ page }) => {
  const response = await page.goto("/podujatia", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const reject = page.getByRole("button", { name: "Odmietnuť analytiku" });
  if (await reject.isVisible().catch(() => false)) await reject.click();
  const entry = page.getByRole("link", { name: "Pridať podujatie", exact: true })
    .and(page.locator('a[href="/podujatia/pridat-podujatie"]')).first();
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/podujatia\/pridat-podujatie$/);
  await expect(page.getByRole("heading", { name: "Pridať podujatie", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vytvor návrh podujatia" })).toBeVisible();
  await expect(page.getByText("Použi Partner účet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Späť na kalendár" })).toHaveAttribute("href", "/podujatia");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/podujatia\/pridat-podujatie$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const create = page.getByRole("link", { name: "Začať návrh podujatia" });
  const target = "/partner/koncepty/novy/podujatie";
  await expect(create).toHaveAttribute("href", target);
  await create.click();
  await expect(page).toHaveURL(/\/partner\/prihlasenie\?/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(target);
  await expect(page.getByRole("link", { name: "Vytvoriť Partner účet" }))
    .toHaveAttribute("href", "/partner/registracia?returnTo=" + encodeURIComponent(target));
  // No login or event submission is performed.
});
