import { expect, test } from "@playwright/test";

test("puppy equipment stays keyboard operable when filtered checkboxes and reset controls unmount", async ({ page, isMobile, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  const response = await page.goto("/steniatka/vybava");
  expect(response?.status()).toBe(200);
  const checklist = page.locator("[data-puppy-equipment]");
  const filter = checklist.getByRole("checkbox", { name: "Len nepripravené" });
  const reset = checklist.getByRole("button", { name: "Vynulovať zoznam" });
  const optional = checklist.getByRole("checkbox", { name: /Detská bránka/ });
  const bed = checklist.getByRole("checkbox", { name: /Pelech alebo podložka/ });
  const blanket = checklist.getByRole("checkbox", { name: /Deka Na oddych/ });
  const safe = checklist.getByRole("checkbox", { name: /Zabezpečený byt/ });
  const last = checklist.getByRole("checkbox", { name: /Základná lekárnička/ });
  const previous = checklist.getByRole("checkbox", { name: /Overenie čipu/ });
  const status = checklist.getByRole("status").first();
  await expect(filter).toBeEnabled();
  await optional.check();
  await expect(status).toContainText("0 z 21 základných položiek pripravených · 1 z 24 celkovo");
  await bed.check();
  await expect(status).toContainText("1 z 21 základných položiek pripravených · 2 z 24 celkovo");
  await page.reload();
  await expect(bed).toBeChecked();
  await expect(optional).toBeChecked();
  await filter.check();
  await expect(bed).toHaveCount(0);
  await expect(optional).toHaveCount(0);

  await blanket.focus();
  await page.keyboard.press("Space");
  await expect(blanket).toHaveCount(0);
  await expect(safe).toBeFocused();
  await page.keyboard.press("Space");
  await expect(checklist.getByRole("checkbox", { name: /Miska na vodu/ })).toBeFocused();
  await last.focus();
  await page.keyboard.press("Space");
  await expect(previous).toBeFocused();
  // Continue in document order without jumping back to the page header; the
  // final remaining item's removal returns focus to the filter.
  const remaining = checklist.locator("input[data-equipment-item]");
  for (let count = await remaining.count(); count > 0; count--) {
    await remaining.first().focus();
    await page.keyboard.press("Space");
    await expect(remaining).toHaveCount(count - 1);
  }
  await expect(status).toContainText("21 z 21 základných položiek pripravených · 24 z 24 celkovo");
  await expect(filter).toBeFocused();
  await reset.focus();
  await page.keyboard.press("Enter");
  const cancel = checklist.getByRole("button", { name: "Zrušiť" });
  const confirm = checklist.getByRole("button", { name: "Áno, vynulovať" });
  await expect(cancel).toBeFocused();
  await expect(reset).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(cancel).toHaveCount(0);
  await expect(reset).toBeFocused();
  await expect(status).toContainText("21 z 21");
  await page.keyboard.press("Enter");
  await confirm.click();
  await expect(status).toContainText("0 z 21 základných položiek pripravených · 0 z 24 celkovo");
  await expect(reset).toBeDisabled();
  await expect(filter).toBeFocused();
  await expect(remaining).toHaveCount(24);
  await page.reload();
  await expect(bed).not.toBeChecked();
  await expect(optional).not.toBeChecked();
  await expect(status).toContainText("0 z 21");
});
