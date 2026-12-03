import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const target = "/podujatia?q=Calendar+phase2&region=Nitriansky+kraj&mesiac=2026-10&termin=vsetky";
const types = [
  ["Výstava", "Výstavy", "vystavy", "rgb(234, 135, 50)"],
  ["Preteky", "Preteky", "preteky", "rgb(37, 132, 83)"],
  ["Seminár", "Semináre", "seminare", "rgb(170, 120, 53)"],
  ["Tréning", "Tréningy", "treningy", "rgb(40, 127, 202)"],
  ["Stretnutie", "Stretnutia", "stretnutia", "rgb(137, 84, 197)"],
  ["Iné", "Ostatné podujatia", "dalsie", "rgb(120, 131, 139)"],
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("psipedia-cookie-consent", "necessary"));
  await page.goto(target);
});

test("calendar has six static legend entries, one canonical category navigation and unique day indicators", async ({
  page,
}) => {
  const legend = page.locator("[data-events-legend]");
  const categories = page.locator("[data-event-category-navigation] nav");
  await expect(legend.getByRole("listitem")).toHaveCount(6);
  await expect(legend.getByRole("link")).toHaveCount(0);
  await expect(categories.getByRole("link")).toHaveCount(6);
  const day = page.locator('[data-calendar-date="2026-10-15"]');
  await expect(day).toHaveAttribute("data-count", "7");
  await expect(day.locator("[data-event-type]")).toHaveCount(4);
  await expect(day).toContainText("+2");
  for (const [type, label, slug, color] of types) {
    const categoryLink = categories.getByRole("link", { name: label, exact: true });
    await expect(categoryLink).toHaveAttribute("href", `/podujatia/${slug}`);
    // The category navigation starts a canonical view; it does not reuse
    // unrelated search, month and region filters from the previous category.
    const legendItem = legend.getByRole("listitem").filter({ hasText: label });
    await expect(legendItem).toHaveCount(1);
    await expect(day).toHaveAttribute("aria-label", new RegExp(label));
    const dot = legendItem.locator(`[data-event-type="${type}"]`);
    expect(await dot.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(color);
    const dayDot = day.locator(`[data-event-type="${type}"]`);
    if (await dayDot.count())
      expect(await dayDot.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(color);
  }
  await expect(day.locator('[data-event-type="Výstava"]')).toHaveCount(1);
  await expect(page.locator('[data-calendar-date="2026-10-16"]')).toHaveAttribute(
    "data-count",
    "1",
  );
  await expect(
    page.locator('[data-calendar-date="2026-10-16"] [data-event-type="Výstava"]'),
  ).toHaveCount(1);
  await expect(page.locator('[data-calendar-date="2026-10-17"] [data-event-type]')).toHaveCount(0);
  await day.click();
  await expect(page.locator("[data-selected-day] [data-event-card]")).toHaveCount(7);
  await expect(page.locator("[data-selected-day]")).toContainText("Zrušené");
  await expect(page.locator('[data-calendar-date="2026-10-15"]')).toHaveAttribute(
    "data-selected",
    "true",
  );
});

test("desktop calendar is compact in the right sidebar and selected-day results remain available", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(target);
  const calendar = page.locator("#events-calendar");
  await expect(calendar).toBeVisible();
  const columns = await page.locator("[data-event-workspace]").evaluate((element) => {
    const calendar = element.querySelector("#events-calendar")!.getBoundingClientRect();
    const list = element.querySelector("#events-list")!.getBoundingClientRect();
    return { calendarLeft: calendar.left, listRight: list.right, calendarWidth: calendar.width };
  });
  expect(columns.calendarLeft).toBeGreaterThanOrEqual(columns.listRight - 2);
  expect(columns.calendarWidth).toBeGreaterThan(0);
  await page.locator('[data-calendar-date="2026-10-15"]').click();
  const detail = page.locator('[data-selected-day="2026-10-15"]');
  await expect(detail).toBeVisible();
  await expect(detail.locator("[data-event-card]")).toHaveCount(7);
  await expect(detail.getByRole("link").filter({ hasText: /.+/ }).first()).toBeVisible();
  await expect(page.locator("[data-calendar-day-placeholder]")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(target);
  await expect(
    page.locator('[data-events-month-calendar] [data-calendar-date="2026-10-15"]'),
  ).toBeVisible();
  await expect(calendar).toBeVisible();
  await expect(page.locator("[data-calendar-day-placeholder]")).toHaveCount(0);
});

test("calendar filters the main listing and the single organizer banner follows categories", async ({
  page,
}) => {
  await page.locator('[data-calendar-date="2026-10-15"]').click();
  // Calendar days are real navigation links. Wait for the server-rendered selected day,
  // not only static sections already present on the previous page.
  await expect(page.locator('[data-selected-day="2026-10-15"]')).toBeVisible();
  await expect(page.locator('[data-calendar-date="2026-10-15"]')).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByRole("group", { name: "Spôsob prezerania podujatí" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Vyberte si, čo vás zaujíma" })).toHaveCount(0);
  await expect(page.locator("[data-public-subcategory-mode=landing]")).toHaveCount(0);
  await expect(page.locator("[data-home-banner=\"events-organizer-cta\"]")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Pridať podujatie", exact: true })).toHaveAttribute(
    "href",
    "/podujatia/pridat-podujatie",
  );
  expect(
    await page.evaluate(() => {
      const calendar = document.querySelector("#events-calendar")!;
      const detail = document.querySelector("[data-selected-day]")!;
      const banner = document.querySelector("[data-home-banner=\"events-organizer-cta\"]")!;
      const categories = document.querySelector("[data-event-category-navigation]")!;
      const list = document.querySelector("#events-list")!;
      return list === detail
        && !calendar.contains(detail)
        && !list.contains(banner)
        && Boolean(categories.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);
  await page.getByRole("link", { name: "Nasledujúci mesiac" }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("q") === "Calendar phase2" &&
      url.searchParams.get("kalendar") === "2026-11" &&
      !url.searchParams.has("mesiac"),
  );
  await page.getByRole("link", { name: "Ukončené", exact: true }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("termin") === "ukoncene" &&
      url.searchParams.get("q") === "Calendar phase2",
  );
});

test("legend stays visible without overflow, cells remain bounded, and accessibility is preserved", async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(target);
    // Avoid measuring before hydration/fonts settle, and read both boxes in the
    // same layout snapshot so a concurrent reflow cannot create false overlap.
    await expect(page.locator("[data-public-calendar]")).toHaveAttribute(
      "data-calendar-ready",
      "true",
    );
    const { calendar, legend } = await page.evaluate(async () => {
      await document.fonts.ready;
      const month = document.querySelector("#events-calendar")!.getBoundingClientRect();
      const types = document.querySelector("[data-events-legend]")!.getBoundingClientRect();
      return {
        calendar: { x: month.x, y: month.y, width: month.width, height: month.height },
        legend: { x: types.x, y: types.y, width: types.width, height: types.height },
      };
    });
    // The approved layout now puts the legend INSIDE the calendar card at all
    // viewport sizes, rather than as a separate card beside or below it.
    expect(legend.x).toBeGreaterThanOrEqual(calendar.x - 2);
    expect(legend.y).toBeGreaterThanOrEqual(calendar.y - 2);
    expect(legend.x + legend.width).toBeLessThanOrEqual(calendar.x + calendar.width + 2);
    expect(legend.y + legend.height).toBeLessThanOrEqual(calendar.y + calendar.height + 2);
    const fullDay = page.locator('[data-calendar-date="2026-10-15"]');
    const emptyDay = page.locator('[data-calendar-date="2026-10-17"]');
    await expect(fullDay).toBeVisible();
    await expect(emptyDay).toBeVisible();
    const full = await fullDay.boundingBox();
    const empty = await emptyDay.boundingBox();
    expect(full).not.toBeNull();
    expect(empty).not.toBeNull();
    // FullCalendar uses a taller desktop touch target while the legacy
    // compact mobile calendar deliberately keeps its existing cell geometry.
    // A selected cell with a count can grow a few fractional pixels from
    // font/layout rounding; reject material size drift, not harmless <5px.
    expect(Math.abs(full!.height - empty!.height)).toBeLessThanOrEqual(5);
    if (width > 760) {
      expect(full!.height).toBeGreaterThanOrEqual(44);
      expect(full!.height).toBeLessThanOrEqual(70);
    } else {
      expect(full!.height).toBeLessThanOrEqual(60);
      expect(full!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 320, height: 1000 });
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
  ).toEqual([]);
});

test("month, day, period and category navigation change without reloading the document", async ({ page }) => {
  // The framework marker is set when hydrateRoot starts, before this island
  // necessarily attaches handlers. Wait for this calendar to commit hydration.
  await expect(page.locator("[data-public-calendar]")).toHaveAttribute(
    "data-calendar-ready",
    "true",
  );
  await page.evaluate(() => {
    (window as unknown as { __calendarDocumentMarker?: string }).__calendarDocumentMarker =
      "retained";
  });
  await page.getByRole("link", { name: "Nasledujúci mesiac" }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("kalendar") === "2026-11");
  await expect(page.getByRole("heading", { name: /november 2026/i })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __calendarDocumentMarker?: string }).__calendarDocumentMarker,
      ),
    )
    .toBe("retained");
  await page.getByRole("link", { name: "Predchádzajúci mesiac" }).click();
  await expect(page.getByRole("heading", { name: /október 2026/i })).toBeVisible();
  await page.locator('[data-calendar-date="2026-10-15"]').click();
  await expect(page).toHaveURL((url) => url.searchParams.get("den") === "2026-10-15");
  await expect(page.locator('[data-selected-day="2026-10-15"]')).toBeVisible();
  await expect(page.locator('[data-selected-day="2026-10-15"] [data-event-card]')).toHaveCount(7);
  await page.getByRole("link", { name: "Ukončené", exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("termin") === "ukoncene");
  await page.locator("[data-event-category-navigation] nav")
    .getByRole("link", { name: "Preteky", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/podujatia/preteky");
  expect(
    await page.evaluate(
      () => (window as unknown as { __calendarDocumentMarker?: string }).__calendarDocumentMarker,
    ),
  ).toBe("retained");
});

test("month, date and event type update in place without reloading the public document", async ({
  page,
}) => {
  await expect(page.locator("[data-public-calendar]")).toHaveAttribute(
    "data-calendar-ready",
    "true",
  );
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-calendar-no-reload-marker", "retained"),
  );
  const calendar = page.locator("[data-events-month-calendar]");

  await page.getByRole("link", { name: "Nasledujúci mesiac" }).click();
  await expect(calendar.getByRole("heading", { level: 2 })).toContainText("november 2026");
  await expect(page.locator("html")).toHaveAttribute("data-calendar-no-reload-marker", "retained");
  await expect(page.locator("[data-public-calendar]")).toHaveAttribute("aria-busy", "false");

  await page.locator('[data-calendar-date="2026-11-03"]').click();
  await expect(page.locator('[data-selected-day="2026-11-03"]')).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-calendar-no-reload-marker", "retained");
  await expect(page.locator("[data-public-calendar]")).toHaveAttribute("aria-busy", "false");

  await page
    .locator("[data-event-category-navigation] nav")
    .getByRole("link", { name: "Preteky", exact: true })
    .click();
  await expect(page).toHaveURL(/\/podujatia\/preteky/);
  await expect(page.locator("html")).toHaveAttribute("data-calendar-no-reload-marker", "retained");
  await expect(page.locator("[data-public-calendar]")).toHaveAttribute("aria-busy", "false");
});

test("selected past day explains the upcoming filter and links to matching ended events", async ({ page }) => {
  const day = "2026-10-15";
  await page.goto(`/podujatia/vystavy?q=Calendar+phase2&region=Nitriansky+kraj&mesiac=2026-10&kalendar=2026-10&den=${day}&mesto=Nitra&zoradenie=najnovsie`);
  const listing = page.locator(`[data-selected-day="${day}"]`);
  await expect(page.getByRole("link", { name: "Najbližšie", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(listing.getByText("Vybraný deň je v minulosti.", { exact: false })).toBeVisible();
  const archive = listing.getByRole("link", { name: "Zobraziť ukončené podujatia", exact: true });
  const href = await archive.getAttribute("href");
  const url = new URL(href!, page.url());
  expect(url.pathname).toBe("/podujatia/vystavy");
  expect(url.hash).toBe("#events-list");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: "Calendar phase2", region: "Nitriansky kraj", mesiac: "2026-10", kalendar: "2026-10",
    den: day, mesto: "Nitra", zoradenie: "najnovsie", termin: "ukoncene",
  });
  await archive.click();
  await expect(page.getByRole("link", { name: "Ukončené", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(listing.locator("[data-event-card]")).toHaveCount(2);
  await expect(archive).toHaveCount(0);
});
