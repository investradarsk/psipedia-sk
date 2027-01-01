import { readPublicSitemap } from "../../scripts/read-public-sitemap.mjs";
import { expect, test, type Page } from "@playwright/test";

const PROD_ORIGIN = "https://psipedia.sk";
const CONSENT_KEY = "psipedia-cookie-consent";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(([key]) => localStorage.setItem(key, "necessary"), [CONSENT_KEY]);
});

async function readSeo(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 });
  expect(response, `No response for ${path}`).not.toBeNull();
  expect(response?.status(), `${path} returned HTTP ${response?.status()}`).toBeLessThan(400);
  return {
    canonical: await page.locator('link[rel="canonical"]').getAttribute("href"),
    robots: (await page.locator('meta[name="robots"]').getAttribute("content")) ?? "",
  };
}

async function expectQueryNoindex(page: Page, path: string, cleanCanonical: string) {
  const seo = await readSeo(page, path);
  expect(seo.canonical).toBe(`${PROD_ORIGIN}${cleanCanonical}`);
  expect(seo.robots.toLocaleLowerCase()).toContain("noindex");
  expect(seo.robots.toLocaleLowerCase()).toContain("follow");
}

test("clean listing and directory pagination preserve indexable canonical discovery", async ({ page }) => {
  const clean = await readSeo(page, "/adresar/veterinari");
  expect(clean.canonical).toBe(`${PROD_ORIGIN}/adresar/veterinari`);
  expect(clean.robots.toLocaleLowerCase()).not.toContain("noindex");
  expect(clean.robots.toLocaleLowerCase()).toContain("follow");

  const paginated = await readSeo(page, "/adresar/veterinari?page=2");
  expect(paginated.canonical).toBe(`${PROD_ORIGIN}/adresar/veterinari?page=2`);
  expect(paginated.robots.toLocaleLowerCase()).not.toContain("noindex");
  expect(paginated.robots.toLocaleLowerCase()).toContain("follow");
});

// Each remote preview navigation is checked separately: ten sequential requests
// exceed Playwright's default 45s *test* timeout under normal Cloudflare latency,
// even when every page returns the correct canonical and robots metadata.
const filteredSeoCases = [
  ["/adresar/veterinari?region=Nitriansky+kraj", "/adresar/veterinari"],
  ["/adresar/veterinari?page=2&sort=name-asc", "/adresar/veterinari"],
  ["/clanky?hladat=labrador", "/clanky"],
  ["/novinky?q=labrador", "/novinky"],
  ["/novinky/veda-a-zdravie?q=labrador", "/novinky/veda-a-zdravie"],
  ["/podujatia?termin=vsetky", "/podujatia"],
  ["/plemena?fciGroup=8", "/plemena"],
  ["/recenzie?typ=produkty", "/recenzie"],
  ["/pomoc-psom/adopcia?kraj=Nitriansky+kraj", "/pomoc-psom/adopcia"],
  ["/pomoc-psom/stratene-psy?region=Nitriansky+kraj", "/pomoc-psom/stratene-psy"],
  ["/pomoc-psom/najdene-psy?q=labrador", "/pomoc-psom/najdene-psy"],
  ["/mapa?category=services&region=Nitriansky+kraj", "/mapa"],
] as const;

for (const [path, cleanCanonical] of filteredSeoCases) {
  test(`filter, search and sort state at ${path} is noindex/follow with a clean canonical`, async ({ page }) => {
    // Allow a slow preview response, but still fail on errors, missing metadata,
    // wrong canonical or noindex/follow violations.
    test.setTimeout(90_000);
    await expectQueryNoindex(page, path, cleanCanonical);
  });
}

test("event type landing has canonical listing schema and filtered variant does not", async ({ page }) => {
  const clean = await readSeo(page, "/podujatia/vystavy");
  expect(clean.canonical).toBe(`${PROD_ORIGIN}/podujatia/vystavy`);
  expect(clean.robots.toLocaleLowerCase()).not.toContain("noindex");

  const graphTypes = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
    scripts.flatMap((script) => {
      try {
        const parsed = JSON.parse(script.textContent || "{}");
        const graph = Array.isArray(parsed?.["@graph"]) ? parsed["@graph"] : [parsed];
        return graph.map((item: { "@type"?: string }) => item?.["@type"]).filter(Boolean);
      } catch {
        return [];
      }
    }),
  );
  expect(graphTypes).toContain("CollectionPage");
  expect(graphTypes).toContain("ItemList");
  expect(graphTypes).toContain("BreadcrumbList");
  expect(graphTypes).not.toContain("Event");

  await expectQueryNoindex(page, "/podujatia/vystavy?termin=vsetky", "/podujatia/vystavy");
  const filteredTypes = await page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
    scripts.flatMap((script) => {
      try {
        const parsed = JSON.parse(script.textContent || "{}");
        const graph = Array.isArray(parsed?.["@graph"]) ? parsed["@graph"] : [parsed];
        return graph.map((item: { "@type"?: string }) => item?.["@type"]).filter(Boolean);
      } catch {
        return [];
      }
    }),
  );
  expect(filteredTypes).not.toContain("CollectionPage");
});

test("retired /tema paths redirect to an accessible canonical topic or filtered archive", async ({ page, request }) => {
  const destinations = [
    ["/tema/zdravie", "/clanky?tema=zdravie"],
    ["/tema/vyziva", "/clanky?tema=vyziva"],
    ["/tema/vycvik", "/clanky?tema=vycvik"],
    ["/tema/zivot-so-psom", "/clanky?tema=zivot-so-psom"],
  ] as const;
  for (const [legacy, target] of destinations) {
    const response = await request.get(legacy, { maxRedirects: 0 });
    expect([301, 308]).toContain(response.status());
    const location = new URL(response.headers()["location"] ?? "", PROD_ORIGIN);
    expect(location.pathname + location.search).toBe(target);

    const seo = await readSeo(page, legacy);
    await expect(page).toHaveURL((url) => url.pathname + url.search === target);
    const filtered = target.startsWith("/clanky?");
    expect(seo.canonical).toBe(PROD_ORIGIN + (filtered ? "/clanky" : target));
    if (filtered) expect(seo.robots.toLowerCase()).toContain("noindex");
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  }
});

test("sitemap is production-shaped and contains only clean unique canonical URLs", async ({ request }) => {
  const { urls } = await readPublicSitemap({
    getXml: async (path: string) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"] ?? "", path).toContain("xml");
      return response.text();
    },
  });
  expect(urls.length).toBeGreaterThan(1000);
  expect(new Set(urls).size).toBe(urls.length);
  for (const path of ["/podujatia/treningy", "/podujatia/stretnutia", "/podujatia/dalsie", "/pomoc-psom/nahlasit-psa-v-nudzi"]) {
    expect(urls).toContain(PROD_ORIGIN + path);
  }
  for (const url of urls) {
    expect(url).not.toContain("?");
    expect(url).not.toContain("#");
    const parsed = new URL(url);
    expect(parsed.origin).toBe(PROD_ORIGIN);
    expect(parsed.pathname).not.toMatch(/^\/(?:admin|api|hladat|oblubene)(?:\/|$)/);
  }
  for (const redirectSource of [
    `${PROD_ORIGIN}/adresar/psie-skoly`,
    `${PROD_ORIGIN}/podujatia/kalendar`,
    `${PROD_ORIGIN}/recenzie/vybava`,
  ]) {
    expect(urls).not.toContain(redirectSource);
  }
});

test("Clearing all event filters returns to the unfiltered events landing", async ({ page }) => {
  test.setTimeout(90_000);
  await readSeo(page, "/podujatia/preteky?q=agility");
  const reset = page.locator("[data-public-filter-reset]").filter({ hasText: "Vymazať všetko" });
  await expect(reset).toHaveAttribute("href", "/podujatia");
  await reset.click();
  await expect(page).toHaveURL(url => url.pathname === "/podujatia" && !url.search);
});


for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`News archive pagination and filtering at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const seo = await readSeo(page, "/novinky/veda-a-zdravie");
    expect(seo.canonical).toBe(PROD_ORIGIN + "/novinky/veda-a-zdravie");
    const search = page.getByRole("searchbox", { name: "Hľadanie v novinkách" });
    await expect(search).toBeVisible();
    const cardLinks = page.locator('section[aria-labelledby="news-archive-title"] [data-public-card="article"]');
    await expect(cardLinks).toHaveCount(16);
    const firstTitles = await cardLinks.locator("[data-public-card-title]").allTextContents();
    const next = page.locator('nav[data-public-pagination] a[rel="next"]');
    await expect(next).toHaveAttribute("href", "/novinky/veda-a-zdravie?strana=2");
    await next.click();
    await expect(page).toHaveURL(url => url.pathname === "/novinky/veda-a-zdravie" && url.searchParams.get("strana") === "2");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", PROD_ORIGIN + "/novinky/veda-a-zdravie?strana=2");
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/i);
    await expect(cardLinks).toHaveCount(4);
    expect((await cardLinks.locator("[data-public-card-title]").allTextContents()).some(title => firstTitles.includes(title))).toBe(false);
    await expect(page.locator('nav[data-public-pagination] a[rel="prev"]')).toHaveAttribute("href", "/novinky/veda-a-zdravie");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    await search.fill("Labrador 20");
    await page.getByRole("form", { name: "Hľadanie v novinkách" }).getByRole("button", { name: "Hľadať", exact: true }).click();
    await expect(page).toHaveURL(url => url.searchParams.get("q") === "Labrador 20" && !url.searchParams.has("strana"));
    await expect(cardLinks).toHaveCount(1);
    await expect(cardLinks).toContainText("Testovacia správa Labrador 20");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/i);
  });
  test(`News archive ignores Slovak case and accents in title/perex at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await readSeo(page, "/novinky/zo-sveta");
    const search = page.getByRole("searchbox", { name: "Hľadanie v novinkách" });
    const submit = page.getByRole("form", { name: "Hľadanie v novinkách" }).getByRole("button", { name: "Hľadať", exact: true });
    const cardLinks = page.locator('section[aria-labelledby="news-archive-title"] [data-public-card="article"]');
    for (const query of ["Čuchajúca fenka", "ČUCHAJÚCA FENKA", "cuchajuca fenka"]) {
      // The fixture's slug is just public-regression-jinny. This must use text.
      await search.fill(query);
      await submit.click();
      await expect(page).toHaveURL(url => url.pathname === "/novinky/zo-sveta" && url.searchParams.get("q") === query);
      await expect(cardLinks).toHaveCount(1);
      await expect(cardLinks.first()).toContainText("Jinny – Čuchajúca fenka");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/i);
    }
    await search.fill("%");
    await submit.click();
    await expect(page).toHaveURL(url => url.searchParams.get("q") === "%");
    await expect(cardLinks).toHaveCount(0);
    await expect(page.getByText("Nenašli sme zhodu")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
  });
}

async function readCollection(page: Page) {
  return page.locator('script[type="application/ld+json"]').evaluateAll((scripts) =>
    scripts.flatMap((script) => {
      try {
        const d = JSON.parse(script.textContent || "{}");
        return Array.isArray(d?.["@graph"]) ? d["@graph"] : [d];
      } catch { return []; }
    }).filter((entry: { "@type"?: string }) => entry["@type"] === "CollectionPage" || entry["@type"] === "ItemList")
    .map((entry: { "@type": string; url?: string; "@id"?: string; itemListElement?: Array<{ item?: string; url?: string }> }) => ({
      type: entry["@type"], url: entry.url, id: entry["@id"],
      items: (entry.itemListElement ?? []).map((item) => item.item ?? item.url),
    })),
  );
}
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`Full article archive server search and pagination at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const seo = await readSeo(page, "/clanky");
    expect(seo.canonical).toBe(PROD_ORIGIN + "/clanky");
    const cards = page.locator('[data-article-archive-results] [data-public-card="article"]');
    await expect(cards).toHaveCount(12);
    const first = (await readCollection(page)).find(item => item.type === "ItemList")?.items ?? [];
    expect(first).toHaveLength(12);
    const next = page.locator('nav[data-public-pagination] a[rel="next"]');
    await expect(next).toHaveAttribute("href", "/clanky?strana=2");
    await next.click();
    await expect(page).toHaveURL(url => url.searchParams.get("strana") === "2");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", PROD_ORIGIN + "/clanky?strana=2");
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/i);
    await expect(cards).toHaveCount(12);
    const second = await readCollection(page);
    expect(second.find(item => item.type === "CollectionPage")?.url).toBe(PROD_ORIGIN + "/clanky?strana=2");
    const pageTwo = second.find(item => item.type === "ItemList")?.items ?? [];
    expect(pageTwo).toHaveLength(12);
    expect(pageTwo.some(item => first.includes(item))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
    // A native GET URL must find Jinny even behind 220 newer articles.
    await expectQueryNoindex(page, "/clanky?hladat=Jinny+cuchajuca&tema=novinky", "/clanky");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("Jinny – Čuchajúca fenka");
    expect(await readCollection(page)).toHaveLength(0);
    await expect(page.getByRole("navigation", { name: "Filtrovať magazín podľa témy" }).getByRole("link", { name: "Šteniatka" })).toHaveAttribute("href", "/clanky?tema=steniatka&hladat=Jinny+cuchajuca");
  });
}

for (const [path, queryParam, filter] of [
  ["/starostlivost/zdravie", "strana", "q=filtered"],
  ["/podujatia/vystavy", "strana", "q=filtered"],
  ["/pomoc-psom/docasna-opatera", "page", "q=filtered"],
] as const) {
  test(`Clean ${path} page 2 is independently canonical and has accurate schema`, async ({ page }) => {
    test.setTimeout(120_000);
    await readSeo(page, path);
    const first = (await readCollection(page)).find(item => item.type === "ItemList")?.items ?? [];
    expect(first).toHaveLength(12);
    const next = page.locator('nav[data-public-pagination] a[rel="next"]');
    const href = await next.getAttribute("href");
    expect(href).not.toBeNull();
    const nextUrl = new URL(href!, PROD_ORIGIN);
    expect(nextUrl.pathname + nextUrl.search).toBe(`${path}?${queryParam}=2`);
    await next.click();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", PROD_ORIGIN + `${path}?${queryParam}=2`);
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute("content", /noindex/i);
    const second = await readCollection(page);
    expect(second.find(item => item.type === "CollectionPage")?.url).toBe(PROD_ORIGIN + `${path}?${queryParam}=2`);
    expect(second.find(item => item.type === "CollectionPage")?.id).toBe(PROD_ORIGIN + `${path}?${queryParam}=2#collection`);
    const pageTwo = second.find(item => item.type === "ItemList")?.items ?? [];
    expect(pageTwo).toHaveLength(12);
    expect(pageTwo.some(item => first.includes(item))).toBe(false);
    await expectQueryNoindex(page, `${path}?${filter}`, path);
    expect(await readCollection(page)).toHaveLength(0);
  });
}

test("Out-of-range breed article archive redirects to a real page", async ({ page }) => {
  const seo = await readSeo(page, "/clanky/plemena?strana=9999");
  await expect(page).toHaveURL(url => url.pathname === "/clanky/plemena" && url.searchParams.get("strana") !== "9999");
  expect(seo.canonical).not.toContain("9999");
  await expect(page.locator("main")).not.toContainText("Strana 9999");
});
