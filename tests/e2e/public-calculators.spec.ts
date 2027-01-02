import { expect, test } from "@playwright/test";

// Run both viewport/input modes within the existing shared Chromium invocation.
for (const mobile of [false, true]) {
test.describe(mobile ? "Mobile 390px" : "Desktop 1440px", () => {
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
test.beforeEach(async ({ page, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  await page.goto("/starostlivost/kalkulacky");
  await expect(page.getByRole("heading", { name: "Psie kalkulačky", exact: true })).toBeVisible();
  // SSR inputs can appear before React attaches change handlers. Exercise the hydrated controls.
  await expect(page.locator("[data-dog-calculators]")).toHaveAttribute("data-calculators-ready", "true");
});

test("energy unit switch preserves amount and suppresses invalid servings", async ({ page }) => {
  const section = page.locator("#energia");
  const input = section.getByRole("textbox", { name: "Energetická hodnota krmiva" });
  const units = section.getByRole("combobox", { name: "Jednotka energie" });
  const weight = section.getByRole("textbox", { name: "Hmotnosť psa (kg)" });
  const extras = section.getByRole("textbox", { name: "Energia z odmien a iného jedla (kcal/deň)" });
  await expect(weight).toHaveValue("20");
  await input.fill("3500");
  await expect(section.getByText("302,6 g/deň", { exact: true })).toBeVisible();
  await units.selectOption("100g");
  await expect(input).toHaveValue("350");
  await expect(section.getByText("302,6 g/deň", { exact: true })).toBeVisible();
  await units.selectOption("kg");
  await expect(input).toHaveValue("3500");
  await expect(section.getByText("302,6 g/deň", { exact: true })).toBeVisible();
  await extras.fill("1100");
  await expect(section.getByText("Kalórie mimo hlavnej dávky musia byť nižšie ako celkový odhad.", { exact: true })).toBeVisible();
  await expect(section.getByText("Orientačné množstvo krmiva")).toHaveCount(0);
  await extras.fill("0");
  await input.fill("-1");
  await expect(section.getByText("Orientačné množstvo krmiva")).toHaveCount(0);
  await units.selectOption("100g");
  await expect(input).toHaveValue("");
  await expect(section.getByText("Orientačné množstvo krmiva")).toHaveCount(0);
  await input.fill("350,25");
  await units.selectOption("kg");
  await expect(input).toHaveValue("3502,5");
  await weight.fill("0");
  await expect(section.getByText("Zadaj hmotnosť psa od 0,5 do 150 kg.",{exact:true})).toBeVisible();
  await expect(section.getByText("Orientačné množstvo krmiva")).toHaveCount(0);
});

test("monetary validation identifies actual invalid field and restores zero and decimal values", async ({ page }) => {
  const budget=page.locator("#rozpocet");
  const vet=budget.getByRole("textbox",{name:"Veterinár za rok (€)"});
  await expect(budget.getByText("Bežný rok")).toBeVisible();
  await vet.fill("-1");
  await expect(budget.getByText("Zadaj sumu od 0 do 100 000 € v poliach: Veterinár za rok.",{exact:true})).toBeVisible();
  await expect(budget.getByText("Bežný rok")).toHaveCount(0);
  await vet.fill("0");
  await expect(budget.getByText("Bežný rok")).toBeVisible();
  const comparison=page.locator("#porovnanie");
  const cost=comparison.getByRole("textbox",{name:"Krmivo A – Cena (€)"});
  await cost.fill("-1");
  await expect(comparison.getByText("Zadaj cenu balenia od 0 do 100 000 €.",{exact:true})).toBeVisible();
  await expect(comparison.getByText("Najprv doplň platné údaje oboch krmív.",{exact:true})).toBeVisible();
  await cost.fill("50,25");
  await expect(comparison.getByText("Najprv doplň platné údaje oboch krmív.",{exact:true})).toHaveCount(0);
  const consumption=page.locator("#spotreba");
  await consumption.getByRole("textbox",{name:"Denná dávka (g)"}).fill("0");
  await expect(consumption.getByText("Zadaj dennú dávku od 0,1 do 10 000 g.",{exact:true})).toBeVisible();
  await expect(consumption.getByText("Balenie vydrží približne",{exact:true})).toHaveCount(0);
  await consumption.getByRole("textbox",{name:"Denná dávka (g)"}).fill("300");
  await expect(consumption.getByText("Balenie vydrží približne",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
});
}
