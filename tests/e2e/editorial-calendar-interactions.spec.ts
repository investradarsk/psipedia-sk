import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
});

function monthUrl(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `/admin/clanky/kalendar?mesiac=${year}-${month}`;
}

async function scheduledCalendar(page: Page) {
  const seeded = new Date(Date.now() + 3 * 86_400_000);
  return calendarForMonth(page, seeded);
}

async function calendarForMonth(page: Page, date: Date) {
  const response = await page.goto(monthUrl(date), { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const calendar = page.getByRole("region", { name: "Redakčný kalendár" });
  // Server-rendered controls can be visible before React hydration.
  await expect(calendar).toHaveAttribute("data-interactive", "true");
  return calendar;
}

async function openFromDay(page: Page, calendar: ReturnType<Page["getByRole"]>, id: number, title: string) {
  const lookup = await page.request.get(`/api/admin/articles/${id}`);
  expect(lookup.ok()).toBe(true);
  const { article } = await lookup.json() as { article: { publishedAt: string } };
  const date = await page.evaluate((stamp: string) => {
    const value = new Date(stamp);
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }, article.publishedAt);
  const dayButton = calendar.locator(`button[class*="dayButton"]:has(time[datetime="${date}"])`);
  await expect(dayButton).toBeVisible();
  await dayButton.click();
  const dayDetail = (page.viewportSize()?.width ?? 1280) > 720
    ? calendar.locator('[class*="expandedDay"]')
    : calendar.locator('[aria-labelledby="calendar-day-detail"]');
  await expect(dayDetail).toBeVisible();
  const entry = dayDetail.getByRole("button", { name: new RegExp(title) });
  await entry.click();
  const detail = page.locator('[aria-labelledby="calendar-article-detail"]');
  await expect(detail).toHaveAttribute("role", "dialog");
  await expect(detail).toHaveAttribute("aria-modal", "true");
  await expect(detail.getByRole("heading", { name: title })).toBeVisible();
  return { dayDetail, entry, detail };
}

test("opens the concrete article without navigation, multi-article day and keyboard focus return", async ({ page }) => {
  const calendar = await scheduledCalendar(page);
  const { dayDetail, entry, detail } = await openFromDay(page, calendar, 974102, "CALENDAR E2E scheduled B");
  await expect(dayDetail.getByRole("button", { name: /CALENDAR E2E scheduled A/ })).toBeVisible();
  // The desktop/mobile reschedule scenarios intentionally change other fixture
  // articles between months. Only the two stable seeded articles are required
  // to verify this multi-article-day interaction.
  await expect(detail.getByRole("link", { name: "Otvoriť v editore" })).toHaveAttribute("href", "/admin/clanky/974102");
  await expect(page).toHaveURL(/\/admin\/clanky\/kalendar/);
  await detail.getByRole("heading").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(detail.getByRole("link", { name: "Otvoriť v editore" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(detail.getByRole("button", { name: "Zavrieť detail článku" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(entry).toBeFocused();
});

test("published article stays read-only and works in 390px/430px viewports", async ({ page }) => {
  const published = new Date(Date.now() - 86_400_000);
  const calendar = await calendarForMonth(page, published);
  const { detail } = await openFromDay(page, calendar, 974103, "CALENDAR E2E published");
  await expect(detail.getByText("Publikovaný článok: dátum a čas sú tu iba na čítanie.")).toBeVisible();
  await expect(detail.locator('input[type="date"], input[type="time"]')).toHaveCount(0);
  await expect(detail.getByRole("link", { name: "Otvoriť v editore" })).toHaveAttribute("href", "/admin/clanky/974103");
  for (const width of [375, 390, 430, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await detail.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    if (width === 390 || width === 1280) await page.screenshot({ path: `.e2e-artifacts/admin-ux-hardening/dialog-${width}.png` });
  }
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("invalid time and backend errors keep the editor open and calendar item unchanged", async ({ page }) => {
  const calendar = await scheduledCalendar(page);
  const { entry, detail } = await openFromDay(page, calendar, 974101, "CALENDAR E2E scheduled A");
  const originalDate = await detail.getByLabel("Dátum publikovania").inputValue();
  await detail.getByLabel("Dátum publikovania").fill("2020-01-01");
  await detail.getByRole("button", { name: "Uložiť termín" }).click();
  await expect(detail.getByRole("alert")).toContainText("budúci dátum");
  await detail.getByLabel("Dátum publikovania").fill(originalDate);
  await page.route("**/api/admin/articles/974101", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Článok sa medzičasom zmenil." }) });
    } else await route.continue();
  });
  await detail.getByRole("button", { name: "Uložiť termín" }).click();
  await expect(detail.getByRole("alert")).toContainText("medzičasom zmenil");
  await expect(entry).toBeVisible();
  await expect(detail).toBeVisible();
});

test("reschedule persists on the server, removes the old item and links to the new month", async ({ page }, testInfo) => {
  const initial = new Date(Date.now() + 3 * 86_400_000);
  const calendar = await scheduledCalendar(page);
  const mobile = testInfo.project.name.includes("mobile");
  const targetId = mobile ? 974105 : 974104;
  const title = mobile ? "CALENDAR E2E reschedule mobile" : "CALENDAR E2E reschedule desktop";
  const { detail } = await openFromDay(page, calendar, targetId, title);
  const target = new Date(initial.getFullYear(), initial.getMonth() + 1, 12, 14, 30);
  const isoDate = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}-12`;
  await detail.getByLabel("Dátum publikovania").fill(isoDate);
  await detail.getByLabel("Čas publikovania").fill("14:30");
  await detail.getByRole("button", { name: "Uložiť termín" }).click();
  await expect(detail.getByRole("status")).toContainText("Termín publikovania bol uložený");
  await expect(detail.getByText("Článok sa už v tomto mesiaci nezobrazuje.")).toBeVisible();
  await expect(calendar.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
  await detail.getByRole("link", { name: "Prejsť na nový mesiac" }).click();
  await expect(page).toHaveURL(new RegExp(`mesiac=${isoDate.slice(0, 7)}`));
  const newCalendar = page.getByRole("region", { name: "Redakčný kalendár" });
  await expect(newCalendar).toHaveAttribute("data-interactive", "true");
  const response = await page.request.get(`/api/admin/articles/${targetId}`);
  expect(response.ok()).toBe(true);
  const json = await response.json();
  expect(new Date(json.article.publishedAt).getTime()).toBeGreaterThan(Date.now());
  await openFromDay(page, newCalendar, targetId, title);
  await expect(page.getByLabel("Dátum publikovania")).toHaveValue(isoDate);
  await expect(page.getByLabel("Čas publikovania")).toHaveValue("14:30");
});

test("calendar toolbar stays below sticky admin topbar while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  const calendar = await scheduledCalendar(page);
  const toolbar = calendar.locator('[class*="toolbar"]');
  const navigation = page.locator('[data-admin-topbar]');
  await expect(toolbar).toBeVisible();
  await toolbar.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY + 220));
  await expect.poll(async () => {
    const navBox = await navigation.boundingBox();
    const toolbarBox = await toolbar.boundingBox();
    return !!navBox && !!toolbarBox && toolbarBox.y + 1 >= navBox.y + navBox.height;
  }).toBe(true);
});


test("plus opens searchable drafts, full preview and confirms a guarded schedule", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name.includes("mobile");
  const id = mobile ? 974107 : 974106;
  const title = mobile ? "CALENDAR E2E draft mobile" : "CALENDAR E2E draft desktop";
  const target = new Date(Date.now() + 4 * 86_400_000);
  const calendar = await calendarForMonth(page, target);
  const key = await page.evaluate((stamp) => {
    const d = new Date(stamp);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }, target.toISOString());
  const day = calendar.locator('[class*="dayHeader"]', { has: page.locator('time[datetime="' + key + '"]') });
  await day.getByRole("button", { name: /Pridať koncept na/ }).click();
  const planner = page.locator('[data-testid="calendar-draft-planner"]');
  await expect(planner).toBeVisible();
  await planner.getByRole("searchbox", { name: "Hľadať medzi konceptmi" }).fill(title);
  await expect(planner.getByRole("button", { name: new RegExp(title) })).toBeVisible();
  await planner.getByRole("button", { name: new RegExp(title) }).click();
  await expect(page.getByRole("dialog", { name: "Skontrolovať koncept" })).toBeVisible();
  await expect(planner.getByRole("heading", { name: title })).toBeVisible();
  await expect(planner.getByText("SEO údaje")).toBeVisible();
  await expect(planner.getByRole("link", { name: "Upraviť koncept" })).toHaveAttribute("href", /calendarDay=/);
  await expect(planner.getByLabel("Dátum publikovania")).toHaveValue(key);
  await planner.getByRole("button", { name: "Potvrdiť plánovanie" }).click();
  await expect(planner).toHaveCount(0);
  await expect(calendar.getByText(/bol naplánovaný/)).toBeVisible();
  const result = await page.request.get("/api/admin/articles/" + id);
  expect(result.ok()).toBe(true);
  const { article } = await result.json();
  expect(article.status).toBe("scheduled");
  expect(Date.parse(article.publishedAt)).toBeGreaterThan(Date.now());
});


test("article editor opens month overview, exposes same-time conflict and keeps unsaved article intact", async ({ page }) => {
  const beforeRequest = await page.request.get("/api/admin/articles/974101");
  expect(beforeRequest.ok()).toBe(true);
  const before = (await beforeRequest.json()).article as { id: number; updatedAt: string; publishedAt: string };
  const response = await page.goto("/admin/clanky/974101", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  const input = page.locator("#article-published-at");
  await expect(input).toHaveValue(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  const original = await input.inputValue();

  // Publication fields remain mounted but hidden until their section is active.
  const sectionNav = page.getByRole("navigation", { name: "Sekcie pracovného editora" });
  const sectionPicker = sectionNav.getByRole("combobox", { name: "Sekcia editora" });
  if (await sectionPicker.isVisible()) await sectionPicker.selectOption("article-publish");
  else await sectionNav.getByRole("button", { name: "Publikovanie", exact: true }).click();
  await expect(page.locator("#article-publish")).toBeVisible();
  // These fixtures share exactly the same publication minute.
  await expect(page.getByText(/Pozor, tento termín je už obsadený/)).toBeVisible();
  const monthResponse = await page.request.get("/api/admin/articles/calendar?mesiac=" + original.slice(0, 7));
  expect(monthResponse.ok()).toBe(true);
  const { items } = await monthResponse.json() as { items: Array<{ id: number; title: string }> };
  expect(items.map((item) => item.id)).toContain(974102);

  const trigger = page.getByRole("button", { name: /Zobraziť redakčný kalendár a obsadené termíny/ });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Redakčný kalendár" });
  await expect(dialog).toBeVisible();
  // Keyboard activation avoids mobile hit-test instability caused by sticky controls while the calendar scrolls.
  const chosenDay = dialog.getByRole("button", { name: new RegExp("^" + Number(original.slice(8, 10)) + "\\.") });
  await chosenDay.focus();
  await chosenDay.press("Enter");
  const day = dialog.locator('[class*="dayDetail"]');
  await expect(day.getByText("CALENDAR E2E scheduled B")).toBeVisible();
  await expect(day.getByText("CALENDAR E2E scheduled A")).toHaveCount(0);
  await expect(day.getByText(/Čas .* je už obsadený/)).toBeVisible();

  const time = dialog.getByLabel("Čas publikovania");
  await expect(time).toHaveValue(original.slice(11, 16));
  await time.fill("");
  await expect(dialog.getByRole("button", { name: /^Použiť / })).toBeDisabled();
  const originalMinute = Number(original.slice(14, 16));
  const nextTime = original.slice(11, 14) + String((originalMinute + 1) % 60).padStart(2, "0");
  await time.fill(nextTime);
  await expect(day.getByText(/Čas .* je už obsadený/)).toHaveCount(0);

  // Choosing a date and time only updates the local form value; never publishes or schedules.
  const useSelectedDate = dialog.getByRole("button", { name: /^Použiť / });
  await expect(useSelectedDate).toContainText(nextTime);
  await useSelectedDate.focus();
  await useSelectedDate.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(input).toHaveValue(original.slice(0, 11) + nextTime);
  await expect(page.locator(".admin-editor-dirty-state")).toHaveText("Neuložené zmeny");
  const afterRequest = await page.request.get("/api/admin/articles/974101");
  expect(afterRequest.ok()).toBe(true);
  const after = (await afterRequest.json()).article as { updatedAt: string; publishedAt: string };
  expect(after.updatedAt).toBe(before.updatedAt);
  expect(after.publishedAt).toBe(before.publishedAt);

  await trigger.click();
  await expect(dialog.getByLabel("Čas publikovania")).toHaveValue(nextTime);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("empty calendar message follows the selected publication filter", async ({ page }) => {
  const calendar = await calendarForMonth(page, new Date(2048, 1, 1));
  const summary = calendar.getByRole("status");
  await expect(summary).toHaveText("V tomto mesiaci nie sú publikované ani naplánované články.");
  await calendar.getByRole("button", { name: "Naplánované", exact: true }).click();
  await expect(summary).toHaveText("V tomto mesiaci nie sú žiadne naplánované články.");
  await calendar.getByRole("button", { name: "Publikované", exact: true }).click();
  await expect(summary).toHaveText("V tomto mesiaci nie sú žiadne publikované články.");
  await calendar.getByRole("button", { name: "Všetko", exact: true }).click();
  await expect(summary).toHaveText("V tomto mesiaci nie sú publikované ani naplánované články.");
});
